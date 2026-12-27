import { DEFAULT_SETTINGS, cloneSettings } from "../domain/settings";
import type { LiquidGlassSettingsV1 } from "../domain/types";
import { PARAMETER_GROUPS } from "../ui/parameterDefinitions";

const ranges = new Map<string, { min: number; max: number }>(
  PARAMETER_GROUPS.flatMap(group => group.parameters.map(p => [p.key, p] as const))
);
const enumValues: Record<string, readonly unknown[]> = {
  shapeMode: ["circle", "roundedRectangle", "custom"], surfaceProfile: ["convex", "concave", "lip"],
  outputScale: [1, 2, 3], specularWidth: ["hairline", 0.5, 1, 2, 4, 8],
  normalDivergenceBlendEnabled: [true, false], debugDisplacement: [true, false]
};
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
export function changeStudioSetting(settings: LiquidGlassSettingsV1, key: unknown, value: unknown) {
  if (typeof key !== "string") return settings;
  const range = ranges.get(key);
  if (range && finite(value)) return { ...settings, [key]: Math.max(range.min, Math.min(range.max, value)) };
  if (Object.hasOwn(enumValues, key) && enumValues[key].includes(value)) return { ...settings, [key]: value };
  if (key === "tint" && value && typeof value === "object") {
    const tint = { ...settings.tint };
    for (const k of ["r", "g", "b", "a"] as const) {
      const component = (value as Record<string, unknown>)[k];
      if (!finite(component)) return settings;
      tint[k] = Math.max(0, Math.min(1, component));
    }
    return { ...settings, tint };
  }
  return settings;
}

export function completeStudioSettings(raw: unknown): LiquidGlassSettingsV1 {
  const settings = studioSettings(raw);
  const original = raw as LiquidGlassSettingsV1;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof LiquidGlassSettingsV1)[]) {
    const valid = key === "tint"
      ? (["r", "g", "b", "a"] as const).every(c => original.tint?.[c] === settings.tint[c])
      : original[key] === settings[key];
    if (!valid) throw new Error("玻璃参数缺失或超出范围。");
  }
  return settings;
}

export function studioSettings(raw: unknown): LiquidGlassSettingsV1 {
  if (!raw || typeof raw !== "object" || !("schemaVersion" in raw) || raw.schemaVersion !== 1)
    throw new Error("玻璃填充无效。");
  let settings = cloneSettings();
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const value = (raw as Record<string, unknown>)[key];
    if (key !== "schemaVersion" && value !== undefined) settings = changeStudioSetting(settings, key, value);
  }
  return settings;
}
