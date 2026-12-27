import { applyPreset, MATERIAL_PRESETS } from "../domain/presets";
import { DEFAULT_SETTINGS } from "../domain/settings";
import type { LiquidGlassSettingsV1 as Material } from "../domain/types";
import type { UserPreset } from "../domain/userPresets";

export function sameMaterial(a: Material, b: Material) {
  return (Object.keys(DEFAULT_SETTINGS) as (keyof Material)[]).every(key => {
    if (key === "shapeMode") return true;
    if (key === "tint") return (["r","g","b","a"] as const).every(k => a.tint[k] === b.tint[k]);
    return a[key] === b[key];
  });
}

export function recognizeMaterial(settings: Material, savedId: string | undefined, library: UserPreset[]) {
  const matches = library.filter(item => sameMaterial(item.settings, settings)).map(item => item.id);
  const builtin = MATERIAL_PRESETS.filter(item => sameMaterial(applyPreset(item.id, settings), settings)).map(item => item.id);
  const ids = [...matches, ...builtin];
  return savedId && ids.includes(savedId) ? savedId : ids[0] ?? null;
}

const recentKey = "liquidslide.recentPresets.v1";
export function recentPresets(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
    return Array.isArray(list) ? list.filter(id => typeof id === "string") : [];
  } catch { return []; }
}

export function rememberPreset(id: string) {
  try { localStorage.setItem(recentKey, JSON.stringify([id, ...recentPresets().filter(i => i !== id)].slice(0, 100))); }
  catch { /* Fill already succeeded. History is optional. */ }
}
