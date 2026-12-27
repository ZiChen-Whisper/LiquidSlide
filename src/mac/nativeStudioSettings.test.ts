import { expect, it } from "vitest";
import { cloneSettings } from "../domain/settings";
import { changeStudioSetting, studioSettings } from "./nativeStudioSettings";

it("round-trips every setting independently of Swift dictionary field order", () => {
  const settings = { ...cloneSettings(), specularWidth: "hairline" as const, tint: { r: 0.13, g: 0.24, b: 0.99, a: 0.43 } };
  expect(studioSettings(Object.fromEntries(Object.entries(settings).reverse()))).toEqual(settings);
});
it("preserves other fields and clamps native edits to their renderer ranges", () => {
  const initial = cloneSettings();
  expect(changeStudioSetting(initial, "brightness", -500)).toEqual({ ...initial, brightness: -100 });
  expect(changeStudioSetting(initial, "brightness", NaN)).toBe(initial);
  expect(changeStudioSetting(initial, "outputScale", 12)).toBe(initial);
  expect(changeStudioSetting(initial, "tint", { r: 1, g: 0, b: -0.001, a: 1.1 }).tint).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  expect(changeStudioSetting(initial, "__proto__", {})).toBe(initial);
});
