// Register the shared document runtime alongside the native PowerPoint ribbon.
// Office rereads this manifest when PowerPoint starts.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
export const pinId = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,79}$/u;
// The Home command also starts the document runtime when an unbound deck is opened.
export function renderManifest(template, state) {
  const english = state.language === "en";
  const icon = "<Icon>" + [16,32,80].map(n => `<bt:Image size="${n}" resid="open.${n}"/>`).join("") + "</Icon>";
  const group = `<Group id="LiquidSlide.Connection"><Label resid="brand"/>${icon}<Control xsi:type="Button" id="LiquidSlide.connect"><Label resid="connect.label"/><Supertip><Title resid="connect.label"/><Description resid="connect.tip"/></Supertip>${icon}<Action xsi:type="ShowTaskpane"><TaskpaneId>Office.AutoShowTaskpaneWithDocument</TaskpaneId><SourceLocation resid="pane.url"/></Action></Control></Group>`;
  return template.replace(/\r\n/g,"\n").replace("<!-- ribbon-groups -->", group)
    .replace("</bt:ShortStrings>", `<bt:String id="connect.label" DefaultValue="${english ? "Connect LiquidSlide" : "连接 LiquidSlide"}"/></bt:ShortStrings>`)
    .replace("</bt:LongStrings>", `<bt:String id="connect.tip" DefaultValue="${english ? "Connect this presentation to LiquidSlide." : "将当前演示文稿连接到 LiquidSlide。"}"/></bt:LongStrings>`);
}
function validRibbonIcon(value) {
  if (typeof value !== "string" || value.length > 40000 || !value.startsWith("data:image/png;base64,")) return false;
  const bytes = Buffer.from(value.slice(22), "base64");
  return bytes.length >= 33 && bytes.readBigUInt64BE(0) === 0x89504e470d0a1a0an &&
    bytes.toString("ascii",12,16) === "IHDR" && bytes.readUInt32BE(16) === 80 && bytes.readUInt32BE(20) === 80;
}
function sameMaterial(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function atomic(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, bytes, { mode: 0o600 });
  renameSync(tmp, path);
}
export function ribbonStore(home, template) {
  const file = join(home,"Library/Application Support/LiquidSlide/preferences.json");
  const manifest = join(home,"Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef/LiquidSlide.xml");
  let state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { language: "zh", theme: "auto", pins: [] };
  function install(s) {
    const value = renderManifest(template,s);
    if (!existsSync(manifest) || readFileSync(manifest,"utf8") !== value) atomic(manifest, value);
  }
  install(state);
  return { get: () => state, update(patch) {
    const next = { ...state };
    if (Object.hasOwn(patch,"icons")) {
      if (!Array.isArray(patch.icons) || patch.icons.some(icon => !icon || !validRibbonIcon(icon.ribbonIcon))) throw Error("Invalid ribbon icon");
      const updates = new Map(patch.icons.map(icon => [icon.id, icon]));
      next.pins = state.pins.map(pin => {
        const update = updates.get(pin.id);
        return update && sameMaterial(pin.settings, update.settings) ? {...pin, ribbonIcon:update.ribbonIcon} : pin;
      });
    } else if (Object.hasOwn(patch, "pins")) {
      if (!Array.isArray(patch.pins) || patch.pins.some(p => !p || typeof p.id !== "string" || !pinId.test(p.id) || typeof p.name !== "string" ||
          !p.name.trim() || p.name.length > 40 || typeof p.description !== "string" || p.description.length > 240 ||
          p.settings?.schemaVersion !== 1) || new Set(patch.pins.map(p => p.id)).size !== patch.pins.length) throw Error("Invalid preset data");
      const previous = new Map(state.pins.map(pin => [pin.id, pin]));
      next.pins = patch.pins.map(({id,name,description,settings,ribbonIcon}) => {
        const old = previous.get(id);
        const icon = validRibbonIcon(ribbonIcon) ? ribbonIcon : ribbonIcon !== null && old && sameMaterial(settings,old.settings) ? old.ribbonIcon : undefined;
        return {id,name,description,settings,pinned:true,...(icon ? {ribbonIcon:icon} : {})};
      });
    } else {
      if (!["zh","en"].includes(patch.language) || !["auto","light","dark"].includes(patch.theme)) throw Error("Invalid preferences");
      next.language = patch.language; next.theme = patch.theme; next.preferencesSaved = true;
    }
    if (JSON.stringify(state) === JSON.stringify(next)) return state;
    install(next);
    try { atomic(file,JSON.stringify(next)); } catch (e) { install(state); throw e; }
    state = next;
    return state;
  } };
}
