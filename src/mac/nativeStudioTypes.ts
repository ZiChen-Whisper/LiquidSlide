import type { Dispatch, SetStateAction } from "react";
import type { LiquidGlassSettingsV1, SelectedShapeInfo } from "../domain/types";
import type { PaneHost } from "../host/paneHost";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";
import type { PreviewSource } from "../ui/Preview";

export interface NativeStudioProps {
  settings: LiquidGlassSettingsV1;
  activePresetId: string | null;
  needsRefresh: boolean;
  baseline: LiquidGlassSettingsV1 | null;
  selectedShape: SelectedShapeInfo | null;
  status: string;
  busy: boolean;
  pending: boolean;
  available: boolean;
  real: boolean;
  source: PreviewSource | null;
  unsupportedReal: boolean;
  active: boolean;
  adapter: PaneHost;
  renderer: LiquidDomRenderer;
  preferencesOpen: boolean;
  closePreferences: () => void;
  setSettings: Dispatch<SetStateAction<LiquidGlassSettingsV1>>;
  setPresetSettings: (settings: LiquidGlassSettingsV1, id: string | null, edited?: boolean) => void;
  setStatus: (value: string) => void;
  setMode: (real: boolean) => void;
  apply: (preset?: {id?: string; settings: LiquidGlassSettingsV1}) => Promise<void>;
  editShape: (outline: boolean) => Promise<void>;
  refresh: () => Promise<void>;
}
