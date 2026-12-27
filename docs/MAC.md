# LiquidSlide for Mac 1.1.0

[English](#installation-and-use-in-english) · [项目首页](https://github.com/ZiChen-Whisper/LiquidSlide)

**Mac 1.1.0（构建 195）**　[下载安装包](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip) · [下载校验文件](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip.sha256) · [对应源码](https://github.com/ZiChen-Whisper/LiquidSlide/tree/50ff7ceea52f9847ec45fc35c273a0bc11918537)

## 下载与准备

- 需要 macOS 26 或更高版本、Node.js 20 或更高版本，以及支持 PowerPointApi 1.8、SharedRuntime 1.1 和 WebGPU 的桌面版 PowerPoint。安装已打包的版本无需 Xcode。
- 下载 `LiquidSlide-Mac-1.1.0.zip` 并解压。发布页底部的 **Source code** 是 Windows 历史源码，请选择上方的 Mac ZIP。
- 工作台使用本地签名，未经 Apple 公证。macOS 可能限制首次打开。也可以按下方说明在本机从源码构建。

如需验证文件，请将 ZIP 和校验文件放在同一个目录，在该目录中运行 `shasum -a 256 -c LiquidSlide-Mac-1.1.0.zip.sha256`。

## 安装和首次打开

1. 在解压后的 `LiquidSlide-Mac` 目录中双击 `Install.command`。安装使用当前用户的登录钥匙串，首次会要求用触控 ID 或系统密码批准 localhost 的 HTTPS 证书。
2. PowerPoint 首次加载随包的 LiquidSlideNative.ppam 时，请为该加载项选择“启用宏”。安装还可能提示允许本地服务控制 PowerPoint。
3. 打开随包提供的 LiquidSlide-Mac.pptx。它包含四种材质的实机样例，也能用于首次加载插件。进入顶部的 **LiquidSlide** 选项卡，点击 **打开工作台**。在 macOS 26 及以上，工作台会尝试把当前 PowerPoint 编辑窗口排在左侧，面板停靠在右侧。
4. 在自己的文稿中单选一个图形。点击功能区或工作台中的材质会立即应用。拖动参数可以预览，点击 **应用效果** 后才会写入幻灯片。第一次从尚未连接的文稿使用功能区时，可允许 LiquidSlide 使用 macOS 辅助功能，以后自动连接并继续刚才的命令。也可以手动点击 **开始 → 连接 LiquidSlide**。

升级默认复用已安装服务的 Node，避免 macOS 把它当作新的进程重新询问数据访问权限。安装脚本会查找 PATH、Homebrew、/usr/local 和本机 ChatGPT 应用内的 Node，也可以通过 LIQUIDSLIDE_NODE 指定可执行文件。已在 Apple Silicon Mac 的 PowerPoint 16.98 上实测。Office.js 从微软 CDN 加载，首次打开需要联网。幻灯片图像在本机处理。

## 并排工作台

在功能区点击 **偏好设置** 或 **关于** 会打开同一设置窗口的对应标签。点 **快捷预设** 可展开预设列表。点击预设名称或画笔，材质会立即应用到所选图形。

点击 **高级设置** 即可查看全部高级参数。预览和图层名固定在顶部，沿用首页的缩放和对比状态。右上角可重置全部参数或收起预览。点标题左侧的圆形返回按钮即可回到原滚动位置。点击顶栏中的材质缩略图可直接回到大预览。

在材质区点 **保存预设**，在按钮下方输入名称和可选描述，点 **保存**。保存预设不会改动幻灯片。点 **我的预设** 展开列表。超过四个预设时可直接输入名称或描述搜索。列表用圆形缩略图，详情用统一的圆角矩形预览。进入详情后，**应用到图形** 只改当前图形，**保存预设更改** 才会更新预设。

Mac 工作台的预览、参数、个人预设与偏好设置使用 SwiftUI，工作台与弹出面板的操作按钮采用原生 Liquid Glass，底部操作栏使用独立的玻璃背板，状态说明可选择、复制或悬停查看全文。WebGPU 在后台为预览和幻灯片生成玻璃图像。

工作台顶部的文稿栏左侧显示连接状态，右侧显示文件名。向下滚动时文件栏随内容收起。回到顶部，点文件名或 **选择 PowerPoint 窗口** 即可切换或重新连接。每次展开系统菜单时自动读取当前窗口列表。若出现自动化权限提示，请在 **系统设置 → 隐私与安全性 → 自动化** 中允许对应的本地服务控制 PowerPoint。重新连接后请核对预览旁的图形名称。

屏幕空间、全屏模式或窗口管理限制可能影响自动并排。文稿里的玻璃由原有渲染器生成，保存和分享后也能显示。

## 在 Mac 上使用

- 单选一个独立的自选图形或自由曲线。面板支持四种材质、参数调整、本机预设、中英文和外观设置。参数随原图形保存。
- 单选一个可填充的图形后，**真实预览** 可以切换到幻灯片背景。没有有效选区时，开关变灰，预览使用蓝紫色示例背景。
- 点预览右下角的 **100%** 展开滑杆，可在 100% 到 500% 之间调节。100% 表示按比例铺满预览框，边缘可能被裁切。指针停在预览上时，按 **⌘+** 或 **⌘−** 缩放，按 **⌘0** 或双击画面复位。也可以双指捏合，放大后拖动画面查看细节。
- 调整参数后，点预览左下角的 **左右对比** 图标，左右拖动分界线进行比较。左侧是调整前，右侧是调整后，再次点击图标退出。首次调整尚未应用玻璃的形状时，左侧使用初始材质参数。点参数旁的差值只还原这一项。
- 点击 **玻璃颜色**，可拖动连续色谱，或在 HEX 和 RGB 中任选一栏输入，另一栏会同步更新。HEX 支持带或不带 # 的 3 位或 6 位颜色值。RGB 支持粘贴整组数值，如 `rgb(146, 208, 80)`、`（146，208，80）` 或 `146 208 80`。点 **取色器** 可在屏幕上取色。按 Esc 可取消取色。染色强度为零时，先启用染色才能看到颜色。
- 点击工作台顶部的文件名可选窗口。当前连接的文稿旁有勾选标记。用方向键移动、回车确认、Esc 取消。切换文稿后，未应用的参数暂存在本次会话中，退出会清除。另存为时请确认新窗口。
- 移动图形或改变背景后请重新应用。工作台在会话中检测到几何或下方图层变化时会提示 **更新折射**。从标题栏 **LiquidSlide → 批量刷新玻璃** 选择范围并扫描，确认数量后才开始。按每个玻璃图形已保存的材质参数重新计算折射。刷新期间会切换选区，停止后保留已完成的更改。升级前已打开的文稿如果缺少扫描命令，工作台会通过当前 PowerPoint 窗口逐个检查图片填充图形。兼容扫描时请保持该文稿处于活动状态，结束后会尝试恢复原选区。
- 从标题栏 **LiquidSlide** 可导入或导出个人预设，导入前可对同名项选择跳过、另存或替换。可在同一会话撤销上次导入。详情中可另存副本。通过 **性能与诊断** 可复制不含文稿、图形名与路径的诊断摘要。
- 真实预览会导出当前页的独立副本，在副本中移除目标及上方图层，再用 macOS 快速查看生成背景图。编辑文稿的页数、选区和撤销历史保持原样。复杂图表的预览取决于系统的 Office 文件渲染支持。
- 点工作台底栏的 **加阴影** 或 **去框线** 可直接修改选中图形。阴影保存为可继续编辑的 PowerPoint 外阴影，黑色、95% 透明、20 pt 模糊、102% 大小、零偏移。首次使用阴影时，macOS 可能询问是否允许本地服务控制 PowerPoint。
- 在 **我的预设** 中点星形按钮即可收藏。工作台首页显示最近使用的一行收藏，全部收藏可从功能区直接应用。取消收藏会保留预设。
- 标题栏右端依次为 **与 PowerPoint 并排** 和 **设置**。按 **⌘,** 打开设置。**通用** 可调整语言、外观和高级设置的预览展开状态。**预览** 中的 **快捷键缩放步长** 决定每次按键调整的幅度。将鼠标悬停在预览窗口上，按 ⌘+ 放大或 ⌘− 缩小，缩放比例每次增加或减少所选的百分点数。按 ⌘0 恢复到 100%。这里也可设置是否自动显示左右对比及其标签。**关于** 提供项目资源、许可证、版本说明和 GitHub 更新检查。按 **⌘R** 可手动刷新预览。点文稿名称可切换到其他 PowerPoint 窗口。
- 应用效果会将亮度写入原图形的 PowerPoint 图片校正属性。也可以选中图形，打开 **图片格式 → 更正** 调整亮度；面板会读回新值。

## 动画与辅助功能

对比手柄使用透明的原生液态玻璃。鼠标移到分界线上时手柄会放大，按下时略微收紧。快捷键缩放、复位和高级设置中的预览收放都有过渡动画，拖动和捏合时画面跟随手势。开启 macOS 的“减少动态效果”后，工作台会停用自定义位移动画。开启“降低透明度”或“增强对比度”后，手柄改用深色实底，方便看清箭头。

## 从源码构建

原生工作台需要 macOS 26 或更高版本。请准备包含 macOS 26 或更新 SDK 的 Xcode、Node.js（建议 22.12 或更高版本）和支持 PowerPointApi 1.8、SharedRuntime 1.1 与 WebGPU 的桌面版 PowerPoint。

```sh
git clone https://github.com/ZiChen-Whisper/LiquidSlide.git
cd LiquidSlide
npm ci
npm run package:mac
cd release-output
shasum -a 256 -c LiquidSlide-Mac-1.1.0.zip.sha256
```

构建完成后，解压 `LiquidSlide-Mac-1.1.0.zip`，按照上方的安装步骤操作。请使用包内已与该版加载项关联的示例文稿。

## 开发与调试

仅编译网页部分可运行 `npm run build:mac`。在本机调试时也可从仓库根目录运行 `npm run install:mac`，它会重建网页、安装并重启本地服务，还会关闭旧工作台。请先保存未应用的调整。安装后可在自己的文稿中点击 **开始 → 连接 LiquidSlide**。根目录的 `npm start` 只用于历史 Windows 版。

正常构建使用随源码提供的 `macos/native/LiquidSlideNative.ppam`。如果更改了 VBA 源码，按[构建文档](https://github.com/ZiChen-Whisper/LiquidSlide/blob/master/docs/RELEASING.md)重新生成该文件后再打包。

## 签名与对外分发

默认打包使用本机 ad-hoc 签名，适合本机安装。制作面向其他用户的公证版本时，构建机需具备 Developer ID Application 证书和已配置的 notarytool 钥匙串凭据。设置 LIQUIDSLIDE_SIGN_IDENTITY 与 LIQUIDSLIDE_NOTARY_PROFILE 后运行 npm run package:mac，脚本会签名、等待苹果公证、装订票据并验证工作台后生成 ZIP。PowerPoint 的加载项与宏仍使用上文的安装流程。

## 本机服务与卸载

安装脚本通过当前用户的 LaunchAgent 启动本机 HTTPS 服务，监听 127.0.0.1:39831，登录后会自动启动。文件位置如下。

- 面板、服务日志和 TLS 密钥位于 ~/Library/Application Support/LiquidSlide。
- 语言、主题和固定预设的副本保存在同一目录的 preferences.json。完整预设列表保存在加载项的本机 WebKit 存储。
- 服务配置位于 ~/Library/LaunchAgents/org.liquidslide.powerpoint.plist。
- 加载项清单位于 ~/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef/LiquidSlide.xml。

双击同一安装包中的 Uninstall.command 可移除加载项、本地服务和本产品的证书。证书有效期一年，到期前后可重新运行 Install.command。安装目录或 Node 路径改变时也可重新运行安装程序。

## Installation and use in English

**Mac 1.1.0 (build 195)** · [Download the ZIP](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip) · [SHA-256](https://github.com/ZiChen-Whisper/LiquidSlide/releases/download/v1.1.0/LiquidSlide-Mac-1.1.0.zip.sha256) · [Source snapshot](https://github.com/ZiChen-Whisper/LiquidSlide/tree/50ff7ceea52f9847ec45fc35c273a0bc11918537)

Use macOS 26 or later, Node.js 20 or later and desktop PowerPoint with PowerPointApi 1.8, SharedRuntime 1.1 and WebGPU support. Installing the ZIP does not require Xcode. The app uses an ad hoc signature and has not been notarized by Apple. macOS may block the first launch.

Download and extract `LiquidSlide-Mac-1.1.0.zip`. GitHub’s automatic **Source code** archives on this release contain the Windows source. To verify the Mac ZIP, save the checksum file alongside it and run `shasum -a 256 -c LiquidSlide-Mac-1.1.0.zip.sha256` in that folder.

### Install and connect

1. Run `Install.command` in the extracted folder. The installer registers a local HTTPS service and may ask you to approve its localhost certificate. Office.js loads from Microsoft’s CDN, so the first launch requires internet access.
2. Review the bundled PowerPoint add-in before enabling macros for `LiquidSlideNative.ppam`. If prompted, allow the local service to control PowerPoint in **System Settings → Privacy & Security → Automation**.
3. Open the packaged `LiquidSlide-Mac.pptx` and choose **LiquidSlide → 打开工作台**. Switch to English under **偏好设置 → 语言**. In another presentation, choose **Home → Connect LiquidSlide** or allow Accessibility access for automatic connection.

### Edit a shape

Select a fillable shape or freeform. Clicking a material applies it immediately. Changes made with the sliders stay in preview until you choose **Apply effect**. Save a preset to reuse the settings, or star it to add a shortcut to the ribbon.

Choose the filename at the top of the studio to switch presentations. Turn on **Real preview** to see the current slide behind the shape. Click the percentage to open the zoom slider. Pinch or hover and use ⌘+ or ⌘− to zoom, drag to pan, and press ⌘0 to reset. After an adjustment, click the comparison icon and drag the divider. For tint, use the spectrum, enter HEX or RGB, or use the eyedropper.

The fill is static. After moving shapes or changing the background, reapply the effect or scan and refresh multiple glass shapes from the studio menu. Confirm the scope before refreshing. Stopping a refresh leaves completed changes in place.

### Uninstall

Run `Uninstall.command` from the extracted package to remove the add-in, its local service and its certificate. The service runs under the current user on `127.0.0.1:39831`. Its files and logs are under `~/Library/Application Support/LiquidSlide`.

### Build the Mac package

Use macOS 26 or later, Xcode with the macOS 26 SDK or newer, and desktop PowerPoint with PowerPointApi 1.8, SharedRuntime 1.1 and WebGPU support. We recommend Node.js 22.12 or later for development.

```sh
git clone https://github.com/ZiChen-Whisper/LiquidSlide.git
cd LiquidSlide
npm ci
npm run package:mac
cd release-output
shasum -a 256 -c LiquidSlide-Mac-1.1.0.zip.sha256
```

Extract the ZIP and follow the installation steps above. Use the sample presentation from the extracted folder.
