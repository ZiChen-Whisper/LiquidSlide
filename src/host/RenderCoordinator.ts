import type { LiquidGlassSettingsV1, SelectedShapeInfo, RenderResult } from "../domain/types";
import type { HostAdapter, CapturedSelection } from "./ComHostAdapter";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";

export function sameTarget(a: SelectedShapeInfo, b: SelectedShapeInfo) {
  return a.presentationId === b.presentationId && a.slideId === b.slideId && a.id === b.id;
}

/** One host/render transaction at a time. Only explicit apply requests write a fill. */
export class RenderCoordinator {
  busy = false;
  private cache?: { key: string; result: RenderResult };
  private lastApplied = "";
  constructor(private host: HostAdapter, private renderer: LiquidDomRenderer) {}

  private async capture(current: () => boolean, target?: SelectedShapeInfo, source?: CapturedSelection) {
    const captured = source ?? await this.host.captureSelection?.();
    const { shape } = captured ?? await this.host.inspectSelection();
    if (!current()) return null;
    if (target && !sameTarget(target, shape)) throw new Error("选区已切换，请重新应用。");
    const image = captured ?? await this.host.captureBackground(shape);
    if (!current()) return null;
    const slideImageBase64 = typeof image === "string" ? image : image.slideImageBase64;
    const renderShape = typeof image === "string" || !image.maskBase64 ? shape : { ...shape, maskBase64: image.maskBase64 };
    return { shape, renderShape, slideImageBase64 };
  }

  async captureSource(current: () => boolean) {
    if (this.busy) return null;
    this.busy = true;
    try {
      const scene = await this.capture(current);
      return scene && {shape: scene.renderShape, slideImageBase64: scene.slideImageBase64};
    } finally { this.busy = false; }
  }

  async run(settings: LiquidGlassSettingsV1, write: boolean, current: () => boolean,
    target?: SelectedShapeInfo, force = false, source?: CapturedSelection, presetId?: string) {
    if (this.busy) return null;
    this.busy = true;
    try {
      const scene = await this.capture(current, target, source);
      if (!scene) return null;
      const { shape, renderShape, slideImageBase64 } = scene;
      const effective = { ...settings, shapeMode: shape.shapeMode ?? settings.shapeMode };
      const key = JSON.stringify([renderShape, effective, slideImageBase64]);
      const result = this.cache?.key === key ? this.cache.result
        : await this.renderer.render({ shape: renderShape, settings: effective, slideImageBase64 });
      if (!current()) return null;
      this.cache = { key, result };
      // Selection/geometry can change while awaiting the GPU. The host checks again at write time.
      if (!write || !this.host.validatesFillGeometry) {
        const latest = await this.host.inspectSelection();
        if (!current() || JSON.stringify(latest.shape) !== JSON.stringify(shape)) return null;
      }
      let applied = false;
      if (write && (force || this.lastApplied !== key)) {
        applied = await this.host.applyFill(shape, result.pngBase64, effective, ...(presetId ? [presetId] : []));
        if (!applied) return null;
        this.lastApplied = key;
      }
      return { shape, previewShape: renderShape, slideImageBase64, rendered: result, settings: effective, applied };
    } finally { this.busy = false; }
  }
}
