import type { SelectedShapeInfo } from "../domain/types";
import { canvasPngBase64, imageFromBase64 } from "../rendering/image";
import { localService } from "./service";
import type { readSlide } from "./slidePackage";

export async function captureLayer(target: SelectedShapeInfo, snapshot: ReturnType<typeof readSlide>, mask: boolean) {
  const copy = snapshot.scratch("LiquidSlide-" + crypto.randomUUID(), mask);
  const { frame } = await localService<{frame:string}>("render", { snapshot:copy.base64 });
  const image = await imageFromBase64(frame);
  try {
    const scale = 2560 / Math.max(target.slideWidth, target.slideHeight);
    const width = Math.max(1, Math.round(target.slideWidth * scale));
    const height = Math.max(1, Math.round(target.slideHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = mask ? Math.max(1, Math.round(width * copy.widthFraction)) : width;
    canvas.height = mask ? Math.max(1, Math.round(height * copy.heightFraction)) : height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, width, height);
    if (mask) {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i + 3] = pixels.data[i];
      ctx.putImageData(pixels, 0, 0);
    }
    return canvasPngBase64(canvas);
  } finally { image.close(); }
}
