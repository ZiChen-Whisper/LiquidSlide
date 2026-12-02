// PowerPoint's picture brightness is the DrawingML luminance offset. Positive
// values lift even black pixels and negative values can darken white pixels.
export function applyPictureBrightness(pixels: Uint8ClampedArray, brightness: number) {
  const offset = Math.floor(Math.max(-100, Math.min(100, brightness)) * 255 / 100);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] += offset;
    pixels[i + 1] += offset;
    pixels[i + 2] += offset;
  }
}

export async function previewImage(pngBase64: string, brightness: number) {
  const source = "data:image/png;base64," + pngBase64;
  if (!brightness) return source;
  const img = new Image();
  img.src = source;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("预览渲染失败");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  applyPictureBrightness(data.data, brightness);
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL("image/png");
}
