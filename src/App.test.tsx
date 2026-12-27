import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cloneSettings } from "./domain/settings";
import type { SelectedShapeInfo } from "./domain/types";

// This harness exercises App's selection lifecycle, independently of preference context.
vi.mock("./ui/Preferences", () => ({
  useI18n: () => ({ t: (text: string) => text }),
  PreferencesPage: () => null,
}));

// Run App's hook lifecycle without a browser/GPU; host reads deliberately return fresh objects.
const hooks = vi.hoisted(() => ({
  cursor: 0, dirty: false, slots: [] as unknown[],
  effects: [] as { deps?: unknown[]; cleanup?: () => void; run?: () => void | (() => void) }[],
}));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  const memo = (factory: () => unknown, deps: unknown[]) => {
    const index = hooks.cursor++;
    const previous = hooks.slots[index] as { deps: unknown[]; value: unknown } | undefined;
    if (!previous || deps.some((dep, i) => !Object.is(dep, previous.deps[i]))) {
      hooks.slots[index] = { deps, value: factory() };
    }
    return (hooks.slots[index] as { value: unknown }).value;
  };
  return { ...react,
    useMemo: memo,
    useCallback: (callback: unknown, deps: unknown[]) => memo(() => callback, deps),
    useRef: (value: unknown) => memo(() => ({ current: value }), []),
    useState: (initial: unknown) => {
      const index = hooks.cursor++;
      if (!(index in hooks.slots)) hooks.slots[index] = typeof initial === "function" ? initial() : initial;
      return [hooks.slots[index], (next: unknown) => {
        const value = typeof next === "function" ? next(hooks.slots[index]) : next;
        if (!Object.is(value, hooks.slots[index])) { hooks.slots[index] = value; hooks.dirty = true; }
      }];
    },
    useEffect: (run: () => void | (() => void), deps: unknown[]) => {
      const index = hooks.cursor++;
      const previous = hooks.effects[index];
      if (!previous || deps.some((dep, i) => !Object.is(dep, previous.deps?.[i]))) {
        hooks.effects[index] = { deps, cleanup: previous?.cleanup, run };
      }
    },
  };
});
const host = vi.hoisted(() => ({
  available: true, inspectSelection: vi.fn(), captureBackground: vi.fn(async () => "background"),
  watchSelection: vi.fn(async () => {}), ready: vi.fn(async () => {}),
  applyFill: vi.fn(async () => true),
  onSelectionChanged: undefined as undefined | (() => void),
  onHidden: undefined as undefined | (() => void), onShown: undefined as undefined | (() => void),
}));
vi.mock("./host/ComHostAdapter", () => ({ ComHostAdapter: class { constructor() { return host; } } }));
vi.mock("./rendering/LiquidDomRenderer", () => ({ WebGpuLiquidDomRenderer: class {
  destroy() {}
  async render() { return { pngBase64: "glass", width: 200, height: 200 }; }
} }));
import App from "./App";
import { Preview } from "./ui/Preview";

const shape: SelectedShapeInfo = { id: "1", presentationId: "doc", slideId: "slide", left: 0, top: 0,
  width: 100, height: 100, rotation: 0, adjustment: null, shapeMode: "circle", slideWidth: 960, slideHeight: 540 };
let tree: ReactElement;
function render() {
  hooks.cursor = 0; hooks.dirty = false; tree = App();
  for (const effect of hooks.effects) if (effect?.run) {
    effect.cleanup?.(); const run = effect.run; effect.run = undefined; effect.cleanup = run() || undefined;
  }
}
async function settle() {
  for (let i = 0; i < 20; i++) { await Promise.resolve(); if (hooks.dirty) render(); }
}
function find(element: ReactElement, matches: (element: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | undefined {
  if (matches(element as ReactElement<Record<string, unknown>>)) return element as ReactElement<Record<string, unknown>>;
  const children = (element.props as { children?: unknown }).children;
  for (const child of [children].flat(Infinity)) {
    if (child && typeof child === "object" && "type" in child) {
      const found = find(child as ReactElement, matches); if (found) return found;
    }
  }
}
function preview(element: ReactElement) { return find(element, (item) => item.type === Preview); }
async function tick(ms = 180) { await vi.advanceTimersByTimeAsync(ms); await settle(); }
beforeEach(async () => {
  vi.useFakeTimers(); vi.stubGlobal("window", globalThis); vi.stubGlobal("navigator", { gpu: {} });
  hooks.cursor = 0; hooks.slots = []; hooks.effects = []; hooks.dirty = false;
  host.captureBackground.mockClear(); host.inspectSelection.mockImplementation(async () => ({ shape: { ...shape }, savedSettings: null }));
  render(); await settle();
  (preview(tree)!.props.onModeChange as (real: boolean) => void)(true); await settle();
});
afterEach(() => {
  for (const effect of hooks.effects) effect?.cleanup?.();
  vi.useRealTimers(); vi.unstubAllGlobals();
});
describe("real preview refresh lifecycle", () => {
  it("captures once and stays idle despite fresh COM selection objects", async () => {
    await tick(); await tick(2000);
    expect(host.captureBackground).toHaveBeenCalledTimes(1);
    expect(preview(tree)!.props.source).toMatchObject({ slideImageBase64: "background" });
  });
  it("coalesces selection notifications and refreshes after geometry changes", async () => {
    await tick();
    host.inspectSelection.mockImplementation(async () => ({ shape: { ...shape, left: 40 }, savedSettings: null }));
    host.onSelectionChanged!(); await settle(); await tick(100);
    host.onSelectionChanged!(); await settle(); await tick(100);
    expect(host.captureBackground).toHaveBeenCalledTimes(1);
    await tick(); await tick(2000);
    expect(host.captureBackground).toHaveBeenCalledTimes(2);
  });
  it("cancels pending captures when hidden and refreshes once when shown", async () => {
    host.onHidden!(); await settle(); await tick(2000);
    expect(host.captureBackground).not.toHaveBeenCalled();
    host.onShown!(); await settle(); await tick(); await tick(2000);
    expect(host.captureBackground).toHaveBeenCalledTimes(1);
  });
  it("cancels pending captures when returning to sample mode", async () => {
    (preview(tree)!.props.onModeChange as (real: boolean) => void)(false); await settle(); await tick(2000);
    expect(host.captureBackground).not.toHaveBeenCalled();
  });
  it("reuses the background while editing material parameters", async () => {
    await tick();
    const control = find(tree, (item) => (item.props.definition as { key?: string } | undefined)?.key === "blur")!;
    (control.props.onChange as (value: number) => void)(30); await settle(); await tick(2000);
    expect(host.captureBackground).toHaveBeenCalledTimes(1);
    expect((preview(tree)!.props.settings as { blur: number }).blur).toBe(30);
  });
  it("keeps the pending material when slide preview first tracks a previously saved shape", async () => {
    const savedSettings = { ...cloneSettings(), shapeMode: "circle" as const };
    host.inspectSelection.mockImplementation(async () => ({ shape: { ...shape }, savedSettings: { ...savedSettings } }));
    host.onSelectionChanged!(); await settle();
    (preview(tree)!.props.onModeChange as (real: boolean) => void)(false); await settle();
    const pearl = () => find(tree, item => typeof item.props.className === "string" && item.props.className.startsWith("preset white"))!;
    (pearl().props.onClick as () => void)(); await settle();
    (preview(tree)!.props.onModeChange as (real: boolean) => void)(true); await settle();
    host.inspectSelection.mockImplementation(async () => ({ shape: { ...shape, left: 35, width: 115 }, savedSettings: { ...savedSettings } }));
    host.onSelectionChanged!(); await settle(); await tick();
    expect(preview(tree)!.props.source).toMatchObject({ shape: { left: 35, width: 115 } });
    expect(preview(tree)!.props.settings).toMatchObject({ tint: { a: 0.6 } });
    expect(pearl().props["aria-pressed"]).toBe(true);
  });
  it("reads an external material edit and restores saved settings after changing or clearing the selection", async () => {
    let savedSettings = { ...cloneSettings(), blur: 8 };
    let selected = { ...shape };
    const read = async () => ({ shape: selected, savedSettings: { ...savedSettings } });
    host.inspectSelection.mockImplementation(read);
    host.onSelectionChanged!(); await settle();
    const changeBlur = async () => {
      const control = find(tree, item => (item.props.definition as { key?: string } | undefined)?.key === "blur")!;
      (control.props.onChange as (value: number) => void)(37); await settle();
    };
    await changeBlur();
    savedSettings = { ...savedSettings, blur: 14 };
    host.onSelectionChanged!(); await settle();
    expect(preview(tree)!.props.settings).toMatchObject({ blur: 14 });
    await changeBlur();
    selected = { ...selected, slideId: "next" };
    host.onSelectionChanged!(); await settle();
    expect(preview(tree)!.props.settings).toMatchObject({ blur: 14 });
    await changeBlur();
    host.inspectSelection.mockRejectedValueOnce(new Error("no selection"));
    host.onSelectionChanged!(); await settle();
    host.onSelectionChanged!(); await settle();
    expect(preview(tree)!.props.settings).toMatchObject({ blur: 14 });
  });
  it("reuses the completed apply result without another background capture", async () => {
    await tick();
    const button = find(tree, (item) => item.props.className === "primary apply-button")!;
    (button.props.onClick as () => void)(); await settle(); await tick(2000);
    // One preview capture and one explicit apply capture, with no third refresh.
    expect(host.captureBackground).toHaveBeenCalledTimes(2);
    expect(preview(tree)!.props.source).toMatchObject({ rendered: { pngBase64: "glass" } });
  });
});
