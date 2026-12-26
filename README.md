**简体中文** · [English](README.en.md)

# <img src="assets/readme/hero-editorial.svg" width="100%" alt="LiquidSlide：让图形，拥有玻璃的光" />

**给 PowerPoint 图形加上一层会折射背景的玻璃。**

LiquidSlide 是 Windows 桌面版 PowerPoint 的开源加载项。选中一个可填充的自选图形或自由曲线，选择材质并应用，它会把图形下方的画面渲染为玻璃填充。原图形及其文字仍留在幻灯片中。

[下载 Windows x64 版 1.1.0](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-1.1.0-windows-x64-setup.exe) · [在线体验材质](https://liquidslide.zichenzou.chatgpt.site/#materials) · [查看更新记录](https://my.feishu.cn/wiki/TcfsweHDViQZCIkNJ9qcKEtWnpf?from=from_copylink) · [反馈问题](https://github.com/ZiChen-Whisper/LiquidSlide/issues)

**Windows 1.1.0** 修复了安装路径含空格时 PowerPoint 可能无法加载插件并报错 `0x80070002` 的问题。本次重新发布的安装包与原修复版完全一致。[下载 SHA-256 校验文件](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/SHA256SUMS.txt) · [安装问题排查](docs/com-activation-0x80070002.md)

## <img src="assets/readme/sections/effect-banner.svg" width="100%" alt="在 PowerPoint 里是什么效果" />

![PowerPoint 中不同图形应用玻璃材质后的实际画面，右侧为 LiquidSlide 任务面板](assets/演示效果.png)

上图是 PowerPoint 中的实际效果截图。左侧的文字、箭头、星形等仍是原来的图形；右侧面板用于预览材质、调整参数和应用效果。截图中的示例预览使用蓝紫色背景，与实际幻灯片背景无关。

### <img src="assets/readme/sections/materials-banner.svg" width="100%" alt="四种材质" />

| 材质 | 适合什么画面 |
| --- | --- |
| **通透玻璃** | 保留更多背景细节，突出边缘折射与高光 |
| **珍珠玻璃** | 浅色半透明表面，适合深色文字 |
| **曜黑玻璃** | 深色半透明表面，适合浅色文字 |
| **磨砂玻璃** | 柔化繁杂背景，让前景内容更容易阅读 |

四种材质是可继续调整的预设。面板还提供折射、模糊、染色、高光等参数；当前源码中也包含将自定义参数保存为“我的预设”的功能。后一项的 PowerPoint 实机表现仍待验收。

## <img src="assets/readme/sections/first-glass-banner.svg" width="100%" alt="三步完成第一块玻璃" />

1. 从 [Releases](https://github.com/ZiChen-Whisper/LiquidSlide/releases/tag/v1.1.0) 下载 Windows x64 安装包。保存演示文稿、关闭 PowerPoint，再运行安装程序。
2. 重新打开 PowerPoint，**单选一个可填充的自选图形或自由曲线**。在顶部 **LiquidSlide** 选项卡中直接点击四种材质之一，即可快速应用。
3. 想先看效果或微调参数时，点击 **打开面板**，选择材质并切换到 **真实** 预览，最后点击 **应用效果**。

安装按当前 Windows 用户进行，无需管理员权限。安装包不自动安装系统前置组件，且目前未进行代码签名。升级或卸载前也请先关闭 PowerPoint。

> **系统要求**　Windows x64、64 位桌面版 PowerPoint、.NET Framework 4.8、Microsoft Edge WebView2 Evergreen Runtime，以及支持 WebGPU 的显卡与驱动。目标宿主为 PowerPoint 2019 x64。暂不支持 32 位 Office，其他 Office 版本和全新系统环境尚未全面验证。

## <img src="assets/readme/sections/mechanism-banner.svg" width="100%" alt="它怎样工作" />

LiquidSlide 临时读取所选图形下方的幻灯片画面，把背景与图形轮廓交给基于 [Liquid DOM](https://github.com/AndrewPrifer/liquid-dom) 的 WebGPU 渲染管线，得到一张玻璃效果图片，再写回**同一个 PowerPoint 图形的图片填充**。这让文字、位置和图形对象保留下来，也意味着写入后的效果是静态的。

**移动图形、修改背景后，需要再次点击“应用效果”更新填充。** “真实”预览会在所选图形的几何信息变化并停稳后刷新，但不会跟踪幻灯片所有背景编辑，也不模拟 PowerPoint 原生文字、描边或阴影。更多细节见 [预览与应用说明](docs/LIVE_PREVIEW.md)。

当前只接受**单个、可填充的自选图形或自由曲线**；组合、图片、表格和线条需先转换为图形。源码中加入了任意轮廓的折射流程，但原 PowerPoint 窗口中的个别轮廓对齐问题仍待实机验收。请不要把宣传图或独立渲染结果视为所有形状、所有设备上的效果保证。

## <img src="assets/readme/sections/source-banner.svg" width="100%" alt="从源码运行" />

开发需要 Windows、64 位桌面 PowerPoint、Office .NET 编程支持、.NET Framework 4.8、.NET SDK、Node.js 20+ 和 WebView2 Runtime。`npm start` 会编译前端与 COM 加载项、为当前用户注册加载项，并启动 PowerPoint；它不是网页预览命令。

```powershell
git clone https://github.com/ZiChen-Whisper/LiquidSlide.git
cd LiquidSlide
npm ci
# 保存并关闭所有 PowerPoint 窗口后：
npm start
```

常用检查与清理：

```powershell
npm run typecheck
npm run lint
npm test
npm run build:all
# 只调试网页界面，不连接 PowerPoint：
npm run dev-server
# 关闭 PowerPoint 后移除开发注册：
npm run uninstall:addin
```

核心代码位于 [`src/LiquidSlide.ComAddin/`](src/LiquidSlide.ComAddin/)（PowerPoint 与 WebView2 桥接）、[`src/rendering/`](src/rendering/)（玻璃渲染）和 [`src/ui/`](src/ui/)（任务面板）。安装程序定义位于 [`installer/`](installer/)。

## <img src="assets/readme/sections/license-banner.svg" width="100%" alt="开源与致谢" />

LiquidSlide 的原创集成与界面代码采用 [MIT 许可证](LICENSE)。玻璃光学渲染基于 Andrew Prifer 的 [Liquid DOM](https://github.com/AndrewPrifer/liquid-dom)；项目内维护了轮廓输入扩展，相关源码与补丁见 [`vendor/liquid-dom/`](vendor/liquid-dom/)。第三方依赖及预览背景素材的来源与许可见 [第三方声明](THIRD_PARTY_NOTICES.md) 和 [素材说明](docs/PREVIEW-ARTWORK.md)。

欢迎通过 [GitHub Issues](https://github.com/ZiChen-Whisper/LiquidSlide/issues) 报告安装、兼容性或效果问题；请附 Windows/PowerPoint 版本、图形类型和复现步骤，勿公开敏感文件或个人信息。权利相关问题也可在 Issue 中联系维护者处理。
