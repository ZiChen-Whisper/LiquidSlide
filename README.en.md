[简体中文](README.md) · **English**

# <img src="assets/readme/en/hero-editorial.svg" width="100%" alt="LiquidSlide: turn PowerPoint shapes into refractive glass" />

**Add a layer of glass that refracts the background to PowerPoint shapes.**

LiquidSlide is an open-source add-in for desktop PowerPoint on Windows. Select one fillable AutoShape or freeform shape, choose a material, and apply it. LiquidSlide renders the slide content behind the shape as a glass image fill. The original shape and its text remain on the slide.

[Download 1.1.0 for Windows x64](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-1.1.0-windows-x64-setup.exe) · [Try the materials online](https://liquidslide.zichenzou.chatgpt.site/#materials) · [Changelog (Chinese)](https://my.feishu.cn/wiki/TcfsweHDViQZCIkNJ9qcKEtWnpf?from=from_copylink) · [Report an issue](https://github.com/ZiChen-Whisper/LiquidSlide/issues)

**Windows 1.1.0** fixes a problem that could prevent PowerPoint from loading the add-in with error `0x80070002` when the installation path contained spaces. This release restores the original fixed installer. [Download SHA-256 checksum](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/SHA256SUMS.txt) · [Troubleshooting (Chinese)](docs/com-activation-0x80070002.md)

## <img src="assets/readme/en/sections/effect-banner.svg" width="100%" alt="See it in PowerPoint" />

![Actual PowerPoint screenshot showing several shapes with glass fills and the LiquidSlide task pane on the right](assets/演示效果.png)

This is an actual screenshot from PowerPoint. The text, arrow, star, and other shapes on the left remain PowerPoint objects. The task pane on the right lets you preview materials, adjust parameters, and apply an effect. Its sample preview uses a blue-purple background that is independent of the slide background.

### <img src="assets/readme/en/sections/materials-banner.svg" width="100%" alt="Four glass finishes" />

| Material | Works well when you want to… |
| --- | --- |
| **Clear Glass** (通透玻璃) | Preserve more background detail and emphasize edge refraction and highlights. |
| **Pearl Glass** (珍珠玻璃) | Use a light, translucent surface with dark text. |
| **Obsidian Glass** (曜黑玻璃) | Use a dark, translucent surface with light text. |
| **Frosted Glass** (磨砂玻璃) | Soften a busy background to improve foreground readability. |

These four materials are adjustable presets. The pane also exposes refraction, blur, tint, and highlight controls. The current source code includes a **My Presets** (我的预设) feature for saving custom parameters; its behavior inside PowerPoint still needs acceptance testing.

## <img src="assets/readme/en/sections/first-glass-banner.svg" width="100%" alt="Make your first glass shape" />

1. Download the Windows x64 installer from [Releases](https://github.com/ZiChen-Whisper/LiquidSlide/releases/tag/v1.1.0). Save your presentation, close PowerPoint, and run the installer.
2. Reopen PowerPoint and **select exactly one fillable AutoShape or freeform shape**. In the **LiquidSlide** ribbon tab, click one of the four material buttons to apply it quickly.
3. To preview or fine-tune the result first, click **打开面板** (Open Panel), choose a material, switch to **真实** (Real) preview, then click **应用效果** (Apply Effect).

Installation is per Windows user and does not require administrator privileges. The installer does not install system prerequisites automatically and is not currently code signed. Close PowerPoint before upgrading or uninstalling as well.

> **Requirements:** Windows x64, 64-bit desktop PowerPoint, .NET Framework 4.8, Microsoft Edge WebView2 Evergreen Runtime, and a WebGPU-capable GPU and driver. The target host is PowerPoint 2019 x64. Other Office versions and clean-machine setups have not been fully verified. 32-bit Office is unsupported.

## <img src="assets/readme/en/sections/mechanism-banner.svg" width="100%" alt="How it works" />

LiquidSlide temporarily captures the slide area beneath the selected shape. A WebGPU rendering pipeline based on [Liquid DOM](https://github.com/AndrewPrifer/liquid-dom) combines that background with the shape outline to produce a glass-effect image, then writes it back as an **image fill on the same PowerPoint shape**. The text, position, and shape object remain, but the applied effect is static.

**After moving the shape or changing the background, click Apply Effect again to update the fill.** Real preview refreshes after changes to the selected shape's geometry settle. It does not track every background edit or reproduce PowerPoint's native text, outline, or shadow. See [Live preview and application](docs/LIVE_PREVIEW.md) for details.

Currently, LiquidSlide accepts only **one fillable AutoShape or freeform shape at a time**. Groups, pictures, tables, and lines must first be converted to a shape. The source includes a refraction path for arbitrary outlines, but some outline-alignment cases in the real PowerPoint window still need acceptance testing. Promotional images and standalone renders are not a guarantee of identical results on every shape or device.

## <img src="assets/readme/en/sections/source-banner.svg" width="100%" alt="Run from source" />

Development requires Windows, 64-bit desktop PowerPoint with Office .NET programmability support, .NET Framework 4.8, the .NET SDK, Node.js 20+, and the WebView2 Runtime. `npm start` builds the frontend and COM add-in, registers the add-in for the current user, and starts PowerPoint. It is not a browser-preview command.

```powershell
git clone https://github.com/ZiChen-Whisper/LiquidSlide.git
cd LiquidSlide
npm ci
# Save your work and close all PowerPoint windows first:
npm start
```

Useful checks and cleanup commands:

```powershell
npm run typecheck
npm run lint
npm test
npm run build:all
# Debug the web UI only, without connecting to PowerPoint:
npm run dev-server
# Remove the development registration after closing PowerPoint:
npm run uninstall:addin
```

The main code lives in [`src/LiquidSlide.ComAddin/`](src/LiquidSlide.ComAddin/) (PowerPoint and WebView2 bridge), [`src/rendering/`](src/rendering/) (glass rendering), and [`src/ui/`](src/ui/) (task pane). Installer definitions are in [`installer/`](installer/).

## <img src="assets/readme/en/sections/license-banner.svg" width="100%" alt="Open source and credits" />

LiquidSlide's original integration and UI code are licensed under the [MIT License](LICENSE). Its glass optics renderer is based on Andrew Prifer's [Liquid DOM](https://github.com/AndrewPrifer/liquid-dom). This project maintains extensions for outline input; see [`vendor/liquid-dom/`](vendor/liquid-dom/) for the related source and patches. Sources and licenses for third-party dependencies and preview background artwork are documented in [Third-party notices](THIRD_PARTY_NOTICES.md) and [Preview artwork credits](docs/PREVIEW-ARTWORK.md).

Please use [GitHub Issues](https://github.com/ZiChen-Whisper/LiquidSlide/issues) to report installation, compatibility, or rendering problems. Include your Windows and PowerPoint versions, shape type, and reproduction steps. Do not post sensitive files or personal information. Rights-related concerns can also be raised with the maintainer through an Issue.
