import { PRESET_ORDER_KEY, PRESET_PREFIX, readPresets, type UserPreset } from "../domain/userPresets";

type Row = [key: string, value: string];
export type PresetChange = [key: string, previous: string | null, value: string | null];
export type PresetSnapshot = { rows: Row[]; revision: number };

function presetKey(key: unknown): key is string {
  return typeof key === "string" && (key === PRESET_ORDER_KEY || (key.startsWith(PRESET_PREFIX) && key.length > PRESET_PREFIX.length));
}

export function readPresetRows(storage: Storage): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (presetKey(key)) {
      const value = storage.getItem(key);
      if (value !== null) rows.push([key, value]);
    }
  }
  return rows.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}

export function diffPresets(before: Row[], after: Row[]): PresetChange[] {
  const from = new Map(before), to = new Map(after);
  const changes: PresetChange[] = [];
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    const previous = from.get(key) ?? null, value = to.get(key) ?? null;
    if (previous !== value) changes.push([key, previous, value]);
  }
  return changes;
}

function write(storage: Storage, key: string, value: string | null) {
  if (value === null) storage.removeItem(key);
  else storage.setItem(key, value);
}

export function replacePresetMirror(storage: Storage, snapshot: PresetSnapshot) {
  if (!snapshot.rows.every(([key, value]) => presetKey(key) && typeof value === "string")) throw new Error("预设列表格式无效。");
  const changes = diffPresets(readPresetRows(storage), snapshot.rows);
  for (const [key,, value] of changes) write(storage, key, value);
  if (changes.length) window.dispatchEvent(new StorageEvent("storage"));
}

// Office's existing storage is authoritative, including unpinned and legacy records.
export class OfficePresetStore {
  private serialized?: string;
  private revision = 0;
  constructor(private readonly storage: Storage, private readonly syncPins: (pins: UserPreset[]) => Promise<void>) {}
  snapshot(): PresetSnapshot {
    const rows = readPresetRows(this.storage);
    const serialized = JSON.stringify(rows);
    if (serialized !== this.serialized) { this.serialized = serialized; this.revision++; }
    return { rows, revision: this.revision };
  }
  async commit(changes: unknown) {
    if (!Array.isArray(changes)) throw new Error("预设修改格式无效。");
    const keys = new Set<string>();
    const pending: PresetChange[] = [];
    for (const row of changes) {
      if (!Array.isArray(row) || row.length !== 3) throw new Error("预设修改格式无效。");
      const [key, previous, value] = row;
      if (!presetKey(key) || keys.has(key) || (previous !== null && typeof previous !== "string") ||
          (value !== null && typeof value !== "string")) throw new Error("预设修改格式无效。");
      keys.add(key);
      const current = this.storage.getItem(key);
      if (current === value) continue;
      if (current !== previous) throw new Error("预设已在其他窗口更改，请重新打开预设。");
      pending.push([key, previous, value]);
    }
    const applied: PresetChange[] = [];
    try {
      for (const row of pending) { write(this.storage, row[0], row[2]); applied.push(row); }
      await this.syncPins(readPresets(this.storage).filter(item => item.pinned));
    } catch (error) {
      for (const [key, previous, value] of applied) {
        if (this.storage.getItem(key) === value) write(this.storage, key, previous);
      }
      throw error;
    }
    if (applied.length) window.dispatchEvent(new StorageEvent("storage"));
    return this.snapshot();
  }
}
