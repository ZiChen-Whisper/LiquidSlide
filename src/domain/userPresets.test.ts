import { describe, expect, it } from "vitest";
import { cloneSettings } from "./settings";
import { movePreset, PRESET_ORDER_KEY, PRESET_PREFIX, readPresets } from "./userPresets";

function storage(entries: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(entries));
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => values.clear(),
  };
}
const record = (name: string) => JSON.stringify({ name, settings: cloneSettings() });

describe("saved preset ordering and compatibility", () => {
  it("restores a moved order on a fresh read while retaining preset content", () => {
    const saved = storage({ [PRESET_PREFIX + "a"]: record("Alpha"), [PRESET_PREFIX + "b"]: record("Beta"), [PRESET_PREFIX + "c"]: record("Gamma") });
    const moved = movePreset(readPresets(saved), "c", "a");
    saved.setItem(PRESET_ORDER_KEY, JSON.stringify(moved.map(item => item.id)));
    const reopened = readPresets(saved);
    expect(reopened.map(item => item.id)).toEqual(["c", "a", "b"]);
    expect(reopened.map(item => item.name)).toEqual(["Gamma", "Alpha", "Beta"]);
    expect(reopened.every(item => item.settings.blur === cloneSettings().blur)).toBe(true);
  });

  it("keeps legacy entries and unreadable records untouched, appending newly saved entries", () => {
    const saved = storage({
      [PRESET_PREFIX + "a"]: record("Alpha"), [PRESET_PREFIX + "b"]: record("Beta"),
      [PRESET_PREFIX + "bad"]: "{incomplete", [PRESET_PREFIX + "wrong"]: JSON.stringify({ name: "Invalid", settings: { schemaVersion: 2 } }),
      [PRESET_ORDER_KEY]: JSON.stringify(["deleted", "b", 42]),
    });
    const reopened = readPresets(saved);
    expect(reopened.map(item => item.id)).toEqual(["b", "a"]);
    expect(reopened[0]).toMatchObject({ description: "", pinned: false });
    expect(saved.getItem(PRESET_PREFIX + "bad")).toBe("{incomplete");
    saved.setItem(PRESET_ORDER_KEY, "not JSON");
    expect(readPresets(saved).map(item => item.name)).toEqual(["Alpha", "Beta"]);
  });

  it("moves in both directions without dropping entries and ignores unavailable targets", () => {
    const items = readPresets(storage({ [PRESET_PREFIX + "a"]: record("Alpha"), [PRESET_PREFIX + "b"]: record("Beta"), [PRESET_PREFIX + "c"]: record("Gamma") }));
    expect(movePreset(items, "a", "c").map(item => item.id)).toEqual(["b", "c", "a"]);
    expect(movePreset(items, "c", "a").map(item => item.id)).toEqual(["c", "a", "b"]);
    expect(movePreset(items, "a", "a")).toEqual(items);
    expect(movePreset(items, "missing", "a")).toEqual(items);
    expect(movePreset(items, "a", "missing")).toEqual(items);
    expect(items.map(item => item.id)).toEqual(["a", "b", "c"]);
  });
});
