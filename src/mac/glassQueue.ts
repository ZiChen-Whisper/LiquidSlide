import { LIQUIDSLIDE_TAG_PREFIX } from "../domain/settings";

import { completeStudioSettings } from "./nativeStudioSettings";

export type GlassTarget = { slide: string; id: string; name: string };
export type GlassPlan = { token: string; items: GlassTarget[] };
export type GlassProgress = { total: number; completed: number; failed?: string; cancelled?: boolean; restored?: boolean };
export type GlassClient = {
  scanGlass(all: boolean, cancelled?: () => boolean): Promise<GlassPlan>;
  chooseGlass(token: string, index: number): Promise<void>;
  finishGlass(token: string): Promise<boolean>;
};

// joinSettingsTags intentionally falls back to defaults on corrupt data. Bulk
// writes have to be stricter: unknown and partial records must not be targeted.
export function taggedGlass(tags: {key:string;value:string}[]) {
  const parts = tags.filter(t => t.key.startsWith(LIQUIDSLIDE_TAG_PREFIX)).sort((a,b) => a.key.localeCompare(b.key));
  if (!parts.length || !parts.every((t,i) => t.key === LIQUIDSLIDE_TAG_PREFIX + String(i).padStart(2,"0"))) return false;
  try {
    const raw = JSON.parse(parts.map(p => p.value).join(""));
    completeStudioSettings(raw);
    return true;
  } catch { return false; }
}

export async function refreshGlass(plan: GlassPlan, host: GlassClient, current: () => boolean,
  apply: (target:GlassTarget) => Promise<void>, update: (progress:GlassProgress) => void) {
  const progress: GlassProgress = {total:plan.items.length,completed:0};
  update({...progress});
  try {
    for (const [i,item] of plan.items.entries()) {
      if (!current()) { progress.cancelled = true; break; }
      try {
        await host.chooseGlass(plan.token,i);
        if (!current()) { progress.cancelled = true; break; }
        await apply(item);
        progress.completed++;
        update({...progress});
      } catch {
        if (current()) progress.failed = item.name || item.id;
        else progress.cancelled = true;
        break;
      }
    }
  } finally {
    progress.restored = await host.finishGlass(plan.token).catch(() => false);
  }
  return progress;
}
