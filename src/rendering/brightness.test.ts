import { expect, it } from "vitest";
import { applyPictureBrightness } from "./brightness";

it("raises black and clips highlights as a PowerPoint picture correction does", () => {
  const pixels = new Uint8ClampedArray([0,40,197,113, 255,0,0,0]);
  applyPictureBrightness(pixels,50);
  expect([...pixels]).toEqual([127,167,255,113, 255,127,127,0]);
});
it("lowers white, clips shadows, and keeps the source transparency", () => {
  const pixels = new Uint8ClampedArray([255,46,197,89, 0,0,0,255]);
  applyPictureBrightness(pixels,-50);
  expect([...pixels]).toEqual([127,0,69,89, 0,0,0,255]);
});
