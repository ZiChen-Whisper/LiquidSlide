import { initialSlots, nativeRibbon } from "./native-ribbon.mjs";
import { readFileSync, unlinkSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readFile, rm, writeFile, stat, rename, copyFile } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { fileURLToPath, URL } from "node:url";

const execute = promisify(execFile);
const folder = join(homedir(),"Library/Containers/com.microsoft.Powerpoint/Data/Documents/LiquidSlideNative");
const bridge = fileURLToPath(new URL("./native/bridge.applescript",import.meta.url));
async function macro(...args) {
  await execute("/usr/bin/osascript",[bridge,...args],{timeout:20000});
}
export async function renderSnapshot(encoded) {
  if (typeof encoded !== "string" || !encoded.startsWith("UEsDB")) throw Error("无效的幻灯片快照。");
  const dir = await mkdtemp(join(tmpdir(),"LiquidSlide-preview-"));
  try {
    const file = join(dir,"snapshot.pptx");
    await writeFile(file,Buffer.from(encoded,"base64"),{mode:0o600});
    await execute("/usr/bin/qlmanage",["-t","-s","2560","-o",dir,file],{timeout:30000});
    const png = await readFile(file + ".png");
    if (png.readUInt32BE(0) !== 0x89504e47) throw Error("无法渲染幻灯片快照。");
    return {frame:png.toString("base64")};
  } finally { await rm(dir,{recursive:true,force:true}); }
}
export async function fillShape({marker,image,brightness}) {
  if (!/^LiquidSlide-[a-f0-9-]{36}$/.test(marker) || typeof image !== "string" || !image.startsWith("iVBORw0KGgo")
      || !Number.isInteger(brightness) || Math.abs(brightness)>100) throw Error("无效的填充参数。");
  const job = randomUUID();
  const dir = join(folder,job);
  await mkdir(dir,{mode:0o700});
  try {
    await writeFile(join(dir,"fill.png"),Buffer.from(image,"base64"),{mode:0o600});
    await macro("fill",job,marker,String(brightness));
    const result = (await readFile(join(dir,"result.txt"),"utf8")).trim();
    if (result !== "ok") throw Error(result);
    return {ok:true};
  } finally { await rm(dir,{recursive:true,force:true}); }
}
const hex = s => Buffer.from(s,"utf16le").swap16().toString("hex");
// Adding a RibbonX control requires reloading only this companion. Renaming,
// removing, reordering and new pins in the reserved capacity use Invalidate.
async function ensureSlots(count) {
  const capacityFile = join(folder,"slots.txt");
  const slots = Number(await readFile(capacityFile,"utf8").catch(() => initialSlots));
  if (count <= slots) return;
  const expanded = Math.ceil(count / initialSlots) * initialSlots;
  const addin = join(folder,"LiquidSlideNative.ppam");
  const dir = await mkdtemp(join(folder,"ribbon-"));
  const candidate = join(dir,"new.ppam"), backup = join(dir,"old.ppam");
  const manage = fileURLToPath(new URL("./native/manage.applescript",import.meta.url));
  try {
    await copyFile(addin,backup);
    await copyFile(addin,candidate);
    await mkdir(join(dir,"customUI"));
    await writeFile(join(dir,"customUI/customUI.xml"),nativeRibbon(expanded));
    await execute("/usr/bin/zip",["-q",candidate,"customUI/customUI.xml"],{cwd:dir});
    await execute("/usr/bin/osascript",[manage,"remove",addin]);
    try {
      await rename(candidate,addin);
      await execute("/usr/bin/osascript",[manage,"enable",addin]);
      await writeFile(capacityFile,String(expanded),{mode:0o600});
    } catch (error) {
      await rename(backup,addin);
      await execute("/usr/bin/osascript",[manage,"enable",addin]);
      throw error;
    }
  } finally { await rm(dir,{recursive:true,force:true}); }
}
export async function refreshPins(pins) {
  await mkdir(folder,{recursive:true,mode:0o700});
  const file = join(folder,"pins.txt");
  const tmp = file + "." + randomUUID();
  const data = pins.map(p => p.id + "|" + hex(p.name) + "\n").join("");
  await writeFile(tmp,data,{mode:0o600});
  await rename(tmp,file);
  await ensureSlots(pins.length);
  await macro("refresh");
}
// A one-shot token also identifies the originating shape in unsaved presentations.
export async function pendingClick(claim) {
  const file = join(folder,"click-ready");
  try {
    const info = await stat(file);
    if (Date.now() - info.mtimeMs > 30000) return {};
    const raw = await readFile(file,"utf8");
    const [id,token,slide,shape] = raw.trim().split(/[\r\n]+/);
    if (!/^[0-9A-F]+-[0-9A-F]+$/.test(token)) return {};
    if (!claim) return {token,slide,shape};
    if (claim !== token) return {};
    // Only the client that found the token on its selected shape can claim.
    // The fixed file is consumed synchronously with the comparison below.
    if (readFileSync(file,"utf8") !== raw) return {};
    unlinkSync(file);
    return {id,token,slide,shape};
  } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
}
