import { localService, type MacState } from "./service";
import type { LiquidDomRenderer } from "../rendering/LiquidDomRenderer";

type Swatch = { signature: string; thumbnail: string };

// An old favorite can be upgraded from either the document runtime or the workbench.
// The service matches id and material again before accepting the rendered image.
export async function fillRibbonIcons(pins: MacState["pins"], cache?: Map<string, Swatch>) {
  const missing = pins.filter(pin => !pin.ribbonIcon);
  if (!missing.length) return;
  const { renderPresetSwatch, ribbonIconFromSwatch } = await import("./nativePreview");
  let renderer: LiquidDomRenderer | undefined;
  try {
    const icons = [];
    for (const {id, settings} of missing) {
      const cached = cache?.get(id);
      let source = cached?.signature === JSON.stringify(settings) ? cached.thumbnail : null;
      if (!source) {
        renderer ??= new (await import("../rendering/LiquidDomRenderer")).WebGpuLiquidDomRenderer();
        source = await renderPresetSwatch(settings, renderer, 112, () => true);
      }
      if (source) icons.push({id, settings, ribbonIcon: await ribbonIconFromSwatch(source)});
    }
    for (let i = 0; i < icons.length; i += 64) {
      await localService("settings", {icons: icons.slice(i, i + 64)});
    }
  } finally { renderer?.destroy(); }
}
