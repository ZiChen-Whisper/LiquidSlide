import { PRESET_PREFIX, type UserPreset } from "../domain/userPresets";
import { completeStudioSettings } from "./nativeStudioSettings";
import type { PresetChange } from "./companionPresets";

type Entry = Omit<UserPreset,"id"|"pinned">;
const invalid = "预设文件格式或参数无效，请选择 LiquidSlide 导出的 JSON 文件。";
const canonical = (name:string) => name.normalize("NFC").toLowerCase();
function parseEntry(value:unknown):Entry {
  if (!value || typeof value !== "object") throw Error(invalid);
  const {name,description,settings:raw} = value as Entry;
  if (typeof name !== "string" || !name.trim() || name.length > 40 ||
      typeof description !== "string" || description.length > 240 || !raw) throw Error(invalid);
  try { return {name:name.trim(),description,settings:completeStudioSettings(raw)}; }
  catch { throw Error(invalid); }
}

export function prepareImport(raw:unknown, existing:UserPreset[]) {
  if (!raw || typeof raw !== "object" || !("format" in raw) || raw.format !== "LiquidSlide/1" ||
      !("presets" in raw) || !Array.isArray(raw.presets) || raw.presets.length < 1 || raw.presets.length > 500) throw Error(invalid);
  const incoming = raw.presets.map(parseEntry);
  const reserved = new Set([...existing,...incoming].map(p => canonical(p.name)));
  const seen = new Set<string>();
  return incoming.map(item => {
    const key = canonical(item.name);
    const matches = existing.filter(row => canonical(row.name) === key);
    const duplicate = seen.has(key);
    seen.add(key);
    const conflict = matches.length > 0 || duplicate;
    const previous = !duplicate && matches.length === 1 ? matches[0] : undefined;
    let copy = item.name;
    if (conflict) {
      for (let n=2;reserved.has(canonical(copy));n++) {
        const suffix = " (" + n + ")";
        copy = item.name.slice(0,40-suffix.length).replace(/[\uD800-\uDBFF]$/, "") + suffix;
      }
      reserved.add(canonical(copy));
    }
    const changed = previous ? Object.keys(item.settings).filter(k => {
      const field = k as keyof typeof item.settings;
      return JSON.stringify(previous.settings[field]) !== JSON.stringify(item.settings[field]);
    }) : [];
    return {item,previous,conflict,copy,changed};
  });
}

export function importChanges(plan:ReturnType<typeof prepareImport>, mode:unknown, storage:Storage):PresetChange[] {
  if (!["skip","copy","replace"].includes(String(mode))) throw Error(invalid);
  const rows:PresetChange[]=[];
  for (const {item,previous,conflict,copy} of plan) {
    if (conflict && mode === "skip") continue;
    const old = mode === "replace" ? previous : undefined;
    const id = old?.id ?? crypto.randomUUID();
    const key = PRESET_PREFIX + id;
    const next = {...item,id,name:old ? item.name : copy,pinned:old?.pinned === true};
    rows.push([key,old ? storage.getItem(key) : null,JSON.stringify(next)]);
  }
  return rows;
}
