import { previewImage } from "../rendering/brightness";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cloneSettings } from "../domain/settings";
import { movePreset, PRESET_ORDER_KEY, PRESET_PREFIX, readPresets, type UserPreset } from "../domain/userPresets";
import type { LiquidGlassSettingsV1, SelectedShapeInfo } from "../domain/types";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";
import type { PaneHost } from "../host/paneHost";
import { loadSample } from "./Preview";
import { PresetDetails } from "./PresetDetails";
import { useI18n } from "./Preferences";

const SHAPE: SelectedShapeInfo = { id: "preset-preview", slideId: "preset-preview", left: 140, top: 57, width: 200, height: 200, rotation: 0, adjustment: 0.2, slideWidth: 480, slideHeight: 315.333333, shapeMode: "roundedRectangle" };
function UserPresetPreview({ settings, renderer }: { settings: LiquidGlassSettingsV1; renderer: LiquidDomRenderer }) {
  const { t } = useI18n();
  const key = JSON.stringify(settings);
  const renderSettings = useMemo(() => JSON.parse(key) as LiquidGlassSettingsV1, [key]);
  const [image, setImage] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setImage("");
    setFailed(false);
    void (async () => {
      try {
        const slideImageBase64 = await loadSample();
        if (cancelled) return;
        const rendered = await renderer.render({ slideImageBase64, shape: SHAPE, settings: { ...renderSettings, shapeMode: "roundedRectangle", outputScale: 2 } });
        if (cancelled) return;
        const preview = await previewImage(rendered.pngBase64, renderSettings.brightness);
        if (!cancelled) setImage(preview);
      } catch { if (!cancelled) setFailed(true); }
    })();
    return () => { cancelled = true; };
  }, [renderer, renderSettings]);
  return <span className="user-preset-preview" aria-hidden="true">{image ? <img src={image} draggable={false} alt="" style={{ left: "8%", top: "8%", width: "84%", height: "84%", borderRadius: "20%" }} /> : <span className="thumbnail-pending">{t(failed ? "预览不可用" : "预览待渲染")}</span>}</span>;
}

export function UserPresets({ settings, renderer, adapter, activePresetId, onApply, onStatus, onDetailChange }: {
  settings: LiquidGlassSettingsV1; renderer: LiquidDomRenderer; adapter: PaneHost;
  activePresetId: string | null; onApply: (settings: LiquidGlassSettingsV1, presetId: string | null) => void;
  onStatus: (message: string) => void; onDetailChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<UserPreset[]>([]);
  const [name, setName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<UserPreset | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const mutation = useRef(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const cancelName = () => { setSavingName(false); setName(""); saveButton.current?.focus(); };
  const inputRef = useRef<HTMLInputElement>(null);
  const detailButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (savingName) inputRef.current?.focus(); }, [savingName]);
  useEffect(() => {
    const reload = () => { try { setItems(readPresets()); } catch { onStatus("无法读取本机预设存储，请检查 WebView2 数据目录权限。"); } };
    reload();
    const changed = (event: StorageEvent) => { if (!event.key || event.key.startsWith(PRESET_PREFIX) || event.key === PRESET_ORDER_KEY) reload(); };
    window.addEventListener("storage", changed);
    if (adapter.available) void adapter.syncShortcuts(readPresets().filter(item => item.pinned)).catch(() => onStatus("顶部菜单同步失败，请重新打开面板。"));
    return () => window.removeEventListener("storage", changed);
  }, [adapter, onStatus]);
  const closeDetail = () => { setDetail(null); onDetailChange(false); requestAnimationFrame(() => detailButton.current?.focus()); };
  const commit = async (key: string, value: string | null) => {
    if (mutation.current) throw new Error("已有保存操作正在进行");
    mutation.current = true; setBusy(true);
    let previous: string | null = null;
    let written = false;
    try {
      previous = localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
      written = true;
      if (adapter.available) await adapter.syncShortcuts(readPresets().filter(item => item.pinned));
      setItems(readPresets());
    } catch (error) {
      if (written && localStorage.getItem(key) === value) {
        if (previous === null) localStorage.removeItem(key); else localStorage.setItem(key, previous);
      }
      throw error;
    } finally { mutation.current = false; setBusy(false); }
  };
  const save = async () => {
    if (!savingName) { setSavingName(true); return; }
    if (!name.trim()) { onStatus("请先给预设起一个名称。"); inputRef.current?.focus(); return; }
    try {
      const item: UserPreset = { id: crypto.randomUUID(), name: name.trim(), description: "", settings: cloneSettings(settings), pinned: false };
      await commit(PRESET_PREFIX + item.id, JSON.stringify(item));
      setName(""); setSavingName(false); onStatus("预设已保存。");
    } catch { onStatus("保存失败，请重试。"); }
  };
  const reorder = async (id: string, target: string) => {
    try { const next = movePreset(readPresets(), id, target); await commit(PRESET_ORDER_KEY, JSON.stringify(next.map(item => item.id))); onStatus("预设顺序已保存。"); }
    catch { onStatus("排序保存失败，请重试。"); }
  };
  return <section className="user-presets">
    <div className="card-heading user-presets-heading"><h2>{t("我的预设")}</h2>
      <div className={`save-preset-form ${savingName ? "editing" : ""}`}>
        <input ref={inputRef} aria-label={t("新预设名称")} aria-hidden={!savingName} tabIndex={savingName ? 0 : -1} placeholder={t("输入预设名称")} maxLength={40} value={name} onChange={event => setName(event.target.value)} onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); }
          if (event.key === "Escape") cancelName();
        }} />{savingName && <button type="button" className="text-button" disabled={busy} onClick={cancelName}>{t("取消")}</button>}<button ref={saveButton} type="button" disabled={busy || (savingName && !name.trim())} className="primary save-preset-button" onClick={() => void save()}>{t(savingName ? "确认" : "保存预设")}</button>
      </div>
    </div>
    {items.length > 0 && <>
      <div className="preset-grid user-preset-grid">{items.map(item => <article key={item.id} className={`user-preset-card ${activePresetId === item.id ? "active" : ""} ${dragging === item.id ? "dragging" : ""} ${dropTarget === item.id ? "drop-target" : ""}`}
        onDragOver={event => { if (dragging && dragging !== item.id) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setDropTarget(item.id); } }}
        onDrop={event => { event.preventDefault(); const id = event.dataTransfer.getData("text/plain"); if (id === dragging && !busy) void reorder(id, item.id); setDragging(null); setDropTarget(null); }}>
        <button className="preset-drag-handle" type="button" disabled={busy} draggable={!busy} aria-label={t("拖动调整顺序")} title={t("拖动排序；方向键上下移动")}
          onDragStart={event => { setDragging(item.id); event.dataTransfer.setData("text/plain", item.id); event.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { setDragging(null); setDropTarget(null); }}
          onKeyDown={event => { const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0; const target = items[items.findIndex(value => value.id === item.id) + offset]; if (offset && target) { event.preventDefault(); void reorder(item.id, target.id); } }}>⠿</button>
        <button type="button" disabled={busy} className="user-preset-apply" aria-pressed={activePresetId === item.id} title={t("载入材质后，点击应用效果写入 PPT。")}
          onClick={() => { onApply({ ...cloneSettings(item.settings), shapeMode: settings.shapeMode }, item.id); onStatus("预设已载入，点击应用效果写入图形。"); }}>
          <UserPresetPreview settings={item.settings} renderer={renderer} /><span className="user-preset-copy"><strong>{item.name}</strong><small>{item.description || t("自定义材质")}</small></span>
        </button>
        <button type="button" disabled={busy} className="user-preset-edit" aria-label={`${t("预设详情")} · ${item.name}`} title={t("预设详情")} onClick={event => { detailButton.current = event.currentTarget; setDetail(item); onDetailChange(true); }}>↗</button>
      </article>)}</div>
    </>}
    {detail && createPortal(<PresetDetails liveRibbonPins={adapter.liveRibbonPins} supportsRibbonPins={adapter.supportsRibbonPins !== false} item={detail} renderer={renderer} onClose={closeDetail} onSave={async item => {
      const current = readPresets().find(value => value.id === detail.id);
      if (JSON.stringify(current) !== JSON.stringify(detail)) throw new Error("预设已在其他窗口更改，请返回列表后重新打开。 ");
      await commit(PRESET_PREFIX + item.id, JSON.stringify(item));
      if (activePresetId === item.id) onApply({ ...cloneSettings(item.settings), shapeMode: settings.shapeMode }, item.id);
      onStatus("预设已保存。");
    }} onDelete={async () => { await commit(PRESET_PREFIX + detail.id, null); if (activePresetId === detail.id) onApply(cloneSettings(settings), null); onStatus("预设已删除。"); }} />, document.body)}
  </section>;
}
