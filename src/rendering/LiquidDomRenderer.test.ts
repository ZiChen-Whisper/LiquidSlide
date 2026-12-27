import { afterEach, describe, expect, it, vi } from "vitest";
import { cloneSettings } from "../domain/settings";
import { WebGpuLiquidDomRenderer } from "./LiquidDomRenderer";

const { renderCore } = vi.hoisted(() => ({ renderCore: vi.fn() }));
vi.mock("@liquid-dom/core", () => ({
  WebGpuGlassCore: class { render = renderCore; destroy() {} },
  Scene: class { add() {} },
  Container: class { add() {} },
  Glass: class {}
}));
vi.mock("./image", async importOriginal => ({
  ...await importOriginal<typeof import("./image")>(),
  imageFromBase64: async () => ({ width: 2560, height: 1440, close() {} }),
  cropCenter: () => ({ width: 400, height: 200 }),
  canvasPngBase64: () => "png"
}));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const contourTexture = vi.hoisted(() => vi.fn(() => ({texture: {destroy: vi.fn()}, pixelsPerCssPixel: 2, paddingPixels: 24})));
vi.mock("./ContourDistanceField", () => ({createContourDistanceField: () => contourTexture()}));

function setupDevice() {
  const createTexture = vi.fn((descriptor) => ({ ...descriptor, width: descriptor.size[0], height: descriptor.size[1], destroy: vi.fn() }));
  const device = {
    createTexture, destroy: vi.fn(),
    pushErrorScope: vi.fn(),
    popErrorScope: async () => null,
    createBuffer: ({ size }: { size: number }) => ({
      mapAsync: async () => {}, getMappedRange: () => new ArrayBuffer(size), unmap() {}, destroy() {}
    }),
    createCommandEncoder: () => ({ copyTextureToBuffer() {}, finish() {} }),
    queue: { copyExternalImageToTexture: vi.fn(), submit() {}, onSubmittedWorkDone: async () => {} }
  };
  vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => ({ requestDevice: async () => device }) } });
  vi.stubGlobal("GPUTextureUsage", { COPY_DST: 1, TEXTURE_BINDING: 2, RENDER_ATTACHMENT: 4, COPY_SRC: 8 });
  vi.stubGlobal("GPUBufferUsage", { COPY_DST: 1, MAP_READ: 2 });
  vi.stubGlobal("GPUMapMode", { READ: 1 });
  vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
  vi.stubGlobal("ImageData", class {});
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ putImageData() {}, save() {}, restore() {}, scale() {}, translate() {}, rotate() {}, drawImage() {} }) }) });
  return device;
}

function request(outputScale: 1 | 2 | 3) {
  return {
    slideImageBase64: "background", settings: { ...cloneSettings(), outputScale },
    shape: { id: "1", slideId: "1", left: 37, top: 29, width: 315.75, height: 152.625,
      rotation: 0, adjustment: 0.2, slideWidth: 960, slideHeight: 540 }
  };
}

describe("WebGPU output coordinate contract", () => {
  it.each([1, 2, 3] as const)("uses physical target dimensions at %sx", async (outputScale) => {
    setupDevice();
    await new WebGpuLiquidDomRenderer().render(request(outputScale));
    const options = renderCore.mock.calls[0][0];
    expect([options.width, options.height]).toEqual(options.outputTexture.size);
    expect([options.width, options.height]).toEqual(options.backdropTexture.size);
    expect(options.dpr).toBe(outputScale);
  });
});

it("reuses material inputs and invalidates only affected geometry and pixels", async () => {
  const device = setupDevice();
  const renderer = new WebGpuLiquidDomRenderer();
  const source = request(1);
  const shape = { ...source.shape, shapeMode: "custom" as const, maskBase64: "mask" };
  const frame = { ...source, shape };
  await renderer.render(frame);
  await renderer.render({ ...frame, settings: { ...frame.settings, ior: 1.7 } });
  expect(device.queue.copyExternalImageToTexture).toHaveBeenCalledTimes(1);
  expect(device.createTexture).toHaveBeenCalledTimes(2);
  expect(contourTexture).toHaveBeenCalledTimes(1);

  await renderer.render({ ...frame, slideImageBase64: "edited background" });
  await renderer.render({ ...frame, slideImageBase64: "edited background", shape: { ...shape, left: 8 } });
  expect(device.queue.copyExternalImageToTexture).toHaveBeenCalledTimes(3);
  expect(contourTexture).toHaveBeenCalledTimes(1);
  await renderer.render({ ...frame, shape: { ...shape, maskBase64: "edited contour" } });
  await renderer.render({ ...frame, settings: { ...frame.settings, outputScale: 2 } });
  expect(contourTexture).toHaveBeenCalledTimes(3);
  renderer.destroy();
  for (const { value } of device.createTexture.mock.results) expect(value.destroy).toHaveBeenCalledTimes(1);
  for (const { value } of contourTexture.mock.results) expect(value.texture.destroy).toHaveBeenCalledTimes(1);
});
