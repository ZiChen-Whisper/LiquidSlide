import type { SelectedShapeInfo, LiquidGlassSettingsV1 } from "../domain/types";
import type { Preferences } from "../ui/Preferences";
import type { MacHostAdapter } from "./MacHostAdapter";
import { officeGlass } from "./officeGlass";
import { OfficePresetStore } from "./companionPresets";
import { recentPresets } from "./studioMaterial";
import { localService } from "./service";

export type PanelState = { documentURL?:string; selection: number; recent?: string[]; preferences: string | null; presets: number };
type Request = { detached?: boolean; id?: string; method?: string; args?: unknown[] };

function shape(value: unknown): SelectedShapeInfo {
  if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string" ||
      !("slideId" in value) || typeof value.slideId !== "string") throw new Error("图形信息无效。");
  return value as SelectedShapeInfo;
}

function preferences(value: unknown): Preferences {
  if (!value || typeof value !== "object" || !("language" in value) || !("theme" in value) ||
      (value.language !== "en" && value.language !== "zh") ||
      (value.theme !== "light" && value.theme !== "dark" && value.theme !== "auto")) throw new Error("偏好设置无效。");
  return { language: value.language, theme: value.theme };
}

function createDispatcher(host: MacHostAdapter) {
  const presets = new OfficePresetStore(localStorage, pins => host.syncShortcuts(pins));
  const batch = officeGlass();
  const initialURL = Office.context?.document?.url;
  const verifyDocument = () => {
    if (Office.context?.document?.url !== initialURL) throw Error("文稿已另存为，请在上方确认新窗口。");
  };
  const cache = { time: 0, geometry: "" };
  let lastKey: string | undefined, selection = 0;
  return async (method: string, args: unknown[]) => {
    if (["scanGlass","chooseGlass","applyShadow","removeOutline","applyFill"].includes(method)) verifyDocument();
    switch (method) {
      case "scanGlass": return batch.scan(args[0] === true);
      case "chooseGlass": return batch.choose(args[0],args[1]);
      case "finishGlass": return batch.finish(args[0]);
      case "inspectSelection": return host.inspectSelection();
      case "sampleContour": return host.sampleContour(shape(args[0]));
      case "captureSelection": return host.captureSelection();
      case "captureBackground": return host.captureBackground(shape(args[0]));
      case "applyShadow": return host.applyShadow(shape(args[0]));
      case "removeOutline": return host.removeOutline(shape(args[0]));
      case "applyFill": {
        if (typeof args[1] !== "string" || !args[2] || typeof args[2] !== "object" ||
            !("schemaVersion" in args[2]) || args[2].schemaVersion !== 1) throw new Error("玻璃填充无效。");
        return host.applyFill(shape(args[0]), args[1], args[2] as LiquidGlassSettingsV1, typeof args[3] === "string" ? args[3] : undefined,
          (selected, tags) => { verifyDocument(); batch.verify(selected, tags); });
      }
      case "getPreferences": return host.getPreferences();
      case "setPreferences": return host.setPreferences(preferences(args[0]));
      case "showAbout": return host.showAbout();
      case "presetSnapshot": return presets.snapshot();
      case "commitPresets": return presets.commit(args[0]);
      case "panelState": {
        const key = await host.selectionFingerprint(args[0] === true, cache);
        if (key !== lastKey) { lastKey = key; selection++; }
        return { selection, documentURL:Office.context.document.url || "", recent: recentPresets(), preferences: localStorage.getItem("liquidslide.preferences.v1"), presets: presets.snapshot().revision } satisfies PanelState;
      }
      default: throw new Error("此面板不支持该操作。");
    }
  };
}

// Each shared runtime is scoped to its document. Only the ribbon's explicit open
// action binds this document to the floating window and starts receiving work.
export function createCompanionOpener(host: MacHostAdapter) {
  let activeClient: string | undefined;
  let activeWindowKey: string | undefined;
  let activeURL: string | undefined;
  let opening: Promise<boolean> | undefined;
  let generation = 0;
  window.addEventListener("pagehide", () => { activeClient = undefined; });
  function pump(client: string) {
    const dispatch = createDispatcher(host);
    const receive = async () => {
      if (activeClient !== client) return;
      const pollGeneration = generation;
      let delay = 180;
      try {
        const job = await localService<Request>("panel/next", { client, wait:true });
        if (activeClient !== client) return;
        if (job.detached && !opening && generation === pollGeneration) { activeClient = undefined; return; }
        if (job.id && job.method && Array.isArray(job.args)) {
          let result: unknown, error: string | undefined;
          try { result = await dispatch(job.method, job.args); }
          catch (reason) { error = reason instanceof Error ? reason.message : String(reason); }
          await localService("panel/reply", { client, id: job.id, result: result ?? null, error });
          delay = 0;
        }
      } catch { delay = 1000; }
      if (activeClient === client) window.setTimeout(() => void receive(), delay);
    };
    void receive();
  }
  type Destination = "library" | "preferences" | "about";
  async function open(destination?: Destination, windowKey?: string) {
    generation++;
    const url = Office.context?.document?.url;
    const client = activeClient && activeURL === url && (!windowKey || windowKey === activeWindowKey) ? activeClient : crypto.randomUUID();
    await localService("panel/open", {client, ...(destination ? {destination} : {}), ...(windowKey ? {windowKey} : {})});
    if (client !== activeClient) { activeClient = client; activeWindowKey = windowKey; activeURL = url; pump(client); }
    return true;
  }
  return (destination?: Destination, windowKey?: string) => {
    const previous = opening;
    const next = previous ? previous.catch(() => false).then(() => open(destination, windowKey)) : open(destination, windowKey);
    opening = next;
    return next.finally(() => { if (opening === next) opening = undefined; });
  };
}
