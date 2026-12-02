import { applyPreset } from "../domain/presets";
import { cloneSettings } from "../domain/settings";
import { RenderCoordinator } from "../host/RenderCoordinator";
import { WebGpuLiquidDomRenderer } from "../rendering/LiquidDomRenderer";
import { MacHostAdapter } from "./MacHostAdapter";
import { localService, type MacState } from "./service";
import { openMacDialog, pinned } from "./dialog";

export function registerCommands(host: MacHostAdapter) {
  let busy = false;
  function command(id: string, action: () => Promise<unknown>) {
    Office.actions.associate("liquid_" + id, async (event: Office.AddinCommands.Event) => {
      if (busy) { event.completed(); return; }
      busy = true;
      try { await action(); }
      catch (reason) { await openMacDialog("error", reason instanceof Error ? reason.message : String(reason)).catch(() => {}); }
      finally { busy = false; event.completed(); }
    });
  }
  async function apply(id: string, custom: boolean, clicked?: {slide:string;shape:string}) {
    const { shape, savedSettings } = await host.inspectSelection();
    if (clicked && (clicked.slide !== shape.slideId || clicked.shape !== shape.id)) throw new Error("选区已切换，请重新应用。");
    if (custom && !id) { const choice = await openMacDialog("pins"); if (!choice) return; id = choice; }
    const settings = custom ? pinned((await localService<MacState>("state")).pins, id).settings :
      applyPreset(id, savedSettings ?? cloneSettings());
    const renderer = new WebGpuLiquidDomRenderer();
    try {
      const result = await new RenderCoordinator(host, renderer).run(settings, true, () => true, shape, true);
      if (!result?.applied) throw new Error("图形已移动或选区已变化，请重新应用。");
      host.onSelectionChanged?.();
    } finally { renderer.destroy(); }
  }
  for (const id of ["clear","white","black","frost"]) command(id, () => apply(id, false));
  command("pins", () => apply("", true));
  command("shadow", async () => host.applyShadow((await host.inspectSelection()).shape));
  command("outline", async () => host.removeOutline((await host.inspectSelection()).shape));
  command("preferences", async () => { await Office.addin.showAsTaskpane(); host.openPreferences(); });
  command("about", () => host.showAbout());
  void Office.onReady().then(info => {
    if (info.host !== Office.HostType.PowerPoint) return;
    let checking = false;
    const takeClick = async () => {
      if (checking || busy) return;
      checking = true;
      try {
        type Click = {id?:string;token?:string;slide:string;shape:string};
        const next = await localService<Click>("shortcut");
        if (!next.token) return;
        const clicked = await PowerPoint.run(async context => {
          const selection = context.presentation.getSelectedShapes().load("items/id");
          await context.sync();
          if (selection.items.length !== 1) return;
          const shape = selection.items[0];
          const slide = shape.getParentSlide().load("id");
          shape.tags.load("items/key,value");
          await context.sync();
          if (!shape.tags.items.some(t => t.key === "LIQUIDSLIDE_PENDING" && t.value === next.token)) return;
          const request = await localService<Click>("shortcut",{token:next.token});
          if (request.id) {
            shape.tags.delete("LIQUIDSLIDE_PENDING");
            await context.sync();
          }
          return { ...request, slide: slide.id, shape: shape.id };
        });
        if (!clicked?.id) return;
        busy = true;
        try { await apply(clicked.id,true,clicked); }
        catch (reason) { await openMacDialog("error",String(reason)).catch(() => {}); }
        finally { busy = false; }
      } catch { /* The next poll reconnects after the local service restarts. */ }
      finally { checking = false; }
    };
    window.setInterval(() => void takeClick(),700);
    if (Office.addin?.setStartupBehavior && Office.StartupBehavior) {
      void Office.addin.setStartupBehavior(Office.StartupBehavior.load).catch(() => {});
    }
  });
}
