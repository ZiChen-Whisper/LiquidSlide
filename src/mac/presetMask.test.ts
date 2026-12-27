import { expect, it } from "vitest";
import { presetFillPaths } from "./presetMask";

it("aligns the five outer points of PowerPoint's default star with its native selection frame", () => {
  const [path] = presetFillPaths({name: "star5", adjustments: []}, 1000, 1000);
  const vertices = [...path.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)]
    .map(match => [Math.round(Number(match[1])), Math.round(Number(match[2]))]);
  expect(vertices.filter((_, index) => index % 2 === 0)).toEqual([
    [0, 382], [500, 0], [1000, 382], [809, 1000], [191, 1000]
  ]);
});

it("uses the document's yellow handle positions and excludes stroke-only decoration", () => {
  const arrow = presetFillPaths({name: "rightArrow", adjustments: [
    {name: "adj1", fmla: ["val", "20000"]}, {name: "adj2", fmla: ["val", "25000"]}
  ]}, 2000, 1000);
  expect(arrow).toEqual(["M0 400L1750 400L1750 0L2000 500L1750 1000L1750 600L0 600Z"]);
  expect(presetFillPaths({name: "smileyFace", adjustments: []}, 1000, 1000)).toHaveLength(2);
});
