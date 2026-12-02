import { normalizeSettings } from "./settings";
import type { LiquidGlassSettingsV1 } from "./types";

export const PRESET_PREFIX = "liquidslide.user-preset.v1.";
export const PRESET_ORDER_KEY = "liquidslide.user-preset-order.v1";
export interface UserPreset { id: string; name: string; description: string; settings: LiquidGlassSettingsV1; pinned?: boolean }

export function readPresets(storage: Storage = localStorage): UserPreset[] {
  const items: UserPreset[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(PRESET_PREFIX)) continue;
    try {
      const value = JSON.parse(storage.getItem(key) ?? "null");
      if (value && typeof value.name === "string" && value.settings?.schemaVersion === 1)
        items.push({ id: key.slice(PRESET_PREFIX.length), name: value.name,
          description: typeof value.description === "string" ? value.description : "",
          settings: normalizeSettings(value.settings), pinned: value.pinned === true });
    } catch { /* Do not overwrite unreadable legacy records. */ }
  }
  let order: string[] = [];
  try { const value = JSON.parse(storage.getItem(PRESET_ORDER_KEY) ?? "[]"); if (Array.isArray(value)) order = value.filter(id => typeof id === "string"); } catch { /* Legacy alphabetical ordering. */ }
  const positions = new Map(order.map((id, index) => [id, index]));
  return items.sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity) || a.name.localeCompare(b.name, "zh-CN") || a.id.localeCompare(b.id));
}

export function movePreset(items: UserPreset[], id: string, targetId: string): UserPreset[] {
  const from = items.findIndex(item => item.id === id), to = items.findIndex(item => item.id === targetId);
  if (from < 0 || to < 0 || from === to) return items;
  const result = [...items];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}
