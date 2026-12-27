import type { HostAdapter } from "../host/ComHostAdapter";
import { completeStudioSettings } from "./nativeStudioSettings";
import type { GlassPlan, GlassTarget } from "./glassQueue";

type Read = Awaited<ReturnType<HostAdapter["inspectSelection"]>>;
type Candidate = GlassTarget & { cursor:string; signature:string };
type Request = {action:"candidates"; all:boolean} | {action:"choose"; from:string; to:string};
const changed = "文稿或选区已变化，请重新扫描。";
const signature = ({shape,savedSettings,savedPresetId}:Read) => JSON.stringify([shape,savedSettings,savedPresetId]);

// For presentations kept open through an upgrade. Use the old, document-scoped
// inspectSelection call, never infer a glass material from a picture fill alone.
export class LegacyGlass {
  private original = "";
  private last = "";
  private token = "";
  private targets: Candidate[] = [];
  private index = 0;
  constructor(private readonly request:(args:Request) => Promise<{rows:string[]}>,
              private readonly inspect:HostAdapter["inspectSelection"]) {}

  private async move(to:string) {
    await this.request({action:"choose",from:this.last,to});
    this.last = to;
  }
  private async restore() {
    if (this.last !== this.original) await this.move(this.original);
  }
  async scan(all:boolean, cancelled:()=>boolean):Promise<GlassPlan> {
    const {rows:[original,...candidates]} = await this.request({action:"candidates",all});
    this.original = this.last = original;
    try {
      for (const cursor of candidates) {
        if (cancelled()) throw Error("已停止扫描。");
        await this.move(cursor);
        const [,slide,,name] = cursor.split("\u001f");
        const selected = await this.inspect();
        const {shape,savedSettings} = selected;
        if (shape.slideId.split("#",1)[0] !== slide || shape.name !== name) throw Error(changed);
        if (!savedSettings) continue;
        try { completeStudioSettings(savedSettings); } catch { continue; }
        this.targets.push({cursor,signature:signature(selected),slide:shape.slideId,id:shape.id,name});
      }
    } finally { await this.restore(); }
    this.token = crypto.randomUUID();
    return {token:this.token,items:this.targets.map(({slide,id,name})=>({slide,id,name}))};
  }
  async choose(token:string,index:number) {
    const target = this.targets[index];
    if (token !== this.token || this.index !== index || !target) throw Error(changed);
    await this.move(target.cursor);
    this.index++;
    await this.verify();
  }
  async verify() {
    const target = this.targets[this.index-1];
    if (!target || signature(await this.inspect()) !== target.signature) throw Error(changed);
  }
  async finish(token:string) {
    if (token !== this.token) return false;
    await this.restore();
    return true;
  }
}
