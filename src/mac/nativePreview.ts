import { previewBounds } from "../domain/previewBounds";
import type { LiquidGlassSettingsV1, SelectedShapeInfo } from "../domain/types";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";
import { renderPreviewFrame, type PreviewFrame } from "../ui/Preview";

async function decode(value: string) {
  const image = new Image();
  image.src = value.startsWith("data:") ? value : "data:image/png;base64," + value;
  await image.decode();
  return image;
}

// Compose the same slide coordinates, crop, rotation and material clipping as Preview.
export async function composePreview(frame: PreviewFrame, maxPixels = 840,
  bounds = frame.real ? previewBounds(frame.shape) : { left: 0, top: 0, width: frame.shape.slideWidth, height: frame.shape.slideHeight }) {
  const { shape } = frame;
  const [background, material, mask] = await Promise.all([
    decode(frame.background), decode(frame.image), shape.maskBase64 ? decode(shape.maskBase64) : undefined
  ]);
  const canvas = document.createElement("canvas");
  const scale = maxPixels === 0 ? Math.min(material.naturalWidth / shape.width, 3072 / Math.max(bounds.width,bounds.height)) : maxPixels / Math.max(bounds.width, bounds.height);
  canvas.width = Math.max(1, Math.round(bounds.width * scale));
  canvas.height = Math.max(1, Math.round(bounds.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("预览渲染失败");
  ctx.scale(scale, scale);
  ctx.translate(-bounds.left, -bounds.top);
  ctx.drawImage(background, 0, 0, shape.slideWidth, shape.slideHeight);
  ctx.translate(shape.left + shape.width / 2, shape.top + shape.height / 2);
  ctx.rotate(shape.rotation * Math.PI / 180);
  const left = -shape.width / 2, top = -shape.height / 2;
  if (mask) {
    const clipped = document.createElement("canvas");
    clipped.width = material.naturalWidth; clipped.height = material.naturalHeight;
    const cut = clipped.getContext("2d")!;
    cut.drawImage(material, 0, 0);
    cut.globalCompositeOperation = "destination-in";
    cut.drawImage(mask, 0, 0, clipped.width, clipped.height);
    ctx.drawImage(clipped, left, top, shape.width, shape.height);
  } else {
    ctx.beginPath();
    if (shape.shapeMode === "circle") ctx.ellipse(0, 0, -left, -top, 0, 0, 2 * Math.PI);
    else ctx.roundRect(left, top, shape.width, shape.height,
      shape.shapeMode === "custom" ? 0 : Math.max(0, (shape.adjustment ?? 0.16667) * Math.min(shape.width, shape.height)));
    ctx.clip();
    ctx.drawImage(material, left, top, shape.width, shape.height);
  }
  return canvas.toDataURL("image/png");
}

// A standalone freeform preset carries optical settings, not a PowerPoint path.
const referenceContour = "data:image/svg+xml;base64," + btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 100 100"><path fill="white" d="M50 4 63 34 96 39 71 61 78 95 50 78 21 95 28 61 4 39 37 34Z"/></svg>');

export function sampleContour(selected?: SelectedShapeInfo | null, mask?: string | null): SelectedShapeInfo {
  const original = selected && mask ? selected : null;
  const ratio = original ? original.width / Math.max(1, original.height) : 1;
  const width = Math.min(300, 160 * ratio), height = width / Math.max(ratio, 0.001);
  return {id:"sample", slideId:"sample", left:(480-width)/2, top:(315.333-height)/2,
    width, height, slideWidth:480, slideHeight:315.333, rotation:original?.rotation ?? 0,
    adjustment:null, shapeMode:"custom", maskBase64:mask || referenceContour};
}

// Use the same glass-to-background ratio at list and inspector sizes.
export async function renderPresetSwatch(settings: LiquidGlassSettingsV1, renderer: LiquidDomRenderer,
  pixels: number, current: () => boolean) {
  const frame = await renderPreviewFrame({ ...settings, shapeMode: "circle" }, renderer, null, undefined, current);
  if (!frame || !current()) return null;
  const { left, top, width, height } = frame.shape;
  const side = width / 0.82;
  return composePreview(frame, pixels, {
    left: left + (width - side) / 2, top: top + (height - side) / 2, width: side, height: side
  });
}

export async function ribbonIconFromSwatch(source: string) {
  const image = await decode(source);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 80;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法生成预设图标。");
  // The four built-in discs use the same 7.5% inset on an 80 px canvas.
  ctx.beginPath();
  ctx.arc(40, 40, 34, 0, 2 * Math.PI);
  ctx.clip();
  ctx.drawImage(image, 6, 6, 68, 68);
  return canvas.toDataURL("image/png");
}
