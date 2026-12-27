// Older Mac hosts expose the slide snapshot in API 1.8, but do not expose
// rotation, corner adjustments, flips or page size through the object model.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { decodeBase64, encodeBase64 } from "../domain/base64";
import { isCircle } from "../domain/geometry";
import type { SelectedShapeInfo } from "../domain/types";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const EMU = 12700;
const serialize = (node: Node) => new XMLSerializer().serializeToString(node);
const first = (node: Document | Element, ns: string, tag: string) => node.getElementsByTagNameNS(ns, tag)[0];
const children = (node: Element) => Array.from(node.children);
function parse(bytes: Uint8Array) {
  const doc = new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("PowerPoint 返回了无效的幻灯片 XML。");
  return doc;
}

// Quick Look reads numeric custom-path coordinates as shape EMUs, even when
// the path declares another coordinate system. Adapt the snapshot copy only.
function normalizePreviewPaths(doc: Document) {
  for (const geom of Array.from(doc.getElementsByTagNameNS(A, "custGeom"))) {
    const transform = geom.parentElement && first(geom.parentElement, A, "xfrm");
    const extent = transform && first(transform, A, "ext");
    if (!extent) continue;
    for (const path of Array.from(geom.getElementsByTagNameNS(A, "path"))) {
      const points = Array.from(path.getElementsByTagNameNS(A, "pt"));
      const arcs = Array.from(path.getElementsByTagNameNS(A, "arcTo"));
      for (const [dimension, extentAttr, pointAttr, radiusAttr] of [["w", "cx", "x", "wR"], ["h", "cy", "y", "hR"]]) {
        const source = Number(path.getAttribute(dimension));
        const target = Number(extent.getAttribute(extentAttr));
        if (!(source > 0 && target > 0) || source === target) continue;
        const coordinates = [...points.map(node => ({ node, attr: pointAttr })), ...arcs.map(node => ({ node, attr: radiusAttr }))];
        // A guide is evaluated in its original coordinate space by the renderer.
        if (coordinates.some(({ node, attr }) => !/^[+-]?\d+$/.test(node.getAttribute(attr) ?? ""))) continue;
        for (const { node, attr } of coordinates) {
          node.setAttribute(attr, String(Math.round(Number(node.getAttribute(attr)) * target / source)));
        }
        path.setAttribute(dimension, String(target));
      }
    }
  }
}

// Only prune explicitly referenced images/tags of the removed layers. A master, layout,
// chart or another drawing can reference the same part, so inspect every relationship file.
function packPreview(archive: Uint8Array, slidePath: string, slide: Document) {
  const parts = unzipSync(archive);
  const slideRels = slidePath.replace(/([^/]+)$/, "_rels/$1.rels");
  const references = new Set<string>();
  for (const element of Array.from(slide.getElementsByTagName("*"))) {
    for (const attr of Array.from(element.attributes)) {
      if (attr.namespaceURI?.endsWith("/relationships")) references.add(attr.value);
    }
  }
  const removed = new Set<string>(), retained = new Set<string>();
  for (const name of Object.keys(parts)) {
    if (/^docProps\/thumbnail\./i.test(name)) { removed.add(name); continue; }
    if (!name.endsWith(".rels")) continue;
    const rels = parse(parts[name]);
    let modified = false;
    for (const rel of children(rels.documentElement)) {
      const type = rel.getAttribute("Type") ?? "";
      if (rel.getAttribute("TargetMode") === "External" || /\/(thumbnail|webextensiontaskpanes)$/.test(type)) {
        rel.remove(); modified = true; continue;
      }
      // Resolve against the owning part's directory, including package-root relationships.
      const base = name.slice(0, name.lastIndexOf("_rels/"));
      const target = new URL(rel.getAttribute("Target") ?? "", "https://package.invalid/" + base);
      const path = decodeURIComponent(target.pathname.slice(1));
      if (name === slideRels && /\/(image|tags)$/.test(type) && !references.has(rel.getAttribute("Id") ?? "")) {
        removed.add(path);
        rel.remove(); modified = true;
      } else { retained.add(path); }
    }
    if (modified) parts[name] = strToU8(serialize(rels));
  }
  for (const path of removed) if (!retained.has(path)) delete parts[path];
  const types = parse(parts["[Content_Types].xml"]);
  for (const entry of children(types.documentElement)) {
    const part = entry.getAttribute("PartName")?.slice(1);
    if (part && removed.has(part) && !retained.has(part)) entry.remove();
  }
  parts["[Content_Types].xml"] = strToU8(serialize(types));
  if (parts["docProps/core.xml"]) {
    const props = parse(parts["docProps/core.xml"]);
    first(props, "http://purl.org/dc/terms/", "modified")?.remove();
    parts["docProps/core.xml"] = strToU8(serialize(props));
  }
  parts[slidePath] = strToU8(serialize(slide));
  const output: Zippable = {};
  for (const name of Object.keys(parts).sort()) {
    output[name] = /\.(png|jpe?g|webp)$/i.test(name) ? [parts[name], {level: 0}] : parts[name];
  }
  return encodeBase64(zipSync(output, {level: 1, mtime: new Date(2000, 0, 1)}));
}

export function readSlide(encoded: string, id: string) {
  const archive = decodeBase64(encoded);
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

  function scratch(mask: boolean) {
    // Strip only the detached package. The editable presentation stays untouched.
    const scratchDoc = xml.cloneNode(true) as Document;
    const scratchTree = first(scratchDoc, P, "spTree");
    const scratchLayers = children(scratchTree).filter(node => !["nvGrpSpPr", "grpSpPr", "extLst"].includes(node.localName));
    for (const [n, layer] of scratchLayers.entries()) if (mask || n >= index) layer.remove();
    const ratio = Math.min(slideWidth / width, slideHeight / height);
    const markerGeometry = mask ? serialize(geom) : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    const w = mask ? Math.round(width * ratio * EMU) : EMU;
    const h = mask ? Math.round(height * ratio * EMU) : EMU;
    const shape = parse(strToU8(`<p:sp xmlns:p="${P}" xmlns:a="${A}"><p:nvSpPr><p:cNvPr id="${id}" name="LiquidSlide-preview"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm flipH="${+geometry.flipH}" flipV="${+geometry.flipV}"><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>${markerGeometry}${mask ? '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>' : '<a:noFill/>'}<a:ln><a:noFill/></a:ln><a:effectLst/></p:spPr></p:sp>`));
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
    normalizePreviewPaths(scratchDoc);
    return { base64: packPreview(archive, slidePath, scratchDoc), widthFraction: width * ratio / slideWidth, heightFraction: height * ratio / slideHeight };
  }
  const fill = first(pr, A, "blipFill");
  // PowerPoint's Corrections gallery uses the Office 2010 image layer.
  // PictureFormat.Brightness writes the older DrawingML luminance element.
  const correction = fill && (first(fill, "http://schemas.microsoft.com/office/drawing/2010/main", "brightnessContrast") ?? first(fill, A, "lum"));
  const nativeBrightness = Number(correction?.getAttribute("bright") || 0) / 1000;
  const avLst = first(geom, A, "avLst");
  const preset = kind ? { name: kind, adjustments: Array.from(avLst?.getElementsByTagNameNS(A, "gd") ?? [], gd => ({
    name: gd.getAttribute("name") ?? "", fmla: (gd.getAttribute("fmla") ?? "").trim().split(/\s+/)
  })) } : undefined;
  // Track the layers below this shape only. The applied fill must not mark itself stale.
  const background = first(xml,P,"bg");
  const underneath = (background ? serialize(background) : "") + layers.slice(0,index).map(serialize).join("");
  let stamp = 2166136261;
  for (let i = 0; i < underneath.length; i++) stamp = Math.imul(stamp ^ underneath.charCodeAt(i),16777619);
  return { geometry, scratch, nativeBrightness, preset, stamp };
}
