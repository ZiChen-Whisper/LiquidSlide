import { previewImage } from "../rendering/brightness";
import { useI18n } from "./Preferences";
import { previewBounds } from "../domain/previewBounds";
import { useEffect, useState } from "react";
import type { LiquidGlassSettingsV1, SelectedShapeInfo, RenderResult } from "../domain/types";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";

export interface PreviewSource { slideImageBase64: string; shape: SelectedShapeInfo; rendered?: RenderResult; settings?: LiquidGlassSettingsV1 }
const samples = new Map<string, Promise<string>>();
export function loadSample(path = "assets/preview-background.png"): Promise<string> {
  if (path === "assets/preview-background.png" && document.documentElement.dataset.platform === "mac") path = "assets/preview-background.webp";
  const cached = samples.get(path);
  if (cached) return cached;
  const samplePromise = new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      canvas.getContext("2d")!.drawImage(image, 0, 0);
      resolve(canvas.toDataURL("image/png").split(",")[1]);
    };
    image.onerror = () => {
      if (document.documentElement.dataset.platform !== "mac" && !image.src.endsWith("preview-fallback.svg")) {
        image.src = "assets/preview-fallback.svg";
        return;
      }
      samples.delete(path); reject(new Error("示例背景加载失败"));
    };
    image.src = path;
  });
  samples.set(path, samplePromise);
  return samplePromise;
}

export interface PreviewFrame { image: string; background: string; shape: SelectedShapeInfo; real: boolean }

export async function renderPreviewFrame(settings: LiquidGlassSettingsV1, renderer: LiquidDomRenderer,
  source: PreviewSource | null, sampleBackground?: string, current = () => true, sampleShape?: SelectedShapeInfo): Promise<PreviewFrame | null> {
  const circle = settings.shapeMode === "circle";
  const shape = source?.shape ?? sampleShape ?? {
    id: "preview", slideId: "preview", left: circle ? 165 : 75, top: 88,
    width: circle ? 150 : 330, height: 150, rotation: 0, adjustment: 0.2, shapeMode: circle ? "circle" as const : "roundedRectangle" as const,
    slideWidth: 480, slideHeight: 315.333333
  };
  const background = source?.slideImageBase64 ?? await loadSample(sampleBackground);
  if (!current()) return null;
  const rendered = source?.rendered && JSON.stringify(source.settings) === JSON.stringify(settings) ? source.rendered : await renderer.render({ slideImageBase64: background, shape,
    settings: { ...settings, shapeMode: source ? shape.shapeMode ?? settings.shapeMode : shape.shapeMode ?? "roundedRectangle", outputScale: source ? settings.outputScale : 2 } });
  if (!current()) return null;
  const image = await previewImage(rendered.pngBase64, settings.brightness);
  return current() ? { image, background, shape, real: Boolean(source) } : null;
}

export function Preview({ settings, renderer, source, real = false, onModeChange, available = false, disabled = false, active = true, heading, sampleBackground = "assets/preview-background.png" }: {
  settings: LiquidGlassSettingsV1; renderer: LiquidDomRenderer; source: PreviewSource | null;
  real?: boolean; onModeChange: (real: boolean) => void; available?: boolean; disabled?: boolean;
  active?: boolean;
  heading?: string;
  sampleBackground?: string;
}) {
  const { t } = useI18n();
  const [frame, setFrame] = useState<PreviewFrame | null>(null);
  const [error, setError] = useState("");
  const [rendering, setRendering] = useState(false);
  const unsupportedReal = real && (settings.shapeMode === "custom" || source?.shape.shapeMode === "custom");
  useEffect(() => {
    if (!active) { setRendering(false); return; }
    let cancelled = false;
    setRendering(true);
    const timeout = window.setTimeout(async () => {
      try {
        if (unsupportedReal) { setFrame(null); setError(""); return; }
        if (real && !source) { setFrame(null); return; }
        const nextFrame = await renderPreviewFrame(settings, renderer, source, sampleBackground, () => !cancelled);
        if (!cancelled && nextFrame) {
          setFrame(nextFrame);
          setError("");
        }
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "预览渲染失败");
      } finally { if (!cancelled) setRendering(false); }
    }, 180);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [renderer, settings, source, real, unsupportedReal, active, sampleBackground]);

  const bounds = frame ? (frame.real ? previewBounds(frame.shape) : { left: 0, top: 0, width: frame.shape.slideWidth, height: frame.shape.slideHeight }) : null;
  const modeSwitch = <div className="preview-switch" role="group" aria-label={t("预览来源")}>
      <span className={`switch-thumb ${real ? "real" : ""}`} aria-hidden="true" />
      <button type="button" aria-pressed={!real} disabled={disabled} title={t("使用固定背景查看材质，不修改幻灯片")} onClick={() => onModeChange(false)}>{t("示例背景")}</button>
      <button type="button" aria-pressed={real} disabled={disabled || !available} title={t("读取所选图形后方的幻灯片背景；应用效果才会写入 PPT")} onClick={() => onModeChange(true)}>{t("幻灯片背景")}</button>
    </div>;
  return <>
    {heading && <div className="card-heading preview-heading"><h2>{heading}</h2>{modeSwitch}</div>}
    <div className={`preview ${unsupportedReal ? "unsupported-real-preview" : ""}`} aria-label={t("液态玻璃预览")} aria-busy={rendering}
    style={{
      aspectRatio: bounds ? `${bounds.width} / ${bounds.height}` : "1440 / 946",
    }}>
    <img className="preview-background" alt="" aria-hidden="true" draggable={false}
      src={frame ? `data:image/png;base64,${frame.background}` : sampleBackground} style={{
        left: frame && bounds ? `${-bounds.left / bounds.width * 100}%` : "0",
        top: frame && bounds ? `${-bounds.top / bounds.height * 100}%` : "0",
        width: frame && bounds ? `${frame.shape.slideWidth / bounds.width * 100}%` : "100%",
        height: frame && bounds ? `${frame.shape.slideHeight / bounds.height * 100}%` : "100%"
      }} />
    {!heading && modeSwitch}
    {unsupportedReal && <div className="preview-unsupported" role="status">
      <div className="preview-unsupported-card"><strong>{t("真实预览暂不支持")}</strong><span>{t("当前自由轮廓将使用圆角矩形示例展示；应用效果仍支持此图形。")}</span></div>
    </div>}
    {frame && bounds && <img className="sample-material" src={frame.image}
      alt={t(frame.real ? "当前选区与真实背景的玻璃效果" : "示例背景上的玻璃效果")} style={{
        left: `${(frame.shape.left - bounds.left) / bounds.width * 100}%`, top: `${(frame.shape.top - bounds.top) / bounds.height * 100}%`,
        width: `${frame.shape.width / bounds.width * 100}%`, height: `${frame.shape.height / bounds.height * 100}%`,
        transform: `rotate(${frame.shape.rotation}deg)`,
        maskImage: frame.shape.maskBase64 ? `url("${frame.shape.maskBase64.startsWith("data:") ? frame.shape.maskBase64 : `data:image/png;base64,${frame.shape.maskBase64}`}")` : undefined,
        maskSize: "100% 100%",
        maskRepeat: "no-repeat",
        borderRadius: frame.shape.shapeMode === "custom" ? "0" : (frame.shape.shapeMode ?? settings.shapeMode) === "circle" ? "50%" : `${(frame.shape.adjustment ?? 0.16667) * Math.min(frame.shape.width, frame.shape.height) / frame.shape.width * 100}% / ${(frame.shape.adjustment ?? 0.16667) * Math.min(frame.shape.width, frame.shape.height) / frame.shape.height * 100}%`
      }} />}
    {error && <span className="preview-error" role="alert">{t(error)}</span>}
    {(!heading || rendering || (real && !frame)) && <small>{t(rendering ? "正在渲染…" : real && !frame ? "等待有效选区…" : frame?.real ? "当前选区 · 真实背景" : "示例材质")}</small>}
  </div></>;
}
