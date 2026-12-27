[简体中文](README.md) · **English**

# <img src="assets/readme/en/hero-editorial.svg" width="100%" alt="LiquidSlide · Turn PowerPoint shapes into refractive glass" />

LiquidSlide is an open-source PowerPoint add-in. Select a shape to turn the scene behind it into a glass fill. The shape and its text stay editable, and anyone can see the effect without installing the add-in.

> [!IMPORTANT]
> **Only the Mac version is maintained.** All new features, fixes and compatibility updates are for Mac. Maintenance of the Windows version has ended. Windows 1.1.0 remains available to download and use.

**Mac** · [Download 1.1.0 (ZIP)](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip) · [Installation guide](docs/MAC.md#installation-and-use-in-english) · [SHA-256](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip.sha256) · [Studio source](macos/companion/) · [Report an issue](https://github.com/ZiChen-Whisper/LiquidSlide/issues)

**Windows** · [Download the 1.1.0 fix](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-1.1.0-windows-x64-setup.exe) · [Checksums and release notes](https://github.com/ZiChen-Whisper/LiquidSlide/releases/tag/v1.1.0) · [Archived source](https://github.com/ZiChen-Whisper/LiquidSlide/tree/v1.1.0)

The Mac installer requires macOS 26 or later, desktop PowerPoint and Node.js 20 or later. You can install it without Xcode. The app uses an ad hoc signature and has not been notarized by Apple, so macOS may block the first launch.

## <img src="assets/readme/en/sections/effect-banner.svg" width="100%" alt="See it in PowerPoint" />

<p align="center">
  <img src="assets/readme/mac/studio.png" width="37%" alt="The Mac studio previewing a glass circle on a sample background" />
  <img src="assets/readme/mac/compare.png" width="60%" alt="A draggable divider compares the refraction of a star before and after an edit" />
</p>

On Mac, the studio opens alongside PowerPoint. These screenshots use the sample background. Select a shape and turn on **Real preview** to see your own slide behind it. Drag the divider to compare changes or pinch to inspect the edges.

[See the effect on a slide](assets/演示效果.png) · [Try the materials online](https://liquidslide.zichenzou.chatgpt.site/#materials) · [Changelog in Chinese](https://my.feishu.cn/wiki/TcfsweHDViQZCIkNJ9qcKEtWnpf?from=from_copylink)

### <img src="assets/readme/en/sections/materials-banner.svg" width="100%" alt="Four glass finishes" />

| Finish | When to use it |
| --- | --- |
| Clear | Preserve background detail and emphasize refraction at the edges |
| Pearl | Set dark text on a light panel |
| Obsidian | Give light text and icons a dark backdrop |
| Frosted | Soften a busy background |

Start with a finish and adjust blur, thickness, tint and brightness. Save the result as a preset and star it to apply it from the PowerPoint ribbon.

## <img src="assets/readme/en/sections/first-glass-banner.svg" width="100%" alt="Make your first glass shape" />

1. [Download the Mac ZIP](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip), extract it and run `Install.command`. Open `LiquidSlide-Mac.pptx` from the extracted folder and choose **LiquidSlide → Open studio**.
2. Select a single fillable shape or freeform and click a material to apply it immediately. If the studio is disconnected, choose **Home → Connect LiquidSlide**.
3. Preview adjustments with the sliders, then click **Apply effect**. After moving a shape or changing the background, apply the effect again or refresh multiple glass shapes from the studio menu.

## <img src="assets/readme/en/sections/mechanism-banner.svg" width="100%" alt="How it works" />

LiquidSlide reads the outline and the scene underneath the shape locally. WebGPU renders refraction and highlights, then the add-in writes the image back as the original shape’s picture fill. **The fill is static.** It keeps its original appearance until you refresh it.

[SwiftUI studio](macos/companion/) · [PowerPoint integration](src/mac/) · [Ribbon and VBA](macos/native/) · [Renderer](src/rendering/)

## <img src="assets/readme/en/sections/source-banner.svg" width="100%" alt="Run from source" />

To build from source, use macOS 26 or later, Xcode with the macOS 26 SDK or newer, and desktop PowerPoint. We recommend Node.js 22.12 or later.

```sh
git clone https://github.com/ZiChen-Whisper/LiquidSlide.git
cd LiquidSlide
npm ci
npm run package:mac
```

Unzip `release-output/LiquidSlide-Mac-1.1.0.zip` and run `Install.command` from the extracted folder. See the [Mac guide](docs/MAC.md#installation-and-use-in-english) for the local certificate, macros, automation permissions and removal. The [Mac 1.1.0 source snapshot](https://github.com/ZiChen-Whisper/LiquidSlide/tree/50ff7ceea52f9847ec45fc35c273a0bc11918537) contains the code for build 195.

Run `npm run typecheck`, `npm run lint` and `npm test` to check changes. The [build notes](docs/RELEASING.md) also cover the archived Windows version.

## <img src="assets/readme/en/sections/license-banner.svg" width="100%" alt="Open source and credits" />

LiquidSlide is available under the [MIT License](LICENSE). Its renderer builds on Andrew Prifer’s [Liquid DOM](https://github.com/AndrewPrifer/liquid-dom) with [extensions for shape outlines](vendor/liquid-dom/). See [third-party notices](THIRD_PARTY_NOTICES.md) and [preview artwork credits](docs/PREVIEW-ARTWORK.md).

To [report a Mac issue](https://github.com/ZiChen-Whisper/LiquidSlide/issues), include your macOS and PowerPoint versions, shape type and steps to reproduce it. Please leave personal information and confidential slides out of issue reports.
