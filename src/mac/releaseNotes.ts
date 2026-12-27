type Translation = readonly [zh: string, en: string];

interface Release {
  version: string | null;
  title: Translation;
  changes: Translation[];
}

const history: Release[] = [{
  version: "1.1.0", title: ["Mac 版 · 玻璃材质工作台", "Glass studio for Mac"],
  changes: [
    ["在 PowerPoint 中一键应用通透、珍珠、曜黑或磨砂玻璃。材质随文稿保存，分享后也能看到。", "Apply clear, pearl, obsidian or frosted glass from PowerPoint. The fill travels with the presentation."],
    ["并排打开工作台，在真实幻灯片背景上预览并调整折射、色彩和亮度。", "Open the studio beside your slide to preview refraction, tint and brightness against the slide background."],
    ["保存常用材质，在预设窗口中直接应用，也可以固定到 PowerPoint 的「开始」选项卡。", "Save a material, apply it from My presets, or pin it to the PowerPoint Home tab."],
    ["今后只维护 Mac 版。Windows 版已停止维护，仍可下载和使用 1.1.0。", "Only the Mac version is maintained. Windows 1.1.0 remains available for download and use."]
  ]
}];

export function localizedReleaseNotes(language: "zh" | "en") {
  const index = language === "en" ? 1 : 0;
  return history.map(({ version, title, changes }) => ({
    version, title: title[index], changes: changes.map(change => change[index])
  }));
}
