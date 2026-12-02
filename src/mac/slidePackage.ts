// Older Mac hosts expose the slide snapshot in API 1.8, but do not expose
// rotation, corner adjustments, flips or page size through the object model.
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { isCircle } from "../domain/geometry";
import type { SelectedShapeInfo } from "../domain/types";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const EMU = 12700;
const serialize = (node: Node) => new XMLSerializer().serializeToString(node);
const first = (node: Document | Element, ns: string, tag: string) => node.getElementsByTagNameNS(ns, tag)[0];
const children = (node: Element) => Array.from(node.children);
function encode(bytes: Uint8Array) {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 16384) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  return btoa(chunks.join(""));
}
function parse(bytes: Uint8Array) {
  const doc = new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("PowerPoint 返回了无效的幻灯片 XML。");
  return doc;
}

export function readSlide(encoded: string, id: string) {
  const archive = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const files = unzipSync(archive, { filter: entry =>
    entry.name === "ppt/presentation.xml" || /^ppt\/slides\/[^/]+\.xml$/.test(entry.name)
  });
  const slideFiles = Object.keys(files).filter(name => /^ppt\/slides\/[^/]+\.xml$/.test(name));
  if (slideFiles.length !== 1) throw new Error("未能导出单页幻灯片。");
  const slidePath = slideFiles[0];
  const xml = parse(files[slidePath]);
  const size = first(parse(files["ppt/presentation.xml"]), P, "sldSz");
  const tree = first(xml, P, "spTree");
  const layers = children(tree).filter(node => !["nvGrpSpPr", "grpSpPr", "extLst"].includes(node.localName));
  const index = layers.findIndex(layer => first(layer, P, "cNvPr")?.getAttribute("id") === id);
  const target = layers[index];
  if (!target || target.localName !== "sp") throw new Error("请选择单个、可填充的独立图形。");
  const pr = first(target, P, "spPr");
  const geom = first(pr, A, "prstGeom") ?? first(pr, A, "custGeom");
  const xfrm = first(pr, A, "xfrm");
  if (!geom || !xfrm) throw new Error("无法读取图形轮廓或坐标。");
  const ext = first(xfrm, A, "ext");
  const width = Number(ext.getAttribute("cx")) / EMU, height = Number(ext.getAttribute("cy")) / EMU;
  const slideWidth = Number(size.getAttribute("cx")) / EMU, slideHeight = Number(size.getAttribute("cy")) / EMU;
  if (Math.min(width, height, slideWidth, slideHeight) <= 0) throw new Error("图形或幻灯片尺寸无效。");
  const kind = geom.getAttribute("prst");
  const guide = first(geom, A, "gd")?.getAttribute("fmla")?.match(/^val (-?\d+)$/);
  const shapeMode = kind === "ellipse" && isCircle(width, height) ? "circle" :
    kind === "roundRect" || kind === "rect" ? "roundedRectangle" : "custom";
  const off = first(xfrm, A, "off");
  const geometry = {
    left: Number(off.getAttribute("x")) / EMU, top: Number(off.getAttribute("y")) / EMU,
    width, height, slideWidth, slideHeight, rotation: Number(xfrm.getAttribute("rot")) / 60000,
    flipH: ["true", "1"].includes(xfrm.getAttribute("flipH") ?? ""),
    flipV: ["true", "1"].includes(xfrm.getAttribute("flipV") ?? ""),
    geometryXml: serialize(geom), shapeMode, zOrder: index,
    adjustment: kind === "rect" ? 0 : guide ? Number(guide[1]) / 100000 : null
  } satisfies Partial<SelectedShapeInfo>;

  function scratch(marker: string, mask: boolean) {
    // Strip only the detached package. The editable presentation stays untouched.
    const scratchDoc = xml.cloneNode(true) as Document;
    const scratchTree = first(scratchDoc, P, "spTree");
    const scratchLayers = children(scratchTree).filter(node => !["nvGrpSpPr", "grpSpPr", "extLst"].includes(node.localName));
    for (const [n, layer] of scratchLayers.entries()) if (mask || n >= index) layer.remove();
    const ratio = Math.min(slideWidth / width, slideHeight / height);
    const markerGeometry = mask ? serialize(geom) : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    const w = mask ? Math.round(width * ratio * EMU) : EMU;
    const h = mask ? Math.round(height * ratio * EMU) : EMU;
    const shape = parse(strToU8(`<p:sp xmlns:p="${P}" xmlns:a="${A}"><p:nvSpPr><p:cNvPr id="${id}" name="${marker}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm flipH="${+geometry.flipH}" flipV="${+geometry.flipV}"><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>${markerGeometry}${mask ? '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>' : '<a:noFill/>'}<a:ln><a:noFill/></a:ln><a:effectLst/></p:spPr></p:sp>`));
    scratchTree.insertBefore(scratchDoc.importNode(shape.documentElement, true), first(scratchTree, P, "extLst")?.parentNode === scratchTree ? first(scratchTree, P, "extLst") : null);
    if (mask) {
      scratchDoc.documentElement.setAttribute("showMasterSp", "0");
      const data = first(scratchDoc, P, "cSld");
      first(data, P, "bg")?.remove();
      const bg = parse(strToU8(`<p:bg xmlns:p="${P}" xmlns:a="${A}"><p:bgPr><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`));
      data.insertBefore(scratchDoc.importNode(bg.documentElement, true), scratchTree);
    }
    first(scratchDoc, P, "timing")?.remove();
    first(scratchDoc, P, "transition")?.remove();
    const detached = unzipSync(archive);
    for (const name of Object.keys(detached)) {
      if (/^docProps\/thumbnail\./i.test(name)) { delete detached[name]; continue; }
      if (!name.endsWith(".rels")) continue;
      const rels = parse(detached[name]);
      let modified = false;
      for (const rel of Array.from(rels.documentElement.children)) {
        const type = rel.getAttribute("Type") ?? "";
        if (rel.getAttribute("TargetMode") === "External" || /\/(thumbnail|webextensiontaskpanes)$/.test(type)) {
          rel.remove(); modified = true;
        }
      }
      if (modified) detached[name] = strToU8(serialize(rels));
    }
    detached[slidePath] = strToU8(serialize(scratchDoc));
    const bytes = zipSync(detached, { level: 1 });
    return { base64: encode(bytes), widthFraction: width * ratio / slideWidth, heightFraction: height * ratio / slideHeight };
  }
  const fill = first(pr, A, "blipFill");
  // PowerPoint's Corrections gallery uses the Office 2010 image layer.
  // PictureFormat.Brightness writes the older DrawingML luminance element.
  const correction = fill && (first(fill, "http://schemas.microsoft.com/office/drawing/2010/main", "brightnessContrast") ?? first(fill, A, "lum"));
  const nativeBrightness = Number(correction?.getAttribute("bright") || 0) / 1000;
  return { geometry, scratch, nativeBrightness };
}
