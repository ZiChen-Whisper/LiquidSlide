import { expect, it } from "vitest";
import { applyPreset } from "../domain/presets";
import { cloneSettings } from "../domain/settings";
import { recognizeMaterial, sameMaterial } from "./studioMaterial";

it("restores the applied preset identity when multiple presets use identical optics", () => {
  const settings = applyPreset("white", cloneSettings());
  const library = ["first", "second"].map(id => ({id, name:id, description:"", settings}));
  expect(recognizeMaterial({...settings, shapeMode:"circle"}, "second", library)).toBe("second");
  expect(recognizeMaterial(settings, "white", library)).toBe("white");
  expect(recognizeMaterial({...settings, opacity:0.1}, "second", library)).toBeNull();
});

it("compares restored values independently of their serialized key order and detects pending changes", () => {
  const settings = cloneSettings();
  const reordered = {...settings, tint:{a:0.1,b:1,g:1,r:1}};
  expect(sameMaterial(settings, reordered)).toBe(true);
  expect(sameMaterial(settings, {...reordered, outputScale:1})).toBe(false);
});
