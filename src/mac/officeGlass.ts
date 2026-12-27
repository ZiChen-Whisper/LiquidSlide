import { taggedGlass, type GlassTarget } from "./glassQueue";

type Selection = { slides:string[]; shapes:string[] };
type Tagged = { key:string; value:string };
const fingerprint = (tags:Tagged[]) => JSON.stringify(tags.filter(t => t.key.startsWith("LIQUIDSLIDE_"))
  .map(t => [t.key,t.value]).sort());
type Scan = { tags?:string; token:string; url:string; original:Selection; last:Selection; targets:GlassTarget[]; next:number };
const changed = "文稿或选区已变化，已停止批量刷新。";
async function readSelection(ctx:PowerPoint.RequestContext) {
  const slides = ctx.presentation.getSelectedSlides().load("items/id");
  const shapes = ctx.presentation.getSelectedShapes().load("items/id");
  await ctx.sync();
  return {slides:slides.items.map(s => s.id),shapes:shapes.items.map(s => s.id)};
}
function same(a:Selection,b:Selection) { return JSON.stringify(a) === JSON.stringify(b); }

export function officeGlass() {
  let scan: Scan | undefined;
  return {
    async scan(all:boolean) {
      scan = undefined;
      const url = Office.context.document.url;
      return PowerPoint.run(async ctx => {
        const original = await readSelection(ctx);
        if (original.slides.length !== 1) throw Error("请先选择一页幻灯片。");
        const slides = ctx.presentation.slides.load("items/id");
        await ctx.sync();
        const targets: GlassTarget[] = [];
        for (const slide of slides.items) {
          if (!all && original.slides[0] !== slide.id) continue;
          const shapes = slide.shapes.load("items/id,name,type,level,zOrderPosition");
          await ctx.sync();
          const candidates = shapes.items.filter(s => !s.level && ["GeometricShape","Freeform"].includes(s.type));
          if (!candidates.length) continue;
          for (const shape of candidates) shape.tags.load("items/key,value");
          await ctx.sync();
          for (const shape of candidates.sort((a,b) => a.zOrderPosition - b.zOrderPosition)) {
            if (taggedGlass(shape.tags.items)) targets.push({slide:slide.id,id:shape.id,name:shape.name});
          }
        }
        if (url !== Office.context.document.url || !same(original,await readSelection(ctx))) throw Error(changed);
        const token = crypto.randomUUID();
        scan = {token,original,last:original,targets,url,next:0};
        return {token,items:targets};
      });
    },
    async choose(token:unknown, index:unknown) {
      const job = scan;
      if (!job || job.token !== token || index !== job.next || !job.targets[job.next]) throw Error(changed);
      const target = job.targets[job.next++];
      await PowerPoint.run(async ctx => {
        if (!same(job.last,await readSelection(ctx)) || job.url !== Office.context.document.url) throw Error(changed);
        if (job.last.slides[0] !== target.slide) {
          ctx.presentation.setSelectedSlides([target.slide]);
          await ctx.sync();
        }
        const slide = ctx.presentation.slides.getItem(target.slide);
        slide.setSelectedShapes([target.id]);
        await ctx.sync();
        job.last = {slides:[target.slide],shapes:[target.id]};
        const selected = ctx.presentation.getSelectedShapes().load("items/id");
        if (!same(job.last, await readSelection(ctx))) throw Error(changed);
        const tags = selected.items[0].tags.load("items/key,value");
        await ctx.sync();
        if (!taggedGlass(tags.items) || job.url !== Office.context.document.url) throw Error(changed);
        job.tags = fingerprint(tags.items);
      });
    },
    verify(shape:{id:string; slideId:string}, tags:Tagged[]) {
      if (!scan?.next) return;
      const selected = scan.targets[scan.next-1];
      if (selected.id !== shape.id || selected.slide !== shape.slideId ||
          scan.url !== Office.context.document.url || scan.tags !== fingerprint(tags)) throw Error(changed);
    },
    async finish(token:unknown) {
      const job = scan;
      if (!job || job.token !== token) return false;
      scan = undefined;
      return PowerPoint.run(async ctx => {
        if (job.url !== Office.context.document.url || !same(job.last,await readSelection(ctx))) return false;
        ctx.presentation.setSelectedSlides(job.original.slides);
        await ctx.sync();
        ctx.presentation.slides.getItem(job.original.slides[0]).setSelectedShapes(job.original.shapes);
        await ctx.sync();
        return same(job.original,await readSelection(ctx));
      });
    }
  };
}
