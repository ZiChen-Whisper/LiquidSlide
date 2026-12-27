import { expect, it, vi } from "vitest";
import { cloneSettings } from "../domain/settings";
import type { SelectedShapeInfo } from "../domain/types";
import { LegacyGlass } from "./legacyGlass";

function setup() {
  const rows = ["1|256|0|","1|256|2|Star","2|259|4|Picture"].map(cursor => cursor.replaceAll("|","\u001f"));
  let position = rows[0], value = 90;
  const calls:string[] = [];
  const inspect = vi.fn(async () => {
    const [,slide,id,name] = position.split("\u001f");
    return {shape:{slideId:slide+"#0",id,name} as SelectedShapeInfo,
      savedSettings:name === "Star" ? {...cloneSettings(),thickness:value} : null};
  });
  const batch = new LegacyGlass(async args => {
    if (args.action === "candidates") return {rows:args.all ? rows : rows.slice(0,2)};
    if (position !== args.from) throw Error("selection changed");
    position = args.to;
    calls.push(position);
    return {rows:[position]};
  },inspect);
  return {rows,batch,calls,inspect,move:()=>{position="another shape";},edit:()=>{value=25;}};
}

it("uses legacy Office metadata to reject ordinary picture fills and restores the original selection", async () => {
  const {batch,calls,rows} = setup();
  const plan = await batch.scan(true,()=>false);
  expect(plan.items).toEqual([{slide:"256#0",id:"2",name:"Star"}]);
  expect(calls).toEqual([rows[1],rows[2],rows[0]]);
  await expect(batch.choose("invalid",0)).rejects.toThrow();
  await batch.choose(plan.token,0);
  await expect(batch.choose(plan.token,0)).rejects.toThrow();
  expect(await batch.finish(plan.token)).toBe(true);
  expect(calls.slice(-2)).toEqual([rows[1],rows[0]]);
});

it("stops a compatibility scan on cancellation, without overwriting a user selection", async () => {
  const {batch,calls,rows,inspect} = setup();
  await expect(batch.scan(true,()=>inspect.mock.calls.length>0)).rejects.toThrow("已停止");
  expect(calls).toEqual([rows[1],rows[0]]);
  const other = setup();
  const plan = await other.batch.scan(false,()=>false);
  other.move();
  await expect(other.batch.choose(plan.token,0)).rejects.toThrow("selection changed");
  expect(other.calls).toHaveLength(2);
});

it("rechecks the selected material before legacy writes and restores on an Office read error", async () => {
  const {batch,edit} = setup();
  const plan = await batch.scan(false,()=>false);
  await batch.choose(plan.token,0);
  edit();
  await expect(batch.verify()).rejects.toThrow("变化");
  const other = setup();
  other.inspect.mockRejectedValueOnce(Error("office offline"));
  await expect(other.batch.scan(false,()=>false)).rejects.toThrow("office offline");
  expect(other.calls.at(-1)).toEqual(other.rows[0]);
});
