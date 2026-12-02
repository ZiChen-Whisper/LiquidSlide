import { joinSettingsTags, LIQUIDSLIDE_TAG_PREFIX, splitSettingsTags } from "../domain/settings";
import type { LiquidGlassSettingsV1, SelectedShapeInfo } from "../domain/types";
import type { PaneHost } from "../host/paneHost";
import { canvasPngBase64, imageFromBase64 } from "../rendering/image";
import type { Preferences } from "../ui/Preferences";
import type { UserPreset } from "../domain/userPresets";
import { localService, type MacState } from "./service";
import { openMacDialog } from "./dialog";
import { readSlide } from "./slidePackage";
import { captureLayer } from "./slideCapture";

const changed = "图形或选区已变化，请重新应用。";
const prefsKey = "liquidslide.preferences.v1";
const presentationId = crypto.randomUUID();

async function selection(context: PowerPoint.RequestContext) {
  const shapes = context.presentation.getSelectedShapes().load("items/id,type,level,left,top,width,height,zOrderPosition");
  await context.sync();
  if (shapes.items.length !== 1) throw new Error("请只选择一个自选图形或自由曲线图形。");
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
  const shape = { presentationId, slideId: slide.id, id: target.id, ...snapshot.geometry };
  const savedSettings = joinSettingsTags(target.tags.items);
  if (savedSettings && target.tags.items.some(t => t.key === "LIQUIDSLIDE_NATIVE_LUMINANCE")) {
    savedSettings.brightness = snapshot.nativeBrightness;
  }
  return { shape, snapshot, target, savedSettings };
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

export class MacHostAdapter implements PaneHost {
  available = true;
  liveRibbonPins = true;
  onOpenPreferences?: () => void;
  private preferencesRequested = false;
  onSelectionChanged?: () => void;
  onHidden?: () => void;
  onShown?: () => void;
  onPreferencesChanged?: () => void;
  trackGeometry = false;
  private watcher?: number;
  private watching = false;
  private capturing = false;
  private fingerprint?: string;
  private mask?: { key: string; image: string };

  async inspectSelection() {
    return PowerPoint.run(async context => {
      const { shape, savedSettings } = await inspect(context);
      return { shape, savedSettings };
    });
  }
  async captureBackground(expected: SelectedShapeInfo) {
    this.capturing = true;
    try {
      return await PowerPoint.run(async context => {
        const { shape, snapshot } = await inspect(context);
        if (JSON.stringify(shape) !== JSON.stringify(expected)) throw new Error(changed);
        const slideImageBase64 = await captureLayer(shape, snapshot, false);
        if (shape.shapeMode !== "custom") return slideImageBase64;
        const key = JSON.stringify([shape.geometryXml, shape.width, shape.height, shape.flipH, shape.flipV, shape.slideWidth, shape.slideHeight]);
        if (this.mask?.key !== key) this.mask = { key, image: await captureLayer(shape, snapshot, true) };
        return { slideImageBase64, maskBase64: this.mask.image };
      });
    } finally { this.capturing = false; }
  }
  async applyFill(expected: SelectedShapeInfo, png: string, settings: LiquidGlassSettingsV1) {
    const image = await orientedImage(png, expected);
    return PowerPoint.run(async context => {
      const { shape, target } = await inspect(context);
      if (JSON.stringify(shape) !== JSON.stringify(expected)) return false;
      // Recheck the active selection after the asynchronous slide export.
      const current = await selection(context);
      const owner = current.getParentSlide().load("id");
      await context.sync();
      if (owner.id !== expected.slideId || current.id !== target.id ||
          current.left !== target.left || current.top !== target.top ||
          current.width !== target.width || current.height !== target.height ||
          current.zOrderPosition !== target.zOrderPosition) return false;
      await withMarkedShape(context, target, marker => localService("fill", {marker,image,brightness:settings.brightness}));
      target.tags.add("LIQUIDSLIDE_NATIVE_LUMINANCE","1");
      const tags = splitSettingsTags(settings);
      for (const old of target.tags.items) {
        if (old.key.startsWith(LIQUIDSLIDE_TAG_PREFIX) && !tags.some(tag => tag.key === old.key)) target.tags.delete(old.key);
      }
      for (const { key, value } of tags) target.tags.add(key, value);
      await context.sync();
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
  async watchSelection(enabled: boolean) {
    if (this.watcher !== undefined) window.clearInterval(this.watcher);
    this.watcher = undefined;
    if (!enabled) return;
    let geometry = "";
    let lastGeometry = 0;
    const poll = async () => {
      if (this.watching || this.capturing || document.hidden) return;
      this.watching = true;
      try {
        // Reading scalar properties avoids exporting slide media on every tick.
        const key = await PowerPoint.run(async context => {
          const s = context.presentation.getSelectedShapes().load("items/id,left,top,width,height,zOrderPosition");
          const slides = context.presentation.getSelectedSlides().load("items/id");
          await context.sync();
          if (s.items.length !== 1) return JSON.stringify([slides.items.map(v => v.id), s.items.length]);
          const shape = s.items[0];
          shape.tags.load("items/key,value");
          const canReadRotation = Office.context.requirements.isSetSupported("PowerPointApi", "1.10");
          if (canReadRotation) shape.load("rotation");
          await context.sync();
          if ((this.trackGeometry || shape.tags.items.some(t => t.key === "LIQUIDSLIDE_NATIVE_LUMINANCE")) && Date.now() - lastGeometry > 1700) {
            const exported = shape.getParentSlide().exportAsBase64();
            await context.sync();
            const { geometry:g, nativeBrightness } = readSlide(exported.value, shape.id);
            geometry = JSON.stringify([g.rotation, g.flipH, g.flipV, g.adjustment, g.geometryXml, nativeBrightness]);
            lastGeometry = Date.now();
          }
          return JSON.stringify([geometry, slides.items.map(v => v.id), shape.id, shape.left, shape.top,
            shape.width, shape.height, shape.zOrderPosition, canReadRotation ? shape.rotation : null,
            shape.tags.items.filter(t => t.key.startsWith(LIQUIDSLIDE_TAG_PREFIX)).map(t => [t.key, t.value])]);
        });
        if (!this.capturing && this.watcher !== undefined && key !== this.fingerprint) {
          const initialized = this.fingerprint !== undefined;
          this.fingerprint = key;
          if (initialized) this.onSelectionChanged?.();
        }
      } catch { /* PowerPoint temporarily suspends requests in modal dialogs. */ }
      finally { this.watching = false; }
    };
    this.watcher = window.setInterval(() => void poll(), 750);
    void poll();
  }
  async getPreferences(): Promise<Preferences> {
    const state = await localService<MacState>("state");
    if (!state.preferencesSaved) {
      const legacy = localStorage.getItem(prefsKey);
      if (legacy) {
        const prefs = JSON.parse(legacy);
        if (["en","zh"].includes(prefs.language) && ["auto","dark","light"].includes(prefs.theme)) {
          await localService("settings", prefs);
          return prefs;
        }
      }
    }
    return { language: state.language, theme: state.theme };
  }
  async setPreferences(value: Preferences) {
    await localService("settings", value);
    localStorage.setItem(prefsKey, JSON.stringify(value));
    this.onPreferencesChanged?.();
  }
  async showAbout() { await openMacDialog("about"); }
  async applyShadow(expected: SelectedShapeInfo) {
    await PowerPoint.run(async context => {
      const { shape, target } = await inspect(context);
      if (JSON.stringify(shape) !== JSON.stringify(expected)) throw new Error(changed);
      await withMarkedShape(context, target, marker => localService("shadow",{marker}));
    });
  }
  openPreferences() {
    if (this.onOpenPreferences) this.onOpenPreferences();
    else this.preferencesRequested = true;
  }
  async ready() {
    if (this.preferencesRequested) { this.preferencesRequested = false; this.onOpenPreferences?.(); }
  }
  async syncShortcuts(presets: UserPreset[]) {
    await localService("settings", { pins: presets });

  }
  async commandFinished() {}
}
