import { applyPreset } from "../domain/presets";
import { cloneSettings } from "../domain/settings";
import { RenderCoordinator } from "../host/RenderCoordinator";
import { MacHostAdapter } from "./MacHostAdapter";
import { localService, type MacState } from "./service";
import { openMacDialog, pinned } from "./dialog";
import { createCompanionOpener } from "./companionRuntime";

export function registerCommands(host: MacHostAdapter) {
  let busy = false;
  type Target = {slide:string; shape:string};
  type Action = (target?: Target, windowKey?: string) => Promise<unknown>;
  type RibbonClick = Target & {action?: string; windowKey?: string; token?: string; needsTag?: boolean};
  const actions = new Map<string, Action>();

  function command(id: string, action: Action) {
    actions.set(id, action);
    Office.actions.associate("liquid_" + id, async (event: Office.AddinCommands.Event) => {
      if (busy) { event.completed(); return; }
      busy = true;
      try { await action(); }
      catch (reason) { await openMacDialog("error", reason instanceof Error ? reason.message : String(reason)).catch(() => {}); }
      finally { busy = false; event.completed(); }
    });
  }
  // Office.js may append the slide index to the native SlideID ("256#0").
  function checkTarget(target: Target | undefined, shape: {id:string; slideId:string}) {
    if (target && (target.slide.split("#",1)[0] !== shape.slideId.split("#",1)[0] || target.shape !== shape.id)) {
      throw Error("选区已切换，请重新应用。");
    }
  }
  let renderer: import("../rendering/LiquidDomRenderer").WebGpuLiquidDomRenderer | undefined;
  window.addEventListener("pagehide", () => renderer?.destroy(), {once:true});
  async function apply(id: string, custom: boolean, clicked?: Target) {
    const token = crypto.randomUUID(), start = performance.now();
    const feedback = (stage:string) => localService("material-feedback", {
      stage,token,duration:Math.round(performance.now()-start)
    }).catch(() => undefined);
    const beginning = feedback("applying");
    try {
      await writeMaterial(id, custom, clicked);
      await beginning;
      void feedback("applied");
    } catch (error) {
      await beginning;
      void feedback("failed");
      throw error;
    }
  }
  async function writeMaterial(id: string, custom: boolean, clicked?: Target) {
    const source = await host.captureSelection();
    const { shape, savedSettings } = source;
    checkTarget(clicked,shape);
    const settings = custom ? pinned((await localService<MacState>("state")).pins, id).settings :
      applyPreset(id, savedSettings ?? cloneSettings());
    const { WebGpuLiquidDomRenderer } = await import("../rendering/LiquidDomRenderer");
    renderer ??= new WebGpuLiquidDomRenderer();
    try {
      const result = await new RenderCoordinator(host, renderer).run(settings, true, () => true, shape, true, source, id);
      if (!result?.applied) throw new Error("图形已移动或选区已变化，请重新应用。");
    } catch (error) { renderer.destroy(); renderer = undefined; throw error; }
  }
  for (const id of ["clear","white","black","frost"]) command(id, target => apply(id, false, target));
  const openStudio = createCompanionOpener(host);
  command("open", (_, key) => openStudio(undefined, key));
  command("pins", (_, key) => openStudio("library", key));
  async function selectedShape(target?: Target) {
    const { shape } = await host.inspectSelection();
    checkTarget(target,shape);
    return shape;
  }
  command("shadow", async target => host.applyShadow(await selectedShape(target)));
  command("outline", async target => host.removeOutline(await selectedShape(target)));
  command("preferences", (_, key) => openStudio("preferences", key));
  command("about", (_, key) => openStudio("about", key));
  type Shortcut = Target & {id?: string; token?: string};
  async function takeRibbonClick(document: string, next: RibbonClick) {
    let token = next.token;
    if (!token && next.needsTag) {
      token = await PowerPoint.run(async context => {
        const tag = context.presentation.tags.getItemOrNullObject("LIQUIDSLIDE_RIBBON").load("value");
        await context.sync();
        return tag.isNullObject ? undefined : tag.value;
      });
    }
    if (!token) return false;
    const clicked = await localService<RibbonClick>("ribbon-click", {document, token});
    if (!clicked.action) return false;
    if (clicked.needsTag) {
      await PowerPoint.run(async context => {
        const tags = context.presentation.tags;
        const tag = tags.getItemOrNullObject("LIQUIDSLIDE_RIBBON").load("value");
        await context.sync();
        if (!tag.isNullObject && tag.value === clicked.token) {
          tags.delete("LIQUIDSLIDE_RIBBON");
          await context.sync();
        }
      });
    }
    const action = actions.get(clicked.action);
    if (action) {
      try { await action(clicked.shape ? clicked : undefined, clicked.windowKey); }
      catch (error) {
        void openMacDialog("error", String(error)).catch(() => {});
      }
    }
    return true;
  }
  void Office.onReady().then(info => {
    if (info.host !== Office.HostType.PowerPoint) return;
    let stopped = false;
    window.addEventListener("pagehide", () => { stopped = true; }, {once:true});
    const takeClick = async () => {
      if (stopped) return;
      let delay = 0;
      try {
        if (busy) { delay = 100; return; }
        const document = Office.context.document.url || "";
        const pending = await localService<{ribbon: RibbonClick; shortcut: Shortcut}>("pending-actions", {document,wait:true});
        if (busy) return;
        busy = true;
        try {
          if (await takeRibbonClick(document, pending.ribbon)) return;
        } finally { busy = false; }
        const next = pending.shortcut;
        if (!next.token) { if (pending.ribbon.needsTag) delay = 200; return; }
        delay = 150;
        const clicked = await PowerPoint.run(async context => {
          const selection = context.presentation.getSelectedShapes().load("items/id");
          await context.sync();
          if (selection.items.length !== 1) return;
          const shape = selection.items[0];
          const slide = shape.getParentSlide().load("id");
          shape.tags.load("items/key,value");
          await context.sync();
          if (!shape.tags.items.some(t => t.key === "LIQUIDSLIDE_PENDING" && t.value === next.token)) return;
          const request = await localService<Shortcut>("shortcut",{token:next.token});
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
      } catch { delay = 700; }
      finally { if (!stopped) window.setTimeout(() => void takeClick(), delay); }
    };
    void takeClick();
    void localService<MacState>("state").then(async ({pins}) => {
      if (pins.some(pin => !pin.ribbonIcon)) await (await import("./ribbonIcons")).fillRibbonIcons(pins);
    }).catch(error => console.warn("LiquidSlide ribbon artwork:", error));
    if (Office.addin?.setStartupBehavior && Office.StartupBehavior) {
      void Office.addin.setStartupBehavior(Office.StartupBehavior.load).catch(() => {});
    }
  });
}
