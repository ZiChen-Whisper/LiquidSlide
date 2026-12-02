import { useState } from "react";
import { cloneSettings, DEFAULT_SETTINGS } from "../domain/settings";
import type { UserPreset } from "../domain/userPresets";
import type { LiquidGlassSettingsV1 } from "../domain/types";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";
import { Preview } from "./Preview";
import { ColorPicker } from "./ColorPicker";
import { ParameterControl } from "./ParameterControl";
import { PARAMETER_GROUPS } from "./parameterDefinitions";
import { useI18n } from "./Preferences";

export function PresetDetails({ supportsRibbonPins, liveRibbonPins, item, renderer, onSave, onClose, onDelete }: {
  supportsRibbonPins: boolean; liveRibbonPins?: boolean; item: UserPreset; renderer: LiquidDomRenderer; onSave: (item: UserPreset) => Promise<void>;
  onClose: () => void; onDelete: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(() => ({ ...item, settings: cloneSettings(item.settings) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dirty = JSON.stringify(item) !== JSON.stringify(draft);
  const update = (patch: Partial<LiquidGlassSettingsV1>) => setDraft(value => ({ ...value, settings: { ...value.settings, ...patch } }));
  const save = async () => {
    if (!draft.name.trim()) { setError(t("请先给预设起一个名称。")); return; }
    setBusy(true); setError("");
    try { await onSave({ ...draft, name: draft.name.trim(), description: draft.description.trim() }); onClose(); }
    catch (reason) { setError(t(reason instanceof Error && reason.message.includes("其他窗口") ? reason.message : "保存失败，请重试。")); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError("");
    try { await onDelete(); onClose(); } catch { setError(t("删除失败，请重试。")); } finally { setBusy(false); }
  };
  return <div className="page-overlay"><section className="workspace-page" aria-label={t("预设详情")}>
    <header className="page-header"><div><small>{t("预设详情")}</small><h1>{item.name}</h1></div><button autoFocus className="secondary" disabled={busy} onClick={() => dirty ? setDiscard(true) : onClose()}>{t("返回")}</button></header>
    <div className="page-body">
      <section className="detail-preview"><Preview settings={draft.settings} renderer={renderer} source={null} onModeChange={() => {}} /><p>{t("统一示例背景，便于比较模糊、折射、色彩和高光。预览不会修改 PPT。")}</p></section>
      <fieldset disabled={busy} className="detail-fields">
        <section className="settings-card"><h2>{t("基本信息")}</h2>
          <label className="field-label">{t("预设名称")}<input maxLength={40} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
          <label className="field-label">{t("描述")}<textarea maxLength={240} rows={3} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
          {supportsRibbonPins && <><label className="check"><input type="checkbox" checked={Boolean(draft.pinned)} onChange={e => setDraft({ ...draft, pinned: e.target.checked })} />{t("在顶部菜单栏显示快捷按钮")}</label>
          <p>{t("快捷按钮直接将此预设应用到当前选中的 PPT 图形。")}</p>
          <p>{t(liveRibbonPins ? "固定、改名和排序会立即更新「开始」选项卡中的 LiquidSlide 按钮。" : "新增固定项立即出现在快捷入口；重启 PowerPoint 后显示独立按钮。")}</p></>}
        </section>
        <section className="settings-card"><h2>{t("形状与颜色")}</h2>
          <label className="select-row">{t("示例形状")}<select value={draft.settings.shapeMode} onChange={e => update({ shapeMode: e.target.value as LiquidGlassSettingsV1["shapeMode"] })}><option value="roundedRectangle">{t("圆角矩形")}</option><option value="circle">{t("正圆")}</option><option value="custom">{t("自由轮廓")}</option></select></label>
          <p>{t("应用时自动使用 PPT 图形的实际轮廓；自由轮廓在此显示矩形示例。")}</p>
          <label className="select-row">{t("输出倍率")}<select value={draft.settings.outputScale} onChange={e => update({ outputScale: Number(e.target.value) as 1 | 2 | 3 })}>{[1, 2, 3].map(scale => <option key={scale} value={scale}>{scale}×</option>)}</select></label>
          <div className="select-row"><span>{t("玻璃颜色")}</span><ColorPicker value={draft.settings.tint} onChange={color => update({ tint: { ...draft.settings.tint, ...color } })} /></div>
          <ParameterControl definition={{ key: "opacity", label: "染色强度", description: "0 表示无染色，1 表示完全覆盖为所选颜色", min: 0, max: 1, step: 0.01 }} value={draft.settings.tint.a} defaultValue={DEFAULT_SETTINGS.tint.a} onChange={a => update({ tint: { ...draft.settings.tint, a } })} />
        </section>
        {PARAMETER_GROUPS.map(group => <section className="settings-card" key={group.title}><h2>{t(group.title)}</h2>
          {group.parameters.map(definition => <ParameterControl key={definition.key} definition={definition} value={draft.settings[definition.key] as number} defaultValue={DEFAULT_SETTINGS[definition.key] as number} onChange={value => update({ [definition.key]: value })} />)}
          {group.title === "折射" && <label className="select-row">{t("表面轮廓")}<select value={draft.settings.surfaceProfile} onChange={e => update({ surfaceProfile: e.target.value as LiquidGlassSettingsV1["surfaceProfile"] })}><option value="convex">{t("凸面（默认）")}</option><option value="concave">{t("凹面")}</option><option value="lip">{t("边缘唇形")}</option></select></label>}
          {group.title === "高光与反射" && <label className="select-row">{t("高光宽度")}<select value={draft.settings.specularWidth} onChange={e => update({ specularWidth: e.target.value === "hairline" ? "hairline" : Number(e.target.value) })}><option value="hairline">{t("设备单像素")}</option>{[0.5, 1, 2, 4, 8].map(width => <option key={width} value={width}>{width} px</option>)}</select></label>}
          {group.title === "高级" && <><label className="check"><input type="checkbox" checked={draft.settings.normalDivergenceBlendEnabled} onChange={e => update({ normalDivergenceBlendEnabled: e.target.checked })} />{t("启用法线门控")}</label><label className="check"><input type="checkbox" checked={draft.settings.debugDisplacement} onChange={e => update({ debugDisplacement: e.target.checked })} />{t("显示位移调试图")}</label></>}
        </section>)}
      </fieldset>
    </div>
    <div className="page-footer">
      {confirmDelete ? <><p role="alert">{t("删除这个预设？")} {item.name}</p><div className="page-actions"><button autoFocus className="secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>{t("取消")}</button><button className="danger text-button" disabled={busy} onClick={() => void remove()}>{t("确认删除")}</button></div>{error && <p role="alert">{error}</p>}</> : discard ? <><p>{t("有未保存的修改。")}</p><button className="secondary" onClick={() => setDiscard(false)}>{t("继续编辑")}</button><button className="secondary" onClick={onClose}>{t("放弃修改")}</button></> : <><p role="status">{error || (dirty ? t("有未保存的修改。") : t("所有参数已保存。"))}</p><div className="page-actions"><button className="danger text-button" disabled={busy} onClick={() => setConfirmDelete(true)}>{t("删除预设")}</button><button className="primary" disabled={busy} onClick={() => void save()}>{busy ? t("处理中…") : t("保存修改")}</button></div></>}
    </div>
  </section></div>;
}
