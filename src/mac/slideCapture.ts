import type { SelectedShapeInfo } from "../domain/types";
import { canvasPngBase64, imageFromBase64 } from "../rendering/image";
import { localService } from "./service";
import type { readSlide } from "./slidePackage";

// One background per Office document runtime. Exact detached bytes include all remaining
// layer content, media, masters and layouts. A changed background immediately misses.
let lastBackground: { snapshot: string; frame: string; time: number } | undefined;

export async function captureLayer(target: SelectedShapeInfo, snapshot: ReturnType<typeof readSlide>, mask: boolean) {
  if (mask && snapshot.preset) {
    // Quick Look substitutes its own preset silhouettes (notably the five-point star).
    const { renderPresetMask } = await import("./presetMask");
    return renderPresetMask(snapshot.preset, target);
  }
  const copy = snapshot.scratch(mask);
  if (!mask && lastBackground?.snapshot === copy.base64 && Date.now() - lastBackground.time < 60000) {
    return lastBackground.frame;
  }
  const { frame } = await localService<{frame:string}>("render", { snapshot:copy.base64 });
  // The material renderer already maps source pixels to slide coordinates. Only masks need a crop.
  if (!mask) {
    lastBackground = {snapshot:copy.base64, frame, time:Date.now()};
    return frame;
  }
  const image = await imageFromBase64(frame);
  try {
    const scale = 2560 / Math.max(target.slideWidth, target.slideHeight);
    const width = Math.max(1, Math.round(target.slideWidth * scale));
    const height = Math.max(1, Math.round(target.slideHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * copy.widthFraction));
    canvas.height = Math.max(1, Math.round(height * copy.heightFraction));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i + 3] = pixels.data[i];
    ctx.putImageData(pixels, 0, 0);
    return canvasPngBase64(canvas);
  } finally { image.close(); }
}
