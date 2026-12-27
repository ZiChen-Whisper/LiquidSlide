import { test, onTestFinished } from "vitest";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
import { writeFile, utimes } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { studioClick, pendingClick, ribbonFileKey } from "./native-service.mjs";
import { initialSlots, nativeRibbon } from "./native-ribbon.mjs";
import { renderManifest, ribbonStore } from "./ribbon.mjs";

const read = name => readFileSync(new URL(name,import.meta.url),"utf8");
const template = read("manifest-template.xml");
const pin = { id:"first-1", name:"A & B", description:'<"tip">', settings:{schemaVersion:1, brightness:37} };
test("the packaged manifest matches the initial installed ribbon", () => {
  assert.equal(renderManifest(template,{language:"zh",pins:[]}),read("manifest.xml").replace(/\r\n/g,"\n"));
  assert.equal(renderManifest(template.replace(/\r?\n/g,"\r\n"),{language:"zh",pins:[]}),renderManifest(template,{language:"zh",pins:[]}));
});
test("the document connection and the native ribbon have distinct commands", () => {
  const manifest = renderManifest(template,{language:"en",pins:[pin]});
  assert.match(manifest,/<TaskpaneId>Office.AutoShowTaskpaneWithDocument<\/TaskpaneId>/);
  assert.match(manifest,/Connect LiquidSlide/);
  assert.doesNotMatch(manifest,/LiquidSlide.embedded/);
  const ribbon = nativeRibbon(initialSlots,"en");
  assert.match(ribbon,/getLabel="LSLabel" getVisible="LSVisible" onAction="LSClick"/);
  assert.match(ribbon,/label="Shape tools"/);
  for (const action of ["open","shadow","outline","pins","preferences","about"]) {
    assert.match(ribbon,new RegExp(`id="LSAction_${action}"[^>]+image="LSIcon_${action}"`));
  }
});
test("all four materials are adjacent full-size buttons in one native group", () => {
  const xml = nativeRibbon(0);
  const group = xml.match(/<group id="LSGroup_materials"[^>]*>(.*?)<\/group>/)[1];
  const actions = [...group.matchAll(/<button [^>]*tag="([^"]+)"[^>]*size="large"[^>]*onAction="LSStudioCommand"\/>/g)];
  assert.deepEqual(actions.map(m => m[1]),["clear","white","black","frost"]);
  assert.equal(actions.map(m => m[0]).join(""),group);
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
  assert.match(manifest,/DefaultValue="Connect LiquidSlide"/);
});

test("only the matching deck can claim a native action, once and before expiry", async () => {
  const dir = mkdtempSync(join(tmpdir(),"liquidslide-actions-"));
  onTestFinished(() => rmSync(dir,{recursive:true,force:true}));
  const doc = "/tmp/我的 文稿.pptx";
  const hex = Buffer.from(doc,"utf16le").swap16().toString("hex");
  const write = (token, path) => writeFile(join(dir,`studio-${token}.ready`),`clear|${token}|${path}|256|5\r\n`);
  await write("AA-01","");
  await write("BB-02",hex);
  assert.deepEqual(await studioClick("/tmp/other.pptx",undefined,dir),{needsTag:true});
  assert.equal((await studioClick("/tmp/other.pptx","BB-02",dir)).action,undefined);
  const next = await studioClick(new URL("file://"+doc).href,undefined,dir);
  assert.equal(next.token,"BB-02");
  const claims = await Promise.all([studioClick(doc,next.token,dir),studioClick(doc,next.token,dir)]);
  assert.equal(claims.filter(c => c.shape === "5").length,1);
  assert.equal((await studioClick("","AA-01",dir)).needsTag,true);
  await write("CC-03",hex);
  await utimes(join(dir,"studio-CC-03.ready"),new Date(0),new Date(0));
  assert.equal((await studioClick(doc,"CC-03",dir)).action,undefined);
});

test("both PowerPoint tabs use distinct controls for the same favorite slots", () => {
  const ribbon = nativeRibbon(3);
  for (const prefix of ["LSPin", "LSStudioPin"]) {
    for (let n = 1; n <= 3; n++) {
      assert.equal(ribbon.split(`id="${prefix}${n}" tag="${n}" getLabel="LSLabel" getVisible="LSVisible" onAction="LSClick"`).length, 2);
    }
  }
});

test("legacy favorites keep their original ID through the VBA command file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "liquidslide-favorite-"));
  onTestFinished(() => rmSync(dir, {recursive:true,force:true}));
  const store = ribbonStore(dir, template);
  const id = "旧材质 2";
  assert.equal(store.update({pins:[{...pin, id}]}).pins[0].id, id);
  const key = ribbonFileKey(id);
  assert.match(key, /^~[a-f0-9]+$/);
  await writeFile(join(dir, "click-ready"), [key, "AB-11", "256", "4"].join("\r\n"));
  assert.equal((await pendingClick("AB-11", dir)).id, id);
});

test("dark appearance swaps command images and preserves both tabs’ material previews", () => {
  for (const language of ["zh", "en"]) {
    const light = nativeRibbon(2, language, "light", ["LSOrb_test"]);
    const dark = nativeRibbon(2, language, "dark", ["LSOrb_test"]);
    const expected = light.replace(/image="LSIcon_(open|shadow|outline|pins|favorite|preferences|about)"/g,
      'image="LSIcon_$1_dark"');
    assert.equal(dark, expected);
    assert.equal([...dark.matchAll(/image="LSOrb_test"/g)].length, 2);
  }
});

test("pin artwork follows its preset across reorder, rename and material edits", () => {
  const home = mkdtempSync(join(tmpdir(),"liquidslide-icons-"));
  onTestFinished(() => rmSync(home,{recursive:true,force:true}));
  const store = ribbonStore(home,template);
  const orb = "data:image/png;base64," + readFileSync(new URL("icons/clear-80.png",import.meta.url)).toString("base64");
  const second = {...pin,id:"second"};
  store.update({pins:[pin,second]});
  store.update({icons:[{...pin,ribbonIcon:orb}]});
  assert.equal(store.update({pins:[second,{...pin,name:"Renamed"}]}).pins[1].ribbonIcon,orb);
  const changed = {...pin,settings:{...pin.settings,brightness:15}};
  store.update({pins:[changed]});
  const stale = store.update({icons:[{...pin,ribbonIcon:orb},{...second,ribbonIcon:orb}]});
  assert.equal(stale.pins.length,1);
  assert.equal(stale.pins[0].ribbonIcon,undefined);
  assert.throws(() => store.update({icons:[{...changed,ribbonIcon:"bad"}]}));
});

test("the ribbon explains immediate application for all materials and both favorite entry points", () => {
  for (const [lang,tip] of [["zh","立即应用到所选图形"],["en","Apply immediately to the selected shape"]]) {
    const xml = nativeRibbon(1,lang);
    const buttons = [...xml.matchAll(/<button [^>]+\/>/g)].map(match => match[0]);
    const applies = buttons.filter(button => /id="LS(?:Action_(?:clear|white|black|frost)|StudioPin1|Pin1)"/.test(button));
    assert.equal(applies.length,6);
    for (const button of applies) assert.ok(button.includes('supertip="'+tip+'"'));
  }
});
