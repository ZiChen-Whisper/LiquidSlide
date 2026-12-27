import { expect, it, vi } from "vitest";
import { cloneSettings, splitSettingsTags } from "../domain/settings";
import { refreshGlass, taggedGlass, type GlassClient } from "./glassQueue";

const plan = { token:"batch-1", items:["Star","Freeform"].map((name,i) => ({name,id:String(i),slide:"s"})) };
const client = ():GlassClient => ({
  scanGlass: vi.fn(async () => plan),
  chooseGlass: vi.fn(async () => {}),
  finishGlass: vi.fn(async () => true)
});

it("only refreshes complete intact material tags", () => {
  const tags = splitSettingsTags(cloneSettings());
  expect(taggedGlass([...tags].reverse())).toBe(true);
  expect(taggedGlass([])).toBe(false);
  expect(taggedGlass(tags.slice(1))).toBe(false);
  expect(taggedGlass([...tags,tags[1]])).toBe(false);
  expect(taggedGlass([{key:tags[0].key,value:JSON.stringify({schemaVersion:1,blur:2,ior:1.3,thickness:80,outputScale:2})}])).toBe(false);
  expect(taggedGlass(splitSettingsTags({...cloneSettings(),ior:9}))).toBe(false);
});

it("stops after a failed write, never replays it or moves on to another shape", async () => {
  const host = client(), apply = vi.fn().mockRejectedValue(Error("disconnected"));
  const result = await refreshGlass(plan,host,()=>true,apply,vi.fn());
  expect(result).toMatchObject({failed:"Star",completed:0,restored:true});
  expect(apply).toHaveBeenCalledTimes(1);
  expect(host.chooseGlass).toHaveBeenCalledTimes(1);
  expect(host.finishGlass).toHaveBeenCalledWith(plan.token);
});

it("cancels before rendering a newly selected target without overwriting a user selection", async () => {
  let active = true;
  const host = client(), apply = vi.fn();
  host.chooseGlass = async (_,i) => { if (i===1) active = false; };
  host.finishGlass = async () => false;
  const result = await refreshGlass(plan,host,()=>active,apply,vi.fn());
  expect(result).toMatchObject({cancelled:true,completed:1,restored:false});
  expect(apply.mock.calls.map(args => args[0].name)).toEqual(["Star"]);
});

it("applies in host layer order, reports each completion, and releases once", async () => {
  const host = client(), events:number[] = [], applied:string[] = [];
  const result = await refreshGlass(plan,host,()=>true,async item => { applied.push(item.name); },p=>events.push(p.completed));
  expect(applied).toEqual(["Star","Freeform"]);
  expect(events).toEqual([0,1,2]);
  expect(result).toEqual({total:2,completed:2,restored:true});
  expect(host.finishGlass).toHaveBeenCalledTimes(1);
});
