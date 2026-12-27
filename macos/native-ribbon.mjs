// Fixed-size RibbonX buttons stay in one row inside their native group.
export const initialSlots = 32;
export const ribbonGroups = [
  ["materials","玻璃材质","Glass materials",["clear","white","black","frost"]],
  ["studio","材质工作台","Material studio",["open"]],
  ["tools","图形调整","Shape tools",["shadow","outline"]],
  ["shortcuts","我的快捷预设","My preset shortcuts",["pins"]],
  ["help","帮助","Help",["preferences","about"]]
];
export const ribbonLabels = {
  clear:["通透玻璃","Clear glass"], white:["珍珠玻璃","Pearl glass"],
  black:["曜黑玻璃","Obsidian glass"], frost:["磨砂玻璃","Frosted glass"],
  open:["打开工作台","Open studio"], shadow:["添加阴影","Add shadow"],
  outline:["去除框线","Remove outline"], pins:["快捷预设","Preset shortcuts"],
  preferences:["偏好设置","Preferences"], about:["关于","About"]
};
export function nativeRibbon(slots, language = "zh", appearance = "light", favoriteImages = []) {
  const english = language === "en";
  const applyTip = ' supertip="' + (english ? "Apply immediately to the selected shape" : "立即应用到所选图形") + '"';
  const image = (key, material = false) =>
    "LSIcon_" + key + (appearance === "dark" && !material ? "_dark" : "");
  const favorites = prefix => Array.from({length:slots},(_,i) => {
    const n = i + 1;
    return '<button id="'+prefix+n+'" tag="'+n+'" getLabel="LSLabel" getVisible="LSVisible" onAction="LSClick" image="'+(favoriteImages[i] ?? image("clear",true))+'"'+applyTip+' size="large"/>';
  }).join('');
  const groups = ribbonGroups.map(([id, zh, en, actions]) => {
    const buttons = actions.map(key =>
      '<button id="LSAction_'+key+'" tag="'+key+'" label="'+ribbonLabels[key][Number(english)]+'" image="'+image(key, id === "materials")+'"'+(id === "materials" ? applyTip : "")+' size="large" onAction="LSStudioCommand"/>');
    return '<group id="LSGroup_'+id+'" label="'+(english ? en : zh)+'">'+buttons.join('')+(id === "shortcuts" ? favorites("LSStudioPin") : "")+'</group>';
  });
  return '<customUI xmlns="http://schemas.microsoft.com/office/2006/01/customui" onLoad="LSLoad"><ribbon><tabs><tab idMso="TabHome"><group id="LSNativePins" label="LiquidSlide" getVisible="LSGroupVisible">'+favorites('LSPin')+'</group></tab><tab id="LSStudioTab" label="LiquidSlide">'+groups.join('')+'</tab></tabs></ribbon></customUI>';
}
