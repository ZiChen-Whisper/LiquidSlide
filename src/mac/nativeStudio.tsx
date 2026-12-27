import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "../App";
import { DEFAULT_SETTINGS, cloneSettings } from "../domain/settings";
import { applyPreset, MATERIAL_PRESETS } from "../domain/presets";
import { movePreset, PRESET_ORDER_KEY, PRESET_PREFIX, readPresets, type UserPreset } from "../domain/userPresets";
import type { LiquidGlassSettingsV1 } from "../domain/types";
import { PARAMETER_GROUPS } from "../ui/parameterDefinitions";
import { PreferencesProvider, useI18n } from "../ui/Preferences";
import { renderPreviewFrame, type PreviewSource } from "../ui/Preview";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";
import { RenderCoordinator } from "../host/RenderCoordinator";
import { refreshGlass, type GlassClient, type GlassPlan } from "./glassQueue";
import { importChanges, prepareImport } from "./presetTransfer";
import { readPresetRows, type PresetChange } from "./companionPresets";
import { PreviewFrameQueue } from "./previewFrameQueue";
import { composePreview, renderPresetSwatch, sampleContour } from "./nativePreview";
import { localizedReleaseNotes } from "./releaseNotes";
import { localService, type MacState } from "./service";
import { studioChannel } from "./nativeStudioChannel";
import type { NativeStudioProps } from "./nativeStudioTypes";
import { changeStudioSetting, studioSettings } from "./nativeStudioSettings";

type Args = Record<string, unknown>;
type MutationResult = { seq: number; command: string; ok: boolean; message: string };
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
function post(message: object) { studioChannel()?.postMessage(message); }

function useNativeImage(type: "preview" | "draftPreview" | "baselinePreview", renderer: LiquidDomRenderer,
  settings: LiquidGlassSettingsV1 | null, source: PreviewSource | null, active: boolean,
  target?: string, contour?: ReturnType<typeof sampleContour>) {
  const [error, setError] = useState("");
  const queue = useMemo(() => new PreviewFrameQueue(), []);
  const enabled = active && settings !== null;
  const shapeMode = settings?.shapeMode;
  useLayoutEffect(() => {
    setError("");
    post({ type, image: null });
    return () => queue.invalidate();
  }, [queue, type, renderer, source, enabled, shapeMode, target, contour]);

  useLayoutEffect(() => {
    if (!enabled || !settings) return;
    const started = performance.now();
    queue.submit(async current => {
      try {
        let image: string | null;
        if (type === "draftPreview") {
          const frame = await renderPreviewFrame(settings, renderer, null, undefined, current);
          if (!frame || !current()) return;
          const {left, top, width, height} = frame.shape;
          const w = width / 0.82, h = w * 64 / 88;
          image = await composePreview(frame, 256, { left: left + (width-w)/2, top: top + (height-h)/2, width: w, height: h });
        } else {
          const frame = await renderPreviewFrame(settings, renderer, source, undefined, current, shapeMode === "custom" ? contour : undefined);
          if (!frame || !current()) return;
          image = await composePreview(frame,0);
        }
        if (image && current()) {
          setError(""); post({ type, image });
          if (type === "preview") post({type:"measurement", stage:"preview",milliseconds: performance.now()-started});
        }
      } catch (reason) {
        if (current()) { setError(errorText(reason)); post({ type, image: null }); }
      }
    });
  }, [queue, type, renderer, settings, source, enabled, target, shapeMode, contour]);
  return error;
}

function validName(value: unknown) {
  const name = typeof value === "string" ? value.trim().slice(0, 40) : "";
  if (!name) throw new Error("请先给预设起一个名称。");
  return name;
}

function checkedItem(id: unknown, original: unknown) {
  const item = readPresets().find(row => row.id === id);
  if (item && original && typeof original === "object" && "token" in original &&
    original.token === localStorage.getItem(PRESET_PREFIX + item.id)) return item;
  throw new Error("预设已在其他窗口更改，请返回列表后重新打开。");
}

function NativeStudio(p: NativeStudioProps) {
  const { t, preferences, update } = useI18n();
  const [items, setItems] = useState(readPresets);
  const [draft, setDraft] = useState<LiquidGlassSettingsV1 | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [recent, setRecent] = useState(p.adapter.recentPresets ?? []);
  useEffect(() => {
    const refresh = () => setRecent(p.adapter.recentPresets ?? []);
    window.addEventListener("liquidRecent", refresh);
    return () => window.removeEventListener("liquidRecent", refresh);
  }, [p.adapter]);
  const [preferencesRequest, setPreferencesRequest] = useState(0);
  const [mutationBusy, setMutationBusy] = useState(false);
  const [lastMutation, setLastMutation] = useState<MutationResult | null>(null);
  const mutation = useRef(false);
  const transfer = useRef<{plan:ReturnType<typeof prepareImport>;original:string} | undefined>(undefined);
  const undoImport = useRef<PresetChange[]>([]);
  const batch = useRef<{plan?:GlassPlan;cancel:boolean}>({cancel:false});
  const thumbnailCache = useRef(new Map<string, { signature: string; thumbnail: string }>());
  const [thumbnailRevision, bumpThumbnails] = useState(0);
  const contourKey = JSON.stringify(p.selectedShape?.shapeMode === "custom" ? p.selectedShape : null);
  const selectedContour = useMemo(() => JSON.parse(contourKey) as NativeStudioProps["selectedShape"], [contourKey]);
  const [mask, setMask] = useState<{key:string; image:string} | null>(null);
  useEffect(() => {
    let live = true;
    if (selectedContour && p.adapter.sampleContour && p.active && !p.real) {
      void p.adapter.sampleContour(selectedContour).then(image => {
        if (live && image) setMask({key:contourKey, image});
      }).catch(() => {});
    }
    return () => { live = false; };
  }, [contourKey, selectedContour, p.active, p.adapter, p.real]);
  const contour = useMemo(() => sampleContour(selectedContour, mask?.key === contourKey ? mask.image : null), [contourKey, selectedContour, mask]);
  const previewError = useNativeImage("preview", p.renderer, p.settings, p.source,
    p.active && (!p.real || (!p.unsupportedReal && Boolean(p.source))),
    JSON.stringify([p.selectedShape?.slideId, p.selectedShape?.id, refreshVersion]), contour);
  const initialPreview = useMemo(() => ({...cloneSettings(), shapeMode:p.selectedShape?.shapeMode ?? p.settings.shapeMode}),
    [p.selectedShape?.shapeMode, p.settings.shapeMode]);
  useNativeImage("baselinePreview", p.renderer, p.baseline ?? initialPreview, p.source,
    p.active && p.pending && (!p.real || Boolean(p.source)), JSON.stringify([p.selectedShape?.slideId,p.selectedShape?.id]), contour);
  const draftPreviewError = useNativeImage("draftPreview", p.renderer, draft, null, p.active);

  useEffect(() => {
    const reload = () => setItems(readPresets());
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, []);
  const { preferencesOpen, closePreferences } = p;
  useEffect(() => {
    if (preferencesOpen) { setPreferencesRequest(n => n + 1); closePreferences(); }
  }, [preferencesOpen, closePreferences]);

  // Schedule at most one library render at a time. The live editor has priority
  // and only needs to wait for the one thumbnail currently on the GPU.
  useEffect(() => {
    if (!p.active) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const liveIds = new Set(items.map(item => item.id));
      for (const id of thumbnailCache.current.keys()) if (!liveIds.has(id)) thumbnailCache.current.delete(id);
      for (const item of items) {
        if (!libraryOpen && !item.pinned) continue;
        const signature = JSON.stringify(item.settings);
        if (thumbnailCache.current.get(item.id)?.signature === signature) continue;
        try {
          const thumbnail = await renderPresetSwatch(item.settings, p.renderer, 112, () => !cancelled);
          if (!thumbnail || cancelled) return;
          thumbnailCache.current.set(item.id, { signature, thumbnail });
          bumpThumbnails(n => n + 1);
        } catch { if (cancelled) return; }
      }
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [libraryOpen, items, p.renderer, p.active]);

  useEffect(() => {
    const pinned = items.filter(item => item.pinned);
    if (!p.active || !pinned.length || pinned.some(item =>
      thumbnailCache.current.get(item.id)?.signature !== JSON.stringify(item.settings))) return;
    const timer = window.setTimeout(() => {
      void localService<MacState>("state").then(async ({pins}) => {
        if (pins.some(pin => !pin.ribbonIcon)) await (await import("./ribbonIcons")).fillRibbonIcons(pins, thumbnailCache.current);
      })
        .catch(error => console.warn("LiquidSlide ribbon artwork:", error));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [items, p.active, thumbnailRevision]);

  const groups = useMemo(() => PARAMETER_GROUPS.map(group => ({
    id: group.title, title: t(group.title), parameters: group.parameters.map(param => ({
      ...param, label: t(param.label), description: t(param.description)
    }))
  })), [t]);
  const materials = useMemo(() => MATERIAL_PRESETS.map(({ id, name, description }) =>
    ({ id, name: t(name), description: t(description) })), [t]);
  const presets = useMemo(() => items.map(item => ({
    ...item, token: localStorage.getItem(PRESET_PREFIX + item.id),
    ...((libraryOpen || item.pinned) && thumbnailRevision && thumbnailCache.current.get(item.id)?.signature === JSON.stringify(item.settings)
      ? { thumbnail: thumbnailCache.current.get(item.id)?.thumbnail } : {})
  })), [items, thumbnailRevision, libraryOpen]);
  useEffect(() => {
    const shape = p.selectedShape;
    post({ type: "state", state: {
      settings: p.settings, needsRefresh:p.needsRefresh && Boolean(shape), baseline:p.baseline, activePresetId: p.activePresetId, selectedShape: shape ? {
        id: shape.id, presentationId:shape.presentationId, name: shape.name, slideId: shape.slideId, width: shape.width, height: shape.height, shapeMode: shape.shapeMode
      } : null,
      recent, usingReferenceContour: !p.real && (!selectedContour || mask?.key !== contourKey), pending: p.pending, status: p.pending && /^(已读取图形|已更新|真实预览)/.test(p.status) ?
        (preferences.language === "en" ? "Click Apply effect to update the shape." : "点击「应用效果」写入所选图形。") : t(p.status.trim()), busy: p.busy || mutationBusy, available: p.available, real: p.real,
      canPreviewSlide: p.available && Boolean(shape) && !p.unsupportedReal,
      supportsShadow: p.adapter.supportsShadow !== false, groups, defaults: DEFAULT_SETTINGS, materials, presets,
      releaseNotes: localizedReleaseNotes(preferences.language),
      preferences, preferencesRequest, previewError: t(previewError), draftPreviewError: t(draftPreviewError), lastMutation
    } });
  }, [p.settings, p.needsRefresh, p.baseline, contourKey, selectedContour, mask, recent, p.pending, p.activePresetId, p.selectedShape, p.status, p.busy, p.available, p.real, p.adapter, p.unsupportedReal,
    mutationBusy, groups, materials, presets, preferences, preferencesRequest, previewError, draftPreviewError, lastMutation, t]);

  async function commit(key: string, value: string | null) {
    const previous = localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    try {
      await p.adapter.syncShortcuts(readPresets().filter(item => item.pinned));
      setItems(readPresets());
    } catch (error) {
      if (localStorage.getItem(key) === value) {
        if (previous === null) localStorage.removeItem(key); else localStorage.setItem(key, previous);
      }
      setItems(readPresets());
      throw error;
    }
  }

  async function mutate(name: string, args: Args): Promise<string> {
    switch (name) {
      case "preferences": {
        if ((args.language !== "zh" && args.language !== "en") || (args.theme !== "auto" && args.theme !== "dark" && args.theme !== "light"))
          throw new Error("偏好设置无效。");
        await update({ language: args.language, theme: args.theme });
        return "更改会自动保存，下次打开仍然生效。";
      }
      case "savePreset": {
        const item: UserPreset = { id: crypto.randomUUID(), name: validName(args.name), description: String(args.description ?? "").trim().slice(0,240), pinned: false,
          settings: args.settings === undefined ? cloneSettings(p.settings) : studioSettings(args.settings) };
        await commit(PRESET_PREFIX + item.id, JSON.stringify(item));
        return "预设已保存。";
      }
      case "favoritePreset": {
        const item = checkedItem(args.id, args.original);
        if (typeof args.value !== "boolean") throw new Error("预设参数无效。");
        await commit(PRESET_PREFIX + item.id, JSON.stringify({ ...item, pinned: args.value }));
        return args.value ? (preferences.language === "en" ? "Added to favorites." : "已收藏。") :
          (preferences.language === "en" ? "Removed from favorites." : "已取消收藏。");
      }
      case "renamePreset": {
        const item = checkedItem(args.id, args.original);
        await commit(PRESET_PREFIX + item.id, JSON.stringify({ ...item, name: validName(args.name) }));
        return preferences.language === "en" ? "Preset renamed." : "预设已重命名。";
      }
      case "updatePreset": {
        const raw = args.item as Partial<UserPreset>;
        const saved = checkedItem(raw?.id, args.original);
        const item: UserPreset = { id: saved.id, name: validName(raw.name), description: String(raw.description ?? "").trim().slice(0, 240),
          pinned: raw.pinned === true, settings: studioSettings(raw.settings) };
        await commit(PRESET_PREFIX + item.id, JSON.stringify(item));
        if (p.activePresetId === item.id) p.setPresetSettings({ ...cloneSettings(item.settings), shapeMode: p.settings.shapeMode }, item.id);
        return "预设已保存。";
      }
      case "deletePreset": {
        const item = args.original ? checkedItem(args.id, args.original) : readPresets().find(row => row.id === args.id);
        if (!item) throw new Error("预设已在其他窗口更改，请返回列表后重新打开。");
        await commit(PRESET_PREFIX + item.id, null);
        if (p.activePresetId === item.id) p.setPresetSettings(p.settings, null);
        return "预设已删除。";
      }
      case "movePreset": {
        const next = movePreset(readPresets(), String(args.id), String(args.target));
        await commit(PRESET_ORDER_KEY, JSON.stringify(next.map(item => item.id)));
        return "预设顺序已保存。";
      }
      default: throw new Error("此面板不支持该操作。");
    }
  }

  async function measuredApply(...args:Parameters<NativeStudioProps["apply"]>) {
    const start = performance.now();
    await p.apply(...args);
    post({type:"measurement",stage:"apply",milliseconds:performance.now()-start});
  }
  async function handle(name: string, args: Args) {
    if (name === "cancelGlass") { batch.current.cancel = true; return; }
    if (name === "draftPreview") { setDraft({ ...studioSettings(args.settings), shapeMode: "roundedRectangle" }); return; }
    if (name === "endDraftPreview") { setDraft(null); return; }
    if (name === "libraryOpen") { setLibraryOpen(args.value === true); return; }
    if (p.busy || mutation.current) {
      if (["previewImport","importPresets","undoImport","scanGlass","refreshGlass"].includes(name))
        post({type:name.endsWith("Glass") ? "batch" : "transfer",phase:"error",message:t("正在处理上一次操作，请稍后重试。")});
      // Independent native panels can submit before the busy snapshot reaches them.
      // Complete a rejected form submission so its draft remains editable.
      if (["savePreset", "renamePreset", "favoritePreset", "updatePreset", "deletePreset", "movePreset", "preferences"].includes(name)) {
        setLastMutation(old => ({ seq: (old?.seq ?? 0) + 1, command: name, ok: false,
          message: t("正在处理上一次操作，请稍后重试。") }));
      }
      return;
    }
    if (["previewImport","importPresets","undoImport"].includes(name)) {
      const client = p.adapter as typeof p.adapter & {commitTransfer(rows:PresetChange[]):Promise<void>};
      mutation.current = true; setMutationBusy(true);
      try {
        if (name === "previewImport") {
          const plan = prepareImport(args.file,readPresets());
          transfer.current = {plan,original:JSON.stringify(readPresetRows(localStorage))};
          const labels: Record<string, string> = {
            ...Object.fromEntries(groups.flatMap(group => group.parameters.map(param => [param.key,param.label]))),
            tint:t("玻璃颜色"), outputScale:t("输出倍率"), shapeMode:t("形状"), surfaceProfile:t("表面轮廓"),
            specularWidth:t("高光宽度"), normalDivergenceBlendEnabled:t("法线门控"), debugDisplacement:t("位移调试")
          };
          const format = (value:unknown) => typeof value === "number" ? String(+value.toFixed(4)) :
            typeof value === "object" ? Object.values(value ?? {}).join(", ") : String(value);
          const rows = plan.map(({item,previous,conflict,copy,changed}) => ({
            name:item.name, conflict, copy, replaceable:Boolean(previous),
            differences:changed.map(key => {
              const field = key as keyof LiquidGlassSettingsV1;
              return (labels[key] ?? key) + "  " + format(previous?.settings[field]) + " → " + format(item.settings[field]);
            })
          }));
          post({type:"transfer",phase:"ready",rows});
        } else {
          const preview = transfer.current;
          if (name === "importPresets" && (!preview || preview.original !== JSON.stringify(readPresetRows(localStorage))))
            throw Error("预设已在其他窗口更改，请重新打开预设。");
          const changes = name === "undoImport" ? undoImport.current : importChanges(preview!.plan,args.mode,localStorage);
          if (changes.length) await client.commitTransfer(changes);
          undoImport.current = name === "undoImport" ? [] : changes.map(([key,before,after]) => [key,after,before]);
          transfer.current = undefined;
          setItems(readPresets());
          post({type:"transfer",phase:name === "undoImport" ? "undone" : "finished",count:changes.length});
        }
      } catch (error) { post({type:"transfer",phase:"error",message:t(errorText(error))}); }
      finally { mutation.current = false; setMutationBusy(false); }
      return;
    }
    if (name === "scanGlass" || name === "refreshGlass") {
      const client = p.adapter as typeof p.adapter & GlassClient;
      const isScan = name === "scanGlass";
      mutation.current = true; setMutationBusy(true);
      batch.current.cancel = false;
      try {
        if (isScan) {
          batch.current.plan = undefined;
          const plan = await client.scanGlass(args.all === true, () => batch.current.cancel);
          if (batch.current.cancel) throw Error("已停止扫描。");
          batch.current.plan = plan;
          post({type:"batch",phase:"ready",total:plan.items.length});
        } else {
          const plan = batch.current.plan;
          if (!plan) throw Error("请先扫描文稿。");
          batch.current.plan = undefined;
          const current = () => !batch.current.cancel;
          const coordinator = new RenderCoordinator(p.adapter,p.renderer);
          const result = await refreshGlass(plan,client,current,async target => {
            const source = await p.adapter.captureSelection!();
            if (!source.savedSettings || source.shape.id !== target.id || source.shape.slideId !== target.slide)
              throw Error("选区已变化。");
            const applied = await coordinator.run(source.savedSettings,true,current,source.shape,true,source,source.savedPresetId);
            if (!applied?.applied) throw Error("写入中止。");
          }, progress => post({type:"batch",phase:"running",...progress}));
          await p.refresh();
          post({type:"batch",phase:"finished",...result});
        }
      } catch (error) { post({type:"batch",phase:"error",message:t(errorText(error))}); }
      finally { mutation.current = false; setMutationBusy(false); }
      return;
    }
    switch (name) {
      case "set":
        p.setSettings(current => changeStudioSetting(current, args.key, args.value));
        return;
      case "reset":
        p.setSettings({ ...cloneSettings(), shapeMode: p.settings.shapeMode });
        return;
      case "restoreDraft": {
        const target = args.target as NativeStudioProps["selectedShape"];
        if (target || p.selectedShape) {
          if (!target || !p.selectedShape || target.presentationId !== p.selectedShape.presentationId ||
              target.slideId !== p.selectedShape.slideId || target.id !== p.selectedShape.id) return;
        }
        p.setPresetSettings(studioSettings(args.settings), typeof args.activePresetId === "string" ? args.activePresetId : null,
          args.pending === true);
        return;
      }
      case "preset": {
        if (!p.available || !p.selectedShape) throw new Error("请先选择一个可填充的图形。");
        const id = String(args.id);
        const settings = MATERIAL_PRESETS.some(row => row.id === id) ? applyPreset(id, p.settings)
          : readPresets().find(row => row.id === id)?.settings;
        if (!settings) throw new Error("未找到快捷预设，请重新打开面板。");
        await measuredApply({id, settings});
        return;
      }
      case "applyDraft": {
        if (!p.available || !p.selectedShape) throw new Error("请选择一个可填充的图形和有效预设。");
        let ok = true;
        let message = preferences.language === "en" ? "Applied to shape. Preset changes are still unsaved." : "已应用到图形，预设修改待保存。";
        try { await measuredApply({ settings: studioSettings(args.settings) }); }
        catch (error) { ok = false; message = t(errorText(error)); }
        // Only the detail editor owns the unsaved draft. Keep the shape result
        // from apply() on the workbench after the editor closes or discards it.
        setLastMutation(old => ({seq:(old?.seq ?? 0) + 1, command:name, ok, message}));
        return;
      }
      case "applySaved": {
        const item = readPresets().find(item => item.id === args.id);
        if (!item || !p.available || !p.selectedShape) throw new Error("请选择一个可填充的图形和有效预设。");
        await measuredApply(item);
        return;
      }
      case "real": p.setMode(args.value === true); return;
      case "apply": if (p.available && p.selectedShape) await measuredApply(); return;
      case "outline":
      case "shadow": if (p.available && p.selectedShape) await p.editShape(name === "outline"); return;
      case "refresh": await p.refresh(); setRefreshVersion(n => n + 1); return;
      case "about": await p.adapter.showAbout(); return;
    }
    mutation.current = true; setMutationBusy(true);
    let ok = true;
    let message: string;
    try { message = await mutate(name, args); }
    catch (reason) { message = errorText(reason); ok = false; }
    finally { mutation.current = false; setMutationBusy(false); }
    p.setStatus(message);
    setLastMutation(old => ({ seq: (old?.seq ?? 0) + 1, command: name, ok, message: t(message) }));
  }
  useLayoutEffect(() => {
    window.liquidStudioCommand = (name, args = {}) => handle(name, args).catch(reason => p.setStatus(errorText(reason)));
    return () => { delete window.liquidStudioCommand; };
  });
  return null;
}

export function startNativeStudio(root: HTMLElement) {
  createRoot(root, { onUncaughtError: reason => post({ type: "error", message: errorText(reason) }) })
    .render(<PreferencesProvider><App NativeStudio={NativeStudio} /></PreferencesProvider>);
}
