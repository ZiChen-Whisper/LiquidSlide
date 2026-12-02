// Render the sideload manifest from the Windows-equivalent ribbon groups.
// Office rereads this manifest when PowerPoint starts.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
export const pinId = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const xml = text => Array.from(String(text)).filter(c => c.codePointAt(0) >= 32 || ["\t","\n","\r"].includes(c)).join("").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
const words = {
  materials: ["玻璃材质","Glass materials"], studio: ["材质工作台","Material studio"], tools: ["图形调整","Shape tools"],
  help: ["帮助","Help"], shortcuts: ["我的快捷预设","My preset shortcuts"], pins: ["快捷预设","Preset shortcuts"],
  open: ["打开面板","Open panel"], clear: ["通透玻璃","Clear glass"], white: ["珍珠玻璃","Pearl glass"],
  black: ["曜黑玻璃","Obsidian glass"], frost: ["磨砂玻璃","Frosted glass"], shadow: ["添加阴影","Add shadow"],
  outline: ["去除框线","Remove outline"], preferences: ["偏好设置","Preferences"], about: ["关于","About"]
};
export function renderManifest(template, state) {
  const english = state.language === "en" ? 1 : 0;
  const labels = [], tips = [];
  const label = (id, value) => {
    labels.push(`<bt:String id="${id}" DefaultValue="${xml(value)}"/>`);
    return `<Label resid="${id}"/>`;
  };
  const icon = key => "<Icon>" + [16,32,80].map(n => `<bt:Image size="${n}" resid="${key}.${n}"/>`).join("") + "</Icon>";
  function button(id, name, tip, fn, glyph) {
    const resource = "s" + labels.length;
    const tipId = resource + "t";
    tips.push(`<bt:String id="${tipId}" DefaultValue="${xml(tip || name)}"/>`);
    const action = fn ? `<Action xsi:type="ExecuteFunction"><FunctionName>${fn}</FunctionName></Action>` :
      '<Action xsi:type="ShowTaskpane"><TaskpaneId>LiquidSlide.Pane</TaskpaneId><SourceLocation resid="pane.url"/></Action>';
    return `<Control xsi:type="Button" id="${id}">${label(resource, name)}<Supertip><Title resid="${resource}"/><Description resid="${tipId}"/></Supertip>${icon(glyph)}${action}</Control>`;
  }
  const group = (id, buttons) => `<Group id="LiquidSlide.${id}">${label(id,words[id][english])}${icon("open")}${buttons.join("")}</Group>`;
  const help = ["在当前 PowerPoint 窗口操作。选择一个可填充图形后应用材质或图形调整。",
    "Works in the current PowerPoint window. Select a fillable shape to apply a material or shape adjustment."];
  const shortcutHelp = ["固定项同步到「开始」选项卡的 LiquidSlide 按钮。",
    "Pinned presets also appear immediately on the Home tab."];
  const fixed = id => button("LiquidSlide." + id, words[id][english], (id === "pins" ? shortcutHelp : help)[english], id === "open" ? null : "liquid_" + id,
    ["clear","white","black","frost","shadow","outline","preferences","about"].includes(id) ? id : "open");
  const groups = [group("materials", ["clear","white","black","frost"].map(fixed)), group("studio", [fixed("open")]),
    group("tools", ["shadow","outline"].map(fixed)), group("shortcuts", [fixed("pins")]),
    group("help", ["preferences","about"].map(fixed))];
  return template.replace(/\r\n/g,"\n").replace("<!-- ribbon-groups -->", () => groups.join("\n"))
    .replace("</bt:ShortStrings>", () => labels.join("\n") + "</bt:ShortStrings>")
    .replace("</bt:LongStrings>", () => tips.join("\n") + "</bt:LongStrings>");
}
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
    if (Object.hasOwn(patch, "pins")) {
      if (!Array.isArray(patch.pins) || patch.pins.some(p => !p || !pinId.test(p.id) || typeof p.name !== "string" ||
          !p.name.trim() || p.name.length > 40 || typeof p.description !== "string" || p.description.length > 240 ||
          p.settings?.schemaVersion !== 1) || new Set(patch.pins.map(p => p.id)).size !== patch.pins.length) throw Error("Invalid preset data");
      next.pins = patch.pins.map(({id,name,description,settings}) => ({id,name,description,settings,pinned:true}));
    } else {
      if (!["zh","en"].includes(patch.language) || !["auto","light","dark"].includes(patch.theme)) throw Error("Invalid preferences");
      next.language = patch.language; next.theme = patch.theme; next.preferencesSaved = true;
    }
    if (JSON.stringify(state) !== JSON.stringify(next)) {
      install(next);
      try { atomic(file,JSON.stringify(next)); } catch (e) { install(state); throw e; }
      state = next;
    }
    return state;
  } };
}
