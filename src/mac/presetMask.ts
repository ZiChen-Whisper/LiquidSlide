import { getPreset, resolveGeometry, type PresetGuide } from "@pptx-studio/geometry";
import type { SelectedShapeInfo } from "../domain/types";
import { canvasPngBase64 } from "../rendering/image";

export interface DrawingPreset {
  name: string;
  adjustments: PresetGuide[];
}

export function presetFillPaths(preset: DrawingPreset, width: number, height: number) {
  const definition = getPreset(preset.name);
  if (!definition) throw new Error("无法读取此 PowerPoint 预设形状的几何定义。");
  const guides = new Map(definition.avLst.map(guide => [guide.name, guide]));
  for (const guide of preset.adjustments) guides.set(guide.name, guide);
  const geometry = { ...definition, avLst: [...guides.values()] };
  const paths = resolveGeometry(geometry, {w: width, h: height}).paths.filter(path => path.fill !== "none");
  if (paths.some(path => !path.finite)) throw new Error("PowerPoint 形状的轮廓坐标无效。");
  return paths.map(path => path.d);
}

export function renderPresetMask(preset: DrawingPreset, shape: SelectedShapeInfo): string {
  // DrawingML formulas can contain literal EMUs as well as relative coordinates.
  const width = Math.round(shape.width * 12700), height = Math.round(shape.height * 12700);
  const paths = presetFillPaths(preset, width, height);
  const slideScale = 2560 / Math.max(shape.slideWidth, shape.slideHeight);
  const scale = slideScale * Math.min(shape.slideWidth / shape.width, shape.slideHeight / shape.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(shape.width * scale));
  canvas.height = Math.max(1, Math.round(shape.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法创建图形轮廓画布。");
  context.translate(shape.flipH ? canvas.width : 0, shape.flipV ? canvas.height : 0);
  context.scale((shape.flipH ? -1 : 1) * canvas.width / width, (shape.flipV ? -1 : 1) * canvas.height / height);
  context.fillStyle = "white";
  for (const path of paths) context.fill(new Path2D(path));
  return canvasPngBase64(canvas);
}
