# LiquidSlide for Mac

## 安装和首次打开

1. 解压 LiquidSlide-Mac.zip，双击 Install.command。安装使用当前用户的登录钥匙串，首次会要求用触控 ID 或系统密码批准 localhost 的 HTTPS 证书。
2. PowerPoint 首次加载随包的 LiquidSlideNative.ppam 时，请为该加载项选择“启用宏”。安装还可能提示允许本地服务控制 PowerPoint。
3. 打开随包提供的 LiquidSlide-Mac.pptx。它包含四种材质的实机样例，也能用于首次加载插件。进入顶部的 **LiquidSlide** 选项卡，点击 **打开面板**。
4. 在自己的文稿中单选一个图形。点击功能区中的材质可以直接应用。也可以在面板选择材质，点击 **幻灯片背景** 预览背景，再点 **应用效果**。如果新文稿尚未显示选项卡，可从 **开始 → 加载项** 选择 LiquidSlide。PowerPoint 已经打开时，先保存工作，必要时退出并重新打开。

本地服务需要 Node.js 20 或更新版本。安装脚本会查找 PATH、Homebrew、/usr/local 和本机 ChatGPT 应用内的 Node，也可以通过 LIQUIDSLIDE_NODE 指定可执行文件。PowerPoint 需要支持 PowerPointApi 1.8 和 SharedRuntime 1.1，面板需要 WebGPU。已在 Apple Silicon Mac 的 PowerPoint 16.98 上实测。Office.js 从微软 CDN 加载，首次打开需要联网。幻灯片图像在本机处理。

## 在 Mac 上使用

- 单选一个独立的自选图形或自由曲线。面板支持四种材质、参数调整、本机预设、中英文和外观设置。参数随原图形保存。
- 圆形、矩形、圆角矩形可使用真实预览。其他轮廓可直接应用。移动图形或改变背景后重新应用，更新写入的静态图片。
- 真实预览会导出当前页的独立副本，在副本中移除目标及上方图层，再用 macOS 快速查看生成背景图。编辑文稿的页数、选区和撤销历史保持原样。复杂图表的预览取决于系统的 Office 文件渲染支持。
- **添加阴影 / 去除框线** 可以从面板或功能区直接使用。阴影保存为可继续编辑的 PowerPoint 外阴影，黑色、95% 透明、20 pt 模糊、102% 大小、零偏移。首次使用阴影时，macOS 可能询问是否允许本地服务控制 PowerPoint。
- **我的预设 → 预设详情 → 在顶部菜单栏显示快捷按钮**。保存后，在 **开始 → LiquidSlide** 即可看到按名称显示的按钮。改名、调整顺序和取消固定会在当前窗口刷新。每份新文稿首次使用时，先打开 LiquidSlide 面板一次，再点击命名按钮；也可以直接使用 LiquidSlide 选项卡的快捷预设入口。
- **偏好设置** 提供中英文和浅色、深色、自动外观。**关于** 提供项目资源、许可证、版本说明和 GitHub 更新检查。两个页面都可以从功能区或面板打开。
- 应用效果会将亮度写入原图形的 PowerPoint 图片校正属性。也可以选中图形，打开 **图片格式 → 更正** 调整亮度；面板会读回新值。

## 从源码构建

在项目目录运行以下命令。Windows 的 npm start 仍使用 COM 加载项构建流程。

```sh
npm ci
npm run install:mac
npm run package:mac
```

打包输出位于 release-output/LiquidSlide-Mac.zip。只构建前端可以使用 npm run build:mac。

## 本机服务与卸载

安装脚本通过当前用户的 LaunchAgent 启动本机 HTTPS 服务，监听 127.0.0.1:39831，登录后会自动启动。文件位置如下。

- 面板、服务日志和 TLS 密钥位于 ~/Library/Application Support/LiquidSlide。
- 语言、主题和固定预设的副本保存在同一目录的 preferences.json。完整预设列表保存在加载项的本机 WebKit 存储。
- 服务配置位于 ~/Library/LaunchAgents/org.liquidslide.powerpoint.plist。
- 加载项清单位于 ~/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef/LiquidSlide.xml。

双击同一安装包中的 Uninstall.command 可移除加载项、本地服务和本产品的证书。证书有效期一年，到期前后可重新运行 Install.command。安装目录或 Node 路径改变时也可重新运行安装程序。


## Installation and use in English

Unzip the Mac package and run Install.command. Approve the localhost certificate if prompted. Open LiquidSlide-Mac.pptx and choose **LiquidSlide → 打开面板**. Open **偏好设置 → 语言 → English** to use the English interface. When prompted, enable the bundled LiquidSlideNative.ppam companion.

Select one fillable shape, choose a material and apply. In **My presets**, save the current material, open its details and enable the ribbon shortcut. Pinned presets are immediately available through the shortcut picker. Open the panel once in each new document. Named buttons on the Home tab refresh when you rename, reorder or unpin a preset. Picture Format → Corrections can edit the applied brightness. Real preview renders a detached slide snapshot with macOS Quick Look. **Add shadow** writes an editable native shadow and may request macOS Automation access on first use. **About** contains resource links, release notes and an update check. The full open-source licenses are included in the package.

The installer requires Node.js 20+, desktop PowerPoint with PowerPointApi 1.8 and SharedRuntime 1.1, and WebGPU. First use requires network access to Microsoft's Office.js CDN. Slide images are processed locally. Run Uninstall.command to remove the service, sideload manifest and local certificate.
