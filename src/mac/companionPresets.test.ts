import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cloneSettings } from "../domain/settings";
import { PRESET_ORDER_KEY, PRESET_PREFIX } from "../domain/userPresets";
import { OfficePresetStore, diffPresets, readPresetRows, replacePresetMirror } from "./companionPresets";

function storage(entries: Record<string, string> = {}): Storage {
  const items = new Map(Object.entries(entries));
  return {
    get length() { return items.size; },
    key: index => [...items.keys()][index] ?? null,
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: key => { items.delete(key); },
    clear: () => items.clear()
  };
}
const first = PRESET_PREFIX + "旧材质", second = PRESET_PREFIX + "b";
const record = JSON.stringify({ name: "Diffuse", settings: cloneSettings(), pinned: false });
beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("StorageEvent", Event);
});
afterEach(() => vi.unstubAllGlobals());

it("copies unpinned, ordered and unreadable legacy records without sharing unrelated keys", async () => {
  const office = storage({ [first]: record, [second]: "{legacy", [PRESET_ORDER_KEY]: JSON.stringify(["b", "旧材质"]), private: "office" });
  const web = storage({ [PRESET_PREFIX + "stale"]: "other deck", private: "web" });
  const sync = vi.fn().mockResolvedValue(undefined);
  const store = new OfficePresetStore(office, sync);
  const before = store.snapshot();
  replacePresetMirror(web, before);
  expect(readPresetRows(web)).toEqual(before.rows);
  expect(web.getItem("private")).toBe("web");
  const pinned = JSON.stringify({ ...JSON.parse(record), pinned: true });
  web.setItem(first, pinned);
  const changed = await store.commit(diffPresets(before.rows, readPresetRows(web)));
  expect(changed.revision).toBe(before.revision + 1);
  expect(sync.mock.calls[0][0].map((item: { id: string }) => item.id)).toEqual(["旧材质"]);
  expect(office.getItem(second)).toBe("{legacy");
  expect(store.snapshot().revision).toBe(changed.revision);
});

it("rejects stale writes, out-of-scope keys and duplicate changes without partial edits", async () => {
  const office = storage({ [first]: "new", [second]: "saved", private: "secret" });
  const store = new OfficePresetStore(office, async () => {});
  for (const bad of [[[first, "old", "changed"]], [["private", "secret", null]], [[first, "new", null], [first, null, "changed"]]]) {
    await expect(store.commit([[second, "saved", null], ...bad])).rejects.toThrow();
    expect(office.getItem(second)).toBe("saved");
    expect(office.getItem(first)).toBe("new");
    expect(office.getItem("private")).toBe("secret");
  }
});

it("restores a failed shortcut update while retaining intervening edits from the embedded pane", async () => {
  const office = storage({ [first]: "previous", [second]: "previous" });
  const store = new OfficePresetStore(office, async () => {
    office.setItem(first, "concurrent"); throw Error("service unavailable");
  });
  await expect(store.commit([[first, "previous", null], [second, "previous", "changed"]])).rejects.toThrow();
  expect(office.getItem(first)).toBe("concurrent");
  expect(office.getItem(second)).toBe("previous");
});
