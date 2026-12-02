import { test, onTestFinished } from "vitest";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
import { renderManifest, ribbonStore } from "./ribbon.mjs";

const read = name => readFileSync(new URL(name,import.meta.url),"utf8");
const template = read("manifest-template.xml");
const pin = { id:"first-1", name:"A & B", description:'<"tip">', settings:{schemaVersion:1, brightness:37} };
test("the packaged manifest matches the initial installed ribbon", () => {
  assert.equal(renderManifest(template,{language:"zh",pins:[]}),read("manifest.xml").replace(/\r\n/g,"\n"));
  assert.equal(renderManifest(template.replace(/\r?\n/g,"\r\n"),{language:"zh",pins:[]}),renderManifest(template,{language:"zh",pins:[]}));
});
test("the static Office.js ribbon leaves named pins to the native ribbon", () => {
  const ribbon = renderManifest(template,{language:"en",pins:[pin]});
  assert.doesNotMatch(ribbon,/liquid_pin_|A &amp; B/);
  assert.match(ribbon,/DefaultValue="Shape tools"/);
});
test("preferences and complete shortcuts survive restart and failed validation", () => {
  const home = mkdtempSync(join(tmpdir(),"liquidslide-ribbon-"));
  onTestFinished(() => rmSync(home,{recursive:true,force:true}));
  const store = ribbonStore(home,template);
  store.update({pins:[pin]});
  store.update({language:"en",theme:"dark"});
  const reload = ribbonStore(home,template);
  assert.deepEqual(reload.get().pins[0],{...pin,pinned:true});
  assert.throws(() => reload.update({pins:[pin,pin]}));
  assert.throws(() => reload.update({pins:[{...pin,id:"bad<&"}]}));
  assert.throws(() => reload.update({language:"fr",theme:"auto"}));
  assert.equal(reload.get().language,"en");
  reload.update({pins:[]});
  const manifest = readFileSync(join(home,"Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef/LiquidSlide.xml"),"utf8");
  assert.doesNotMatch(manifest,/liquid_pin_first-1/);
  assert.match(manifest,/DefaultValue="Preset shortcuts"/);
});
