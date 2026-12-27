import { createWakeup } from "./wakeup.mjs";
export const ribbonWakeup = createWakeup();
import { initialSlots, nativeRibbon, ribbonLabels } from "./native-ribbon.mjs";
import { existsSync, readFileSync, unlinkSync, watch, watchFile, unwatchFile } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile, stat, rename, copyFile } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers";
import { createHash, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { fileURLToPath, URL } from "node:url";

const execute = promisify(execFile);
const folder = join(homedir(),"Library/Containers/com.microsoft.Powerpoint/Data/Documents/LiquidSlideNative");
const bundledThumbnail = fileURLToPath(new URL("./LiquidSlide.app/Contents/Helpers/LiquidSlideThumbnail",import.meta.url));
const thumbnailTool = existsSync(bundledThumbnail) ? bundledThumbnail : fileURLToPath(new URL("./native/LiquidSlideThumbnail",import.meta.url));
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
    await execute(thumbnailTool,[file,file + ".png"],{timeout:30000});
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
const appearanceFile = join(folder,"ribbon-appearance.txt");
const pptPreferences = join(homedir(),"Library/Containers/com.microsoft.Powerpoint/Data/Library/Preferences/com.microsoft.Powerpoint.plist");
export async function officeAppearance() {
  const read = (domain, key) => execute("/usr/bin/defaults",["read",domain,key])
    .then(({stdout}) => stdout.trim()).catch(() => "");
  const [system, lightOnly] = await Promise.all([
    read("-g","AppleInterfaceStyle"), read(pptPreferences,"NSRequiresAquaSystemAppearance")
  ]);
  return system === "Dark" && !["1","true","yes"].includes(lightOnly.toLowerCase()) ? "dark" : "light";
}

// Serialize changes to the same PPAM when a favorite and the OS appearance change together.
let ribbonQueue = Promise.resolve();
function configureRibbon(options) {
  const update = ribbonQueue.then(() => updateRibbon(options));
  ribbonQueue = update.catch(() => {});
  return update;
}
async function updateRibbon({pins, language, observe = false}) {
  const previous = await readFile(appearanceFile,"utf8").catch(() => null);
  // The installer creates the marker only after deploying a dual-palette add-in.
  if (observe && !previous) return;
  const appearance = await officeAppearance();
  const capacityFile = join(folder,"slots.txt");
  const slots = Number(await readFile(capacityFile,"utf8").catch(() => initialSlots));
  const languageFile = join(folder,"ribbon-language.txt");
  const currentLanguage = await readFile(languageFile,"utf8").catch(() => "zh");
  language ??= currentLanguage;
  const iconFile = join(folder,"ribbon-images.json");
  const savedImages = previous ? JSON.parse(await readFile(iconFile,"utf8").catch(() => "[]")) : [];
  // A theme-only refresh must retain the images already present in the installed PPAM.
  const artwork = new Map();
  const images = pins ? pins.map(pin => {
    if (!pin.ribbonIcon) return null;
    const bytes = Buffer.from(pin.ribbonIcon.slice(22),"base64");
    const id = "LSOrb_" + createHash("sha256").update(bytes).digest("hex");
    artwork.set(id,bytes);
    return id;
  }) : savedImages;
  const imagesChanged = JSON.stringify(images) !== JSON.stringify(savedImages);
  const count = images.length;
  if (count <= slots && language === currentLanguage && appearance === (previous ?? "light") && !imagesChanged) {
    if (!previous) await writeFile(appearanceFile,appearance,{mode:0o600});
    return;
  }
  const expanded = Math.max(slots, Math.ceil(count / initialSlots) * initialSlots);
  const addin = join(folder,"LiquidSlideNative.ppam");
  const dir = await mkdtemp(join(folder,"ribbon-"));
  const candidate = join(dir,"new.ppam"), backup = join(dir,"old.ppam");
  const manage = fileURLToPath(new URL("./native/manage.applescript",import.meta.url));
  const running = await execute("/usr/bin/pgrep",["-x","Microsoft PowerPoint"]).then(() => true, () => false);
  try {
    await copyFile(addin,backup);
    const template = fileURLToPath(new URL("./native/LiquidSlideNative.ppam",import.meta.url));
    await copyFile(imagesChanged ? template : addin,candidate);
    await mkdir(join(dir,"customUI"));
    const ui = "customUI/customUI.xml";
    await writeFile(join(dir,ui),nativeRibbon(expanded,language,appearance,images));
    if (imagesChanged) {
      const rels = "customUI/_rels/customUI.xml.rels";
      const {stdout} = await execute("/usr/bin/unzip",["-p",template,rels]);
      const links = [];
      for (const [id,bytes] of artwork) {
        await writeFile(join(dir,"customUI",id+".png"),bytes);
        links.push(`<Relationship Id="${id}" Target="${id}.png" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"/>`);
      }
      await mkdir(join(dir,"customUI/_rels"));
      await writeFile(join(dir,rels),stdout.replace("</Relationships>",links.join("")+"</Relationships>"));
    }
    await execute("/usr/bin/zip",["-qr",candidate,"customUI"],{cwd:dir});
    if (running) await execute("/usr/bin/osascript",[manage,"remove",addin]);
    try {
      await rename(candidate,addin);
      if (running) await execute("/usr/bin/osascript",[manage,"enable",addin]);
    } catch (error) {
      await rename(backup,addin);
      if (running) await execute("/usr/bin/osascript",[manage,"enable",addin]);
      throw error;
    }
    await writeFile(languageFile,language,{mode:0o600});
    await writeFile(capacityFile,String(expanded),{mode:0o600});
    await writeFile(iconFile,JSON.stringify(images),{mode:0o600});
    await writeFile(appearanceFile,appearance,{mode:0o600});
  } finally { await rm(dir,{recursive:true,force:true}); }
}

export function watchRibbonAppearance(updates) {
  const files = [join(homedir(),"Library/Preferences/.GlobalPreferences.plist"), pptPreferences];
  const sync = () => {
    const done = updates?.begin();
    return configureRibbon({observe:true}).catch(error =>
      globalThis.console.error("Could not update the PowerPoint ribbon appearance:",error.message)).finally(done);
  };
  for (const file of files) watchFile(file,{interval:1500,persistent:false},sync);
  sync();
  return () => { for (const file of files) unwatchFile(file,sync); };
}
// VBA reads pins.txt with the system code page. Keep keys ASCII across the round trip.
export function ribbonFileKey(id) {
  return /^[a-z0-9_-]+$/i.test(id) ? id : "~" + Buffer.from(id, "utf8").toString("hex");
}
export async function refreshPins(pins, language = "zh") {
  await mkdir(folder,{recursive:true,mode:0o700});
  const file = join(folder,"pins.txt");
  const tmp = file + "." + randomUUID();
  const data = pins.map(p => ribbonFileKey(p.id) + "|" + hex(p.name) + "\n").join("");
  await writeFile(tmp,data,{mode:0o600});
  await rename(tmp,file);
  await configureRibbon({pins,language});
  await macro("refresh");
}
// Native ribbon clicks are queued separately from named Home shortcuts. A deck
// claims only its own request. Removal is atomic across competing document runtimes.
const studioFile = /^studio-([0-9A-F]+-[0-9A-F]+)\.ready$/;
function documentPath(value) {
  if (!value) return "";
  try {
    if (value.startsWith("file:")) value = fileURLToPath(value);
    else if (/^https?:/.test(value)) value = decodeURI(new URL(value).href);
  } catch { return ""; }
  return value.normalize("NFC");
}
const activationRequests = new Map();
export async function pendingActivation(nonce) {
  const record = activationRequests.get(nonce);
  if (!record || await readFile(record.path,"utf8").catch(() => "") !== record.raw) return {};
  const script = fileURLToPath(new URL("./LiquidSlide.app/Contents/Resources/window.applescript",import.meta.url));
  const {stdout} = await execute("/usr/bin/osascript",[script,"read"],{timeout:5500});
  if (stdout.trimEnd().split("\u001f")[4] !== record.key) return {};
  return {caption:record.key.split("\u001e")[1], language:record.language};
}
// A warm runtime consumes the click during this debounce. A cold deck keeps its
// original one-shot request while its Office add-in starts.
export async function watchRibbonConnection(language) {
  await mkdir(folder,{recursive:true,mode:0o700});
  const waiting = new Set();
  const connecting = new Set();
  const app = fileURLToPath(new URL("./LiquidSlide.app",import.meta.url));
  async function bootstrap(name) {
    const path = join(folder,name);
    if (Date.now() - (await stat(path)).mtimeMs > 120000) return;
    const raw = await readFile(path,"utf8").catch(() => "");
    if (!raw) return;
    const encoded = name === "click-ready" ? raw.trim().split(/[\r\n]+/)[4] : raw.trim().split("|")[5];
    if (!encoded || !/^(?:[0-9a-f]{4})+$/i.test(encoded)) return;
    const key = Buffer.from(encoded,"hex").swap16().toString("utf16le");
    if (connecting.has(key)) return;
    connecting.add(key);
    try {
      const nonce = randomUUID();
      const record = {key, path, raw, language:language()};
      activationRequests.set(nonce, record);
      setTimeout(() => activationRequests.delete(nonce), 120000).unref();
      await execute("/usr/bin/open",["-g","-a",app,"liquidslide://activate/" + nonce],{timeout:4500});
    } finally { connecting.delete(key); }
  }
  function schedule(name) {
    if (name !== "click-ready" && !studioFile.test(name)) return;
    ribbonWakeup.notify();
    if (waiting.has(name)) return;
    waiting.add(name);
    setTimeout(() => { void bootstrap(name).catch(() => {}).finally(() => waiting.delete(name)); },650).unref();
  }
  const watcher = watch(folder, (_event, name) => schedule(name));
  // An update can interrupt the debounce before the Office runtime starts.
  // Reconsider only still-unclaimed files, never reissue a consumed command.
  for (const name of await readdir(folder)) schedule(name);
  return watcher;
}
export async function studioClick(doc, claim, directory = folder) {
  if (claim && !/^[0-9A-F]+-[0-9A-F]+$/.test(claim)) return {};
  const names = claim ? [`studio-${claim}.ready`] : (await readdir(directory)).filter(n => studioFile.test(n));
  let needsTag = false;
  for (const name of names) {
    const token = studioFile.exec(name)[1];
    const path = join(directory,name);
    try {
      if (Date.now() - (await stat(path)).mtimeMs > 120000) { await rm(path,{force:true}); continue; }
      if (claim && token !== claim) continue;
      const [action,nonce,hexPath,slide,shape,hexWindow] = (await readFile(path,"utf8")).trim().split("|");
      if (!Object.hasOwn(ribbonLabels,action) || nonce !== token || !/^(?:[\da-f]{4})*$/i.test(hexPath)) continue;
      const target = Buffer.from(hexPath,"hex").swap16().toString("utf16le");
      if (target && documentPath(target) !== documentPath(doc)) continue;
      if (!target && !claim) { needsTag = true; continue; }
      if (claim) unlinkSync(path);
      return {action,token,needsTag:!target,slide,shape, ...(hexWindow ? {windowKey:Buffer.from(hexWindow,"hex").swap16().toString("utf16le")} : {})};
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  return {needsTag};
}
// A one-shot token also identifies the originating shape in unsaved presentations.
export async function pendingClick(claim, directory = folder) {
  const file = join(directory,"click-ready");
  try {
    const info = await stat(file);
    if (Date.now() - info.mtimeMs > 120000) return {};
    const raw = await readFile(file,"utf8");
    const [key,token,slide,shape] = raw.trim().split(/[\r\n]+/);
    if (!/^[0-9A-F]+-[0-9A-F]+$/.test(token)) return {};
    if (!claim) return {token,slide,shape};
    if (claim !== token) return {};
    // Only the client that found the token on its selected shape can claim.
    // The fixed file is consumed synchronously with the comparison below.
    if (readFileSync(file,"utf8") !== raw) return {};
    unlinkSync(file);
    const id = key.startsWith("~") ? Buffer.from(key.slice(1), "hex").toString("utf8") : key;
    return {id,token,slide,shape};
  } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
}
