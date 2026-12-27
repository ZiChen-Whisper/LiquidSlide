import { joinSettingsTags, LIQUIDSLIDE_TAG_PREFIX, splitSettingsTags } from "../domain/settings";
import type { LiquidGlassSettingsV1, SelectedShapeInfo } from "../domain/types";
import type { HostAdapter } from "../host/ComHostAdapter";
import { canvasPngBase64, imageFromBase64 } from "../rendering/image";
import type { Preferences } from "../ui/Preferences";
import type { UserPreset } from "../domain/userPresets";
import { localService, type MacState } from "./service";
import { openMacDialog } from "./dialog";
import { readSlide } from "./slidePackage";
import { rememberPreset } from "./studioMaterial";
import { captureLayer } from "./slideCapture";

const changed = "图形或选区已变化，请重新应用。";
const prefsKey = "liquidslide.preferences.v1";
const presentationId = crypto.randomUUID();

async function selection(context: PowerPoint.RequestContext) {
  const shapes = context.presentation.getSelectedShapes().load("items/id,name,type,level,left,top,width,height,zOrderPosition");
  await context.sync();
  if (!shapes.items.length) throw new Error("请先选择一个可填充的图形。");
  if (shapes.items.length > 1) throw new Error(`当前选中 ${shapes.items.length} 个图形，请只保留一个。`);
  const target = shapes.items[0];
  if (target.level || !["GeometricShape", "Freeform"].includes(target.type)) throw new Error("请选择可填充的独立图形。");
  return target;
}

async function inspect(context: PowerPoint.RequestContext) {
  const target = await selection(context);
  const slide = target.getParentSlide().load("id");
  const exported = slide.exportAsBase64();
  target.tags.load("items/key,value");
  await context.sync();
  const snapshot = readSlide(exported.value, target.id);
  const shape = { presentationId, slideId: slide.id, id: target.id, name: target.name, ...snapshot.geometry };
  const savedSettings = joinSettingsTags(target.tags.items);
  if (savedSettings && target.tags.items.some(t => t.key === "LIQUIDSLIDE_NATIVE_LUMINANCE")) {
    savedSettings.brightness = snapshot.nativeBrightness;
  }
  const identity = target.tags.items.find(tag => tag.key === "LIQUIDSLIDE_PRESET_ID")?.value;
  const savedPresetId = identity?.startsWith("X:") ? identity.slice(2).replace(/[0-9A-F]{4}/gi,
    hex => String.fromCharCode(parseInt(hex,16))) : identity?.toLowerCase();
  return { shape, snapshot, target, savedSettings, savedPresetId };
}

async function orientedImage(base64: string, shape: SelectedShapeInfo) {
  if (!shape.flipH && !shape.flipV) return base64;
  const bitmap = await imageFromBase64(base64);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.translate(shape.flipH ? canvas.width : 0, shape.flipV ? canvas.height : 0);
    ctx.scale(shape.flipH ? -1 : 1, shape.flipV ? -1 : 1);
    ctx.drawImage(bitmap, 0, 0);
    return canvasPngBase64(canvas);
  } finally { bitmap.close(); }
}

async function withMarkedShape(context: PowerPoint.RequestContext, target: PowerPoint.Shape, action: (marker: string) => Promise<unknown>) {
  target.load("name");
  await context.sync();
  const original = target.name;
  const marker = "LiquidSlide-" + crypto.randomUUID();
  try {
    target.name = marker;
    await context.sync();
    await action(marker);
  } finally {
    target.load("name");
    await context.sync();
    if (target.name === marker) { target.name = original; await context.sync(); }
  }
}

export class MacHostAdapter implements HostAdapter {
  readonly validatesFillGeometry = true;
  private appliedScenes = new Map<string,string>();
  private mask?: { key: string; image: string };

  async inspectSelection() {
    return PowerPoint.run(async context => {
      const { shape, savedSettings, savedPresetId, snapshot } = await inspect(context);
      const id = JSON.stringify([shape.slideId,shape.id]);
      const scene = JSON.stringify([snapshot.geometry,snapshot.stamp]);
      if (!savedSettings) this.appliedScenes.delete(id);
      else if (!this.appliedScenes.has(id)) this.appliedScenes.set(id,scene);
      return { shape, savedSettings, savedPresetId, needsRefresh:Boolean(savedSettings && this.appliedScenes.get(id) !== scene) };
    });
  }
  private async contour(shape: SelectedShapeInfo, snapshot: ReturnType<typeof readSlide>) {
    if (shape.shapeMode !== "custom") return undefined;
    const key = JSON.stringify([shape.geometryXml, shape.width, shape.height, shape.flipH, shape.flipV, shape.slideWidth, shape.slideHeight]);
    if (this.mask?.key === key) return this.mask.image;
    const image = await captureLayer(shape, snapshot, true);
    this.mask = {key, image};
    return image;
  }
  async sampleContour(expected: SelectedShapeInfo) {
    const {shape, snapshot} = await PowerPoint.run(context => inspect(context));
    if (JSON.stringify(expected) !== JSON.stringify(shape)) throw new Error(changed);
    return this.contour(shape, snapshot);
  }
  async captureSelection(expected?: SelectedShapeInfo) {
    const { shape, snapshot, savedSettings, savedPresetId } = await PowerPoint.run(async context => {
      const { shape, snapshot, savedSettings, savedPresetId } = await inspect(context);
      return { shape, snapshot, savedSettings, savedPresetId };
    });
    if (expected && JSON.stringify(shape) !== JSON.stringify(expected)) throw new Error(changed);
    const [slideImageBase64, maskBase64] = await Promise.all([captureLayer(shape, snapshot, false), this.contour(shape, snapshot)]);
    return {shape, savedSettings, savedPresetId, slideImageBase64, maskBase64};
  }
  async captureBackground(expected: SelectedShapeInfo) {
    const {slideImageBase64, maskBase64} = await this.captureSelection(expected);
    return maskBase64 ? {slideImageBase64, maskBase64} : slideImageBase64;
  }
  async applyFill(expected: SelectedShapeInfo, png: string, settings: LiquidGlassSettingsV1, presetId?: string,
    verify?: (shape: SelectedShapeInfo, tags: PowerPoint.Tag[]) => void) {
    const url = Office.context.document.url;
    const image = await orientedImage(png, expected);
    return PowerPoint.run(async context => {
      const { shape, target, snapshot } = await inspect(context);
      if (JSON.stringify(shape) !== JSON.stringify(expected)) return false;
      // Recheck the active selection after the asynchronous slide export.
      const current = await selection(context);
      const owner = current.getParentSlide().load("id");
      await context.sync();
      if (owner.id !== expected.slideId || current.id !== target.id ||
          current.left !== target.left || current.top !== target.top ||
          current.width !== target.width || current.height !== target.height ||
          current.zOrderPosition !== target.zOrderPosition) return false;
      const validate = () => {
        if (Office.context.document.url !== url) throw Error(changed);
        verify?.(shape, target.tags.items);
      };
      validate();
      await withMarkedShape(context, target, marker => {
        validate();
        return localService("fill", {marker,image,brightness:settings.brightness});
      });
      target.tags.add("LIQUIDSLIDE_NATIVE_LUMINANCE","1");
      if (presetId) target.tags.add("LIQUIDSLIDE_PRESET_ID", "X:" + presetId.split("").map(c => c.charCodeAt(0).toString(16).padStart(4,"0")).join(""));
      else if (target.tags.items.some(t => t.key === "LIQUIDSLIDE_PRESET_ID")) target.tags.delete("LIQUIDSLIDE_PRESET_ID");
      const tags = splitSettingsTags(settings);
      for (const old of target.tags.items) {
        if (old.key.startsWith(LIQUIDSLIDE_TAG_PREFIX) && !tags.some(tag => tag.key === old.key)) target.tags.delete(old.key);
      }
      for (const { key, value } of tags) target.tags.add(key, value);
      await context.sync();
      this.appliedScenes.set(JSON.stringify([shape.slideId,shape.id]), JSON.stringify([snapshot.geometry,snapshot.stamp]));
      if (presetId) rememberPreset(presetId);
      return true;
    });
  }
  async removeOutline(expected: SelectedShapeInfo) {
    await PowerPoint.run(async context => {
      const { shape, target } = await inspect(context);
      if (JSON.stringify(shape) !== JSON.stringify(expected)) throw new Error(changed);
      target.lineFormat.visible = false;
      await context.sync();
    });
  }
  async selectionFingerprint(trackGeometry: boolean, cache: { time: number; geometry: string }) {
    return PowerPoint.run(async context => {
      const s = context.presentation.getSelectedShapes().load("items/id,name,left,top,width,height,zOrderPosition");
      const slides = context.presentation.getSelectedSlides().load("items/id");
      await context.sync();
      if (s.items.length !== 1) return JSON.stringify([slides.items.map(v => v.id), s.items.length]);
      const shape = s.items[0];
      shape.tags.load("items/key,value");
      const canReadRotation = Office.context.requirements.isSetSupported("PowerPointApi", "1.10");
      if (canReadRotation) shape.load("rotation");
      await context.sync();
      if ((trackGeometry || shape.tags.items.some(t => t.key === "LIQUIDSLIDE_NATIVE_LUMINANCE")) && Date.now() - cache.time > 1700) {
        const exported = shape.getParentSlide().exportAsBase64();
        await context.sync();
        const { geometry:g, nativeBrightness, stamp } = readSlide(exported.value, shape.id);
        cache.geometry = JSON.stringify([g.rotation, g.flipH, g.flipV, g.adjustment, g.geometryXml, nativeBrightness, stamp]);
        cache.time = Date.now();
      }
      return JSON.stringify([cache.geometry, slides.items.map(v => v.id), shape.id, shape.name, shape.left, shape.top,
        shape.width, shape.height, shape.zOrderPosition, canReadRotation ? shape.rotation : null,
        shape.tags.items.filter(t => t.key.startsWith(LIQUIDSLIDE_TAG_PREFIX) || t.key === "LIQUIDSLIDE_PRESET_ID").map(t => [t.key, t.value])]);
    });
  }
  async getPreferences(): Promise<Preferences> {
    const state = await localService<MacState>("state");
    if (!state.preferencesSaved) {
      const legacy = localStorage.getItem(prefsKey);
      if (legacy) {
        let prefs: Partial<Preferences> | null = null;
        try { prefs = JSON.parse(legacy); } catch { /* Ignore an unreadable legacy preference. */ }
        if ((prefs?.language === "en" || prefs?.language === "zh") &&
            (prefs.theme === "auto" || prefs.theme === "dark" || prefs.theme === "light")) {
          const migrated = { language: prefs.language, theme: prefs.theme };
          await localService("settings", migrated);
          return migrated;
        }
      }
    }
    return { language: state.language, theme: state.theme };
  }
  async setPreferences(value: Preferences) {
    await localService("settings", value);
    localStorage.setItem(prefsKey, JSON.stringify(value));
  }
  async showAbout() { await openMacDialog("about"); }
  async applyShadow(expected: SelectedShapeInfo) {
    await PowerPoint.run(async context => {
      const { shape, target } = await inspect(context);
      if (JSON.stringify(shape) !== JSON.stringify(expected)) throw new Error(changed);
      await withMarkedShape(context, target, marker => localService("shadow",{marker}));
    });
  }
  async syncShortcuts(presets: UserPreset[]) {
    await localService("settings", { pins: presets });
  }
}
