**简体中文** · [English](README.en.md)

# <img src="assets/readme/hero-editorial.svg" width="100%" alt="LiquidSlide · 让 PowerPoint 图形拥有玻璃的光" />

LiquidSlide 是一款开源 PowerPoint 加载项。选中一个图形，就能把它下方的画面折射成玻璃填充。原图形和文字仍可编辑，分享文稿时，对方无需安装插件也能看到效果。

> [!IMPORTANT]
> **今后只维护 Mac 版。** 新功能、问题修复和兼容性更新都面向 Mac。Windows 版已停止维护，仍可下载和使用 1.1.0。

**Mac**　[下载 1.1.0 安装包（ZIP）](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip) · [安装指南](docs/MAC.md) · [SHA-256](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip.sha256) · [工作台源码](macos/companion/) · [反馈问题](https://github.com/ZiChen-Whisper/LiquidSlide/issues)

**Windows**　[下载 1.1.0 修复版](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-1.1.0-windows-x64-setup.exe) · [校验与发布说明](https://github.com/ZiChen-Whisper/LiquidSlide/releases/tag/v1.1.0) · [历史源码](https://github.com/ZiChen-Whisper/LiquidSlide/tree/v1.1.0)

安装 Mac 版需要 macOS 26 或更高版本、桌面版 PowerPoint 和 Node.js 20 或更高版本，无需 Xcode。安装包使用本地签名，未经 Apple 公证，首次打开时可能受到系统限制。

## <img src="assets/readme/sections/effect-banner.svg" width="100%" alt="在 PowerPoint 里是什么效果" />

<p align="center">
  <img src="assets/readme/mac/studio.png" width="37%" alt="Mac 工作台在示例背景上预览圆形玻璃" />
  <img src="assets/readme/mac/compare.png" width="60%" alt="拖动分界线，对比星形调整前后的折射效果" />
</p>

在 Mac 上，工作台可以和 PowerPoint 窗口并排。上图使用示例背景。选中图形后，打开 **真实预览** 就能看到当前幻灯片背景。拖动分界线比较调整前后，双指捏合放大细节。

[查看幻灯片实际效果](assets/演示效果.png) · [在线体验材质](https://liquidslide.zichenzou.chatgpt.site/#materials) · [查看更新记录](https://my.feishu.cn/wiki/TcfsweHDViQZCIkNJ9qcKEtWnpf?from=from_copylink)

### <img src="assets/readme/sections/materials-banner.svg" width="100%" alt="四种材质" />

| 材质 | 适合的场景 |
| --- | --- |
| 通透玻璃 | 保留背景细节，突出边缘折射 |
| 珍珠玻璃 | 在浅色面板上放深色文字 |
| 曜黑玻璃 | 衬托浅色文字和图标 |
| 磨砂玻璃 | 柔化纹理繁杂的背景 |

选一种材质作为起点，再调节模糊、厚度、颜色和亮度。常用组合可以保存为预设，收藏后能从 PowerPoint 功能区直接应用。

## <img src="assets/readme/sections/first-glass-banner.svg" width="100%" alt="三步完成第一块玻璃" />

1. [下载 Mac 安装包](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip)，解压后运行 `Install.command`。打开包内的 `LiquidSlide-Mac.pptx`，在 **LiquidSlide** 选项卡中点击 **打开工作台**。
2. 单选一个可填充的自选图形或自由曲线，点击材质即可应用。若工作台尚未连接，在 **开始** 选项卡点 **连接 LiquidSlide**。
3. 拖动参数先看预览，满意后点 **应用效果**。移动图形或修改背景后，可再次应用，或从工作台菜单选择 **批量刷新玻璃**。

## <img src="assets/readme/sections/mechanism-banner.svg" width="100%" alt="它怎样工作" />

工作台在本机读取图形轮廓和下方的画面，使用 WebGPU 计算折射与高光，再把渲染结果写回原图形的图片填充。**填充是静态的**，移动图形后不会自动跟随背景变化。

[SwiftUI 工作台](macos/companion/) · [PowerPoint 交互](src/mac/) · [功能区与 VBA](macos/native/) · [渲染器](src/rendering/)

## <img src="assets/readme/sections/source-banner.svg" width="100%" alt="从源码运行" />

如需自行构建，请准备 macOS 26 或更高版本、包含 macOS 26 或更新 SDK 的 Xcode 和桌面版 PowerPoint。建议使用 Node.js 22.12 或更高版本。

```sh
git clone https://github.com/ZiChen-Whisper/LiquidSlide.git
cd LiquidSlide
npm ci
npm run package:mac
```

解压 `release-output/LiquidSlide-Mac-1.1.0.zip`，运行解压目录中的 `Install.command`。首次安装的证书、宏和自动化权限见[安装与卸载说明](docs/MAC.md)。要查看构建 195 对应的代码，请打开 [Mac 1.1.0 源码](https://github.com/ZiChen-Whisper/LiquidSlide/tree/50ff7ceea52f9847ec45fc35c273a0bc11918537)。

开发时可运行 `npm run typecheck`、`npm run lint` 和 `npm test`。[构建与验证说明](docs/RELEASING.md) 也保留了 Windows 版的历史构建步骤。

## <img src="assets/readme/sections/license-banner.svg" width="100%" alt="开源与致谢" />

LiquidSlide 采用 [MIT 许可证](LICENSE)。玻璃渲染基于 Andrew Prifer 的 [Liquid DOM](https://github.com/AndrewPrifer/liquid-dom)，项目维护了[图形轮廓扩展](vendor/liquid-dom/)。另见[第三方许可与致谢](THIRD_PARTY_NOTICES.md)及[预览背景说明](docs/PREVIEW-ARTWORK.md)。

遇到 Mac 版问题，欢迎[提交 Issue](https://github.com/ZiChen-Whisper/LiquidSlide/issues)，请附上 macOS 和 PowerPoint 版本、图形类型及复现步骤。请勿上传含有个人信息或未公开内容的文稿。
