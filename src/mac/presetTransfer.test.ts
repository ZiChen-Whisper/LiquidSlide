import { expect, it } from "vitest";
import { cloneSettings } from "../domain/settings";
import { PRESET_PREFIX } from "../domain/userPresets";
import { prepareImport, importChanges } from "./presetTransfer";

const existing = {id:"a",name:"薄玻璃",description:"",settings:cloneSettings(),pinned:true};
const entry = {...existing,settings:{...cloneSettings(),thickness:91}};
const file = {format:"LiquidSlide/1",presets:[entry]};
const storage = {getItem:()=>JSON.stringify(existing)} as unknown as Storage;

it("previews the actual differences and never imports identity or pinned state", () => {
  const plan = prepareImport(file,[existing]);
  expect(plan[0]).toMatchObject({changed:["thickness"],copy:"薄玻璃 (2)",conflict:true});
  expect(importChanges(plan,"skip",storage)).toEqual([]);
  const [[key,old,copy]] = importChanges(plan,"copy",storage);
  expect(key).not.toBe(PRESET_PREFIX + existing.id);
  expect(old).toBeNull();
  expect(JSON.parse(copy!)).toMatchObject({pinned:false,name:"薄玻璃 (2)"});
  const [[same,before,replaced]] = importChanges(plan,"replace",storage);
  expect(same).toBe(PRESET_PREFIX + existing.id);
  expect(before).toBe(JSON.stringify(existing));
  expect(JSON.parse(replaced!)).toEqual(entry);
});
it("reserves names for repeated incoming rows and avoids ambiguous replacements", () => {
  const plan = prepareImport({...file,presets:[entry,entry,{...entry,name:"薄玻璃 (2)"}]},[existing,{...existing,id:"b"}]);
  expect(plan.map(row=>row.copy)).toEqual(["薄玻璃 (3)","薄玻璃 (4)","薄玻璃 (2)"]);
  expect(importChanges(plan,"replace",storage).every(([,old])=>old===null)).toBe(true);
});
it("rejects malformed input before it can be committed", () => {
  for (const settings of [null,{}, {...entry.settings,tint:{r:1}}, {...entry.settings,ior:-9}]) {
    expect(()=>prepareImport({...file,presets:[entry,{...entry,settings}]},[])).toThrow();
  }
  expect(()=>prepareImport({...file,format:"LiquidSlide/2"},[])).toThrow();
  expect(()=>prepareImport({...file,presets:Array(501).fill(entry)},[])).toThrow();
});
