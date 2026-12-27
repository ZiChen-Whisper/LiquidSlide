import type { LiquidGlassSettingsV1, SelectedShapeInfo } from "../domain/types";
import type { CapturedSelection } from "../host/ComHostAdapter";
import type { PaneHost } from "../host/paneHost";
import type { Preferences } from "../ui/Preferences";
import { diffPresets, readPresetRows, replacePresetMirror, type PresetSnapshot } from "./companionPresets";
import type { PanelState } from "./companionRuntime";
import { studioChannel } from "./nativeStudioChannel";
import { localService } from "./service";
import { LegacyGlass } from "./legacyGlass";

export class CompanionHost implements PaneHost {
  available = true;
  liveRibbonPins = true;
  trackGeometry = false;
  onSelectionChanged?: () => void;
  onPreferencesChanged?: () => void;
  onHidden?: () => void;
  onShown?: () => void;
  private snapshot!: PresetSnapshot;
  private stopWatching?: () => void;
  private polling = false;
  private saving = false;
  private writeGeneration = 0;
  private state?: PanelState;
  private disconnected = false;
  private batch = false;
  private legacy?: LegacyGlass;
  async scanGlass(all:boolean, cancelled = () => false):Promise<import("./glassQueue").GlassPlan> {
    this.legacy = undefined;
    try { return await this.call("scanGlass",all); }
    catch (error) {
      if (!(error instanceof Error) || error.message !== "此面板不支持该操作。") throw error;
      const legacy = new LegacyGlass(args => localService("panel/legacy-glass",{client:this.client,...args}),
        () => this.inspectSelection());
      this.batch = true;
      studioChannel()?.postMessage({type:"batch",phase:"reading",compatibility:true});
      try {
        const plan = await legacy.scan(all, cancelled);
        this.legacy = legacy;
        return plan;
      } finally { this.batch = false; }
    }
  }
  chooseGlass(token:string,index:number):Promise<void> {
    this.batch = true;
    return this.legacy ? this.legacy.choose(token,index) : this.call("chooseGlass",token,index);
  }
  async finishGlass(token:string):Promise<boolean> {
    try { return this.legacy ? await this.legacy.finish(token) : await this.call<boolean>("finishGlass",token); }
    finally { this.batch = false; this.legacy = undefined; }
  }

  constructor(private readonly client: string) {}
  private async call<T>(method: string, ...args: unknown[]): Promise<T> {
    const response = await localService<{ value: T }>("panel/call", { client: this.client, method, args });
    return response.value;
  }
  get recentPresets() { return this.state?.recent ?? []; }
  sampleContour(shape: SelectedShapeInfo): Promise<string | null> { return this.call("sampleContour", shape); }
  async connect() {
    const [presets, preferences, state] = await Promise.all([
      this.call<PresetSnapshot>("presetSnapshot"),
      this.getPreferences(),
      this.call<PanelState>("panelState", false).catch(() => undefined)
    ]);
    this.mirror(presets);
    localStorage.setItem("liquidslide.preferences.v1", JSON.stringify(preferences));
    this.state = state;
    if (!window.liquidStudioDrivesSelection) {
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this.onHidden?.(); else this.onShown?.();
      });
    }
    window.addEventListener("pagehide", () => void this.watchSelection(false));
  }
  private mirror(snapshot: PresetSnapshot) {
    replacePresetMirror(localStorage, snapshot);
    this.snapshot = snapshot;
  }
  inspectSelection(): ReturnType<PaneHost["inspectSelection"]> { return this.call("inspectSelection"); }
  readonly validatesFillGeometry = true;
  async captureSelection(): Promise<CapturedSelection> {
    try { return await this.call<CapturedSelection>("captureSelection"); }
    catch (error) {
      // An already-open deck can keep the previous Office runtime until its next reload.
      if (!(error instanceof Error) || error.message !== "此面板不支持该操作。") throw error;
      const selected = await this.inspectSelection();
      const captured = await this.captureBackground(selected.shape);
      return {...selected, ...(typeof captured === "string" ? {slideImageBase64: captured} : captured)};
    }
  }
  captureBackground(shape: SelectedShapeInfo): ReturnType<PaneHost["captureBackground"]> { return this.call("captureBackground", shape); }
  async applyFill(shape: SelectedShapeInfo, png: string, settings: LiquidGlassSettingsV1, presetId?: string) {
    if (this.batch && this.legacy) await this.legacy.verify();
    return this.call<boolean>("applyFill", shape, png, settings, presetId ?? null);
  }
  applyShadow(shape: SelectedShapeInfo) { return this.call<void>("applyShadow", shape); }
  removeOutline(shape: SelectedShapeInfo) { return this.call<void>("removeOutline", shape); }
  showAbout() { return this.call<void>("showAbout"); }
  getPreferences() { return this.call<Preferences>("getPreferences"); }
  async setPreferences(value: Preferences) {
    await this.call("setPreferences", value);
    localStorage.setItem("liquidslide.preferences.v1", JSON.stringify(value));
    this.onPreferencesChanged?.();
  }
  async commitTransfer(rows:import("./companionPresets").PresetChange[]) {
    if (this.saving) throw Error("正在处理上一次操作，请稍后重试。");
    this.saving = true;
    this.writeGeneration++;
    try { this.mirror(await this.call<PresetSnapshot>("commitPresets",rows)); }
    catch (error) { this.snapshot.revision = -1; throw error; }
    finally { this.saving = false; }
  }
  async syncShortcuts() {
    const changes = diffPresets(this.snapshot.rows, readPresetRows(localStorage));
    if (!changes.length) return;
    this.saving = true;
    this.writeGeneration++;
    try { this.mirror(await this.call<PresetSnapshot>("commitPresets", changes)); }
    catch (error) { this.snapshot.revision = -1; throw error; }
    finally { this.saving = false; }
  }
  async ready() {}
  async commandFinished() {}
  async watchSelection(enabled: boolean) {
    this.stopWatching?.();
    this.stopWatching = undefined;
    if (!enabled) return;
    let watching = true;
    const native = window.liquidStudioDrivesSelection;
    const poll = async () => {
      if (!watching || this.batch || this.polling || (!native && document.hidden)) return;
      this.polling = true;
      const generation = this.writeGeneration;
      try {
        const next = await this.call<PanelState>("panelState", this.trackGeometry);
        if (!watching || this.batch) return;
        const previous = this.state;
        this.state = next;
        if (previous && next.documentURL && previous.documentURL !== undefined && previous.documentURL !== next.documentURL) {
          const path = next.documentURL.split(/[?#]/)[0];
          let file = path.split("/").pop() ?? "";
          try { file = decodeURIComponent(file); } catch { /* literal percent sign in file name */ }
          studioChannel()?.postMessage({type:"documentChanged",file});
        }
        if (JSON.stringify(next.recent) !== JSON.stringify(previous?.recent)) window.dispatchEvent(new Event("liquidRecent"));
        if (this.disconnected || (previous && previous.selection !== next.selection)) this.onSelectionChanged?.();
        this.disconnected = false;
        if (previous && next.preferences !== previous.preferences) this.onPreferencesChanged?.();
        if (generation === this.writeGeneration && !this.saving && next.presets !== this.snapshot.revision) {
          const snapshot = await this.call<PresetSnapshot>("presetSnapshot");
          if (watching && generation === this.writeGeneration && !this.saving) this.mirror(snapshot);
        }
      } catch {
        if (!this.disconnected && watching) {
          this.disconnected = true;
          this.onSelectionChanged?.();
        }
      } finally { this.polling = false; }
    };
    if (native) {
      window.liquidStudioPoll = poll;
      this.stopWatching = () => { watching = false; delete window.liquidStudioPoll; };
    } else {
      const timer = window.setInterval(() => void poll(), 800);
      this.stopWatching = () => { watching = false; window.clearInterval(timer); };
    }
    void poll();
  }
}
