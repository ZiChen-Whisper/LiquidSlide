# PowerPoint 图形实时渲染调研

调研日期：2026-09-26。范围：阅读当前源码和官方接口资料；未运行 PowerPoint、未采集性能、未修改产品渲染器。下文帧率与延迟数值是 **PoC 验收目标，不是已测结果**。

## 判断与推荐

真正连续预览需要把“显示 GPU 结果”与“生成 PNG 并写入 PPT”分开。优先验证 **缓存背景纹理 → GPU canvas 直接显示 → 用户确认后单次导出/应用**。它最容易改善面板参数调整，且当前已经具备 WebGPU。若要求是在 PowerPoint 幻灯片编辑区原位连续看到效果，应单独验证 **自有透明窗口 + D3D11/DirectComposition**，不能把面板 60 fps 宣称为编辑区实时渲染。

透明覆盖层是屏幕上的预览，不是 PowerPoint 图形的新填充类型。保存、打印、导出和放映仍须明确静态应用，或另建放映渲染产品；本调研不建议注入/挂钩 PowerPoint 内部渲染器。官方公开接口没有在任意现有 Shape 上注册用户 GPU shader 的入口；这是所查接口范围内的判断，而非证明所有内部实现都不存在该能力。

## 当前路径与可核对代码

| 环节 | 源码锚点 | 对实时预览的影响 |
| --- | --- | --- |
| 背景生成 | [PowerPointBridge.cs:278](D:/LiquidSlide/src/LiquidSlide.ComAddin/PowerPointBridge.cs:278) | 隐藏目标及上方图形，2560 宽 Slide.Export、文件读取、Base64；finally 恢复可见性和选区。是宿主事务，不能每帧执行。 |
| 填充提交 | [PowerPointBridge.cs:319](D:/LiquidSlide/src/LiquidSlide.ComAddin/PowerPointBridge.cs:319) | PNG 写临时文件后 Fill.UserPicture，写材质标签；结果是静态图片。 |
| 离屏渲染 | [LiquidDomRenderer.ts:17](D:/LiquidSlide/src/rendering/LiquidDomRenderer.ts:17)、[LiquidDomRenderer.ts:149](D:/LiquidSlide/src/rendering/LiquidDomRenderer.ts:149) | GPU texture 回读 mapAsync → CPU 像素 → 2D canvas → 裁剪 → PNG；每次生成/销毁背景及输出纹理。GPU 快并不等于这一整条链快。 |
| 事务协调 | [RenderCoordinator.ts:29](D:/LiquidSlide/src/host/RenderCoordinator.ts:29) | run 先捕获背景，再检查缓存键和渲染，最后复核选区，显式 write 才提交。缓存命中也已付出捕获成本。 |
| 几何监听 | [LiquidSlideWindow.cs:38](D:/LiquidSlide/src/LiquidSlide.ComAddin/LiquidSlideWindow.cs:38)、[LiquidSlideWindow.cs:97](D:/LiquidSlide/src/LiquidSlide.ComAddin/LiquidSlideWindow.cs:97) | 250 ms 轮询、鼠标按下跳过、连续两次相同才发布；设计目的为停稳刷新，不能提供拖动连续几何。 |
| 可借鉴的 canvas 路径 | [LiquidGlassUi.tsx:236](D:/LiquidSlide/src/ui/LiquidGlassUi.tsx:236)、[LiquidGlassUi.tsx:274](D:/LiquidSlide/src/ui/LiquidGlassUi.tsx:274) | 已使用 getCurrentTexture 和 requestAnimationFrame，最多两帧在途。该文件的界面材质循环不等于 PPT 形状实时预览，需确认实际挂载和数据链。 |
| 自定义轮廓 | [PowerPointBridge.cs:152](D:/LiquidSlide/src/LiquidSlide.ComAddin/PowerPointBridge.cs:152) | ExportMask 使用临时轮廓；不应在每帧或鼠标按下时重跑。 |

现有 renderMilliseconds 从 renderInternal 起算，包含初始化/解码/回读等，但不包含之前的 COM 背景捕获和之后的 ApplyFill，不能当作完整交互延迟。上述代码检查只揭示成本结构，没有测量证明哪一步在本机占主要时间。

## 路线比较

| 方案 | 面板连续预览 | 编辑区原位连续预览 | 核心限制 / 建议 |
| --- | --- | --- | --- |
| 缓存背景 + WebGPU canvas | 可行性高，需实测 | 本身不能 | 第一优先。避免每帧回读和 PNG；参数只更新 uniforms/scene，背景和距离场按失效条件更新。 |
| 缓存背景 + WebGL2 canvas | 可作为独立回退 | 本身不能 | 需另写着色器/管线，不能假设 WebGpuGlassCore 可直接复用；非零成本回退。 |
| D3D11 + DirectComposition 自有覆盖窗口 | 可 | 原位显示可探索 | 更复杂，但 GPU 留在原生；不能进入 PPT 内部 Shape z-order。先证明坐标、输入与遮挡，再移植玻璃 shader。 |
| WPF ShaderEffect | 可 | 同样需要覆盖窗口 | 单像素 shader 模型适合简单折射/模糊；不能自动重用现有 WebGPU 多阶段渲染和自定义距离场。PS 3.0 及渲染能力需检测；不是避开窗口同步难题的捷径。 |
| Windows Graphics Capture | 背景来源候选 | 背景来源候选 | 捕获最终窗口像素，不是“目标下方图层”。不能直接解决背景语义。 |
| COM 持续 UserPicture / 替换图片 | 每帧提交不推荐 | 更新静态图形 | 编码、文件、COM 与宿主重绘仍存在；会制造宿主编辑副作用，没有官方帧率保证。 |
| Office.js / content add-in | canvas 可显示 | 受 add-in 容器边界约束 | 不是任意 Shape shader；迁移也不能自动得到原位预览，Office 2019 不应作为现代 shape API 的可靠基线。 |

直接 canvas 的官方依据：[WebGPU canvas 配置与当前纹理](https://gpuweb.github.io/gpuweb/explainer/#canvas-configuration)、[GPUCanvasContext](https://gpuweb.github.io/types/interfaces/GPUCanvasContext)。将输出渲染到当前 canvas texture 或中间纹理后 GPU 合成；优选显示格式可能不同于当前 rgba8unorm，须核验 core 管线格式、透明 alpha 和裁剪，不应机械替换一个参数。

COM 的官方依据：[FillFormat.UserPicture](https://learn.microsoft.com/en-us/office/vba/api/powerpoint.fillformat.userpicture) 接收图片文件；[Slide.Export](https://learn.microsoft.com/en-us/office/vba/api/powerpoint.slide.export) 是文件导出接口。这些资料没有承诺逐帧 shader 或视频纹理填充。

WPF 的官方依据：[ShaderEffect](https://learn.microsoft.com/en-us/dotnet/api/system.windows.media.effects.shadereffect)。它可运行自定义像素效果，但不提供 PowerPoint 内部背景/图形树。

## 背景缓存必须先定义正确性

缓存应至少绑定演示文稿会话、slide ID、目标 ID、下方图层版本、幻灯片尺寸、捕获分辨率与轮廓版本。材质参数变化不使背景失效；目标移动可以在缓存整张幻灯片中重新取样，不能只缓存目标旧位置的一小块。目标层级变化、下方内容编辑、母版/主题/背景变化必须使缓存失效。COM 当前几何 fingerprint 不覆盖任意背景文字编辑；无完整可靠事件时提供明确的“刷新背景”和缓存状态，不能称实时背景。

首帧背景可在进入预览并且鼠标释放后获得；当前 CaptureBackground 会临时修改 Visible 和 Selection，因此即使不修改几何，也不能在拖动期间调用。更严格的无文档副作用方案是副本幻灯片/演示文稿生成背景，但须验证母版、字体、媒体、未保存内容与复制成本；不预设副本一定保真。

## 编辑区覆盖层的难点

DirectComposition 合成的是应用拥有窗口的 visual tree，并不授予操作第三方窗口内部绘制树的能力。应创建自己拥有的透明 HWND，以自有 D3D swap chain 输出，按 PowerPoint 前台/窗口归属同步；不依赖 PowerPoint 未公开子窗口结构作为长期接口。[官方架构说明](https://learn.microsoft.com/en-us/windows/win32/directcomp/architecture-and-components)

1. **位置和 DPI**：PPT 的 point、Win32 屏幕物理像素、WebView CSS 像素不是同一单位。用 [PointsToScreenPixelsX](https://learn.microsoft.com/en-us/office/vba/api/powerpoint.documentwindow.pointstoscreenpixelsx) 及 Y 做映射起点，并校验滚动、缩放、编辑区边距；跨屏 DPI 变更需重新映射。不能仅用 96/72 或 Zoom 相乘。
2. **旋转和轮廓**：以形状中心构建旋转矩阵；裁剪到轮廓、再裁剪到可见幻灯片区域。阴影/折射采样需要 padding；不得把旋转包围盒当实际形状边界。
3. **层级**：顶层 overlay 默认盖住所有 PPT 图形，还可能遮住选中边框和缩放手柄。要与 PPT z-order 一致，需上方形状的遮挡 mask 或重建合成；文字、半透明图层、组、SmartArt、视频的 mask 很难保真。初期 PoC 可限定“顶层、无文字单一矩形”，但该限定不是完整产品通过。
4. **原形状仍存在**：overlay 下面的旧图片填充会露边或与半透明玻璃重复合成。不能偷偷通过拖动时隐藏目标解决；必须在 PoC 中明确展示是否存在该问题，并选择限定场景或另行设计非破坏背景合成。
5. **拖动数据**：当前 watcher 故意不在拖动时读几何。提高轮询频率可能遇到 COM busy，PPT 可能只在释放时给出最终几何，必须实测。鼠标位移推算只适用于简化平移，不能等同于 PPT 吸附、缩放和旋转真值。禁止从 overlay 抢走输入并修改所选图形几何。
6. **输入/生命周期**：验证 hit-test 穿透、焦点、右键、键盘和手柄；离开所属窗口、切页、最小化、关闭、进入放映、设备丢失即隐藏/暂停/释放。多窗口绑定不可串到另一个演示文稿。只裁剪幻灯片区域，不能挡 Ribbon/面板/对话框。

## Windows Graphics Capture 与反馈环

[Windows Graphics Capture 官方流程](https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture) 给出窗口/显示器帧、D3D surface、帧时间和 resize/device-lost 处理。先检测 IsSupported；帧处理不要挤占 PPT STA/UI 线程，消费完 dispose，尺寸变化用 ContentSize 裁剪并 Recreate。HDR、跨 GPU 复制、RDP/最小化行为均须测试。Win32 按 HWND 创建捕获项的路径还须单独核验目标 Windows 版本，不能直接照搬带清单的 UWP 示例到 net48 COM DLL。

**捕获屏幕并非无损的下方图层背景**：截图包含目标原填充、上方对象、选框、鼠标或 UI。直接把它再作为折射输入会产生目标自身重影；如果还捕获自己的 overlay，会递归出现“玻璃中的玻璃”。

可以对自有顶层覆盖窗口尝试 [SetWindowDisplayAffinity / WDA_EXCLUDEFROMCAPTURE](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity)：只允许当前进程拥有的顶层窗口，Windows 10 2004 起支持该值，旧系统退化行为不同。它只能处理自身 overlay 是否被捕获，**不能消除 PPT 原目标或上方图形**；是否在选定 WGC 捕获路径有效须留存帧证据。捕获 PPT 窗口与捕获显示器也不能假设完全等价。

因此先用一次性的干净下方背景缓存；只有“实时背景编辑”成为必需功能且能解决目标/上层污染时再加入 WGC。不要每帧隐藏 overlay 或目标来拍照，这会闪烁并干扰编辑。若无法取得干净背景，冻结最近可信纹理并标记过期，比递归采样更可控。

## Office.js 与 Office 2019

[PowerPoint requirement sets 官方表](https://learn.microsoft.com/en-us/javascript/api/requirement-sets/powerpoint/powerpoint-api-requirement-sets) 中，shape 的移动/尺寸/格式在 1.4，选择在 1.6；这些不是 Office 2019 永久版的可靠基线，当前批量永久版表从 Office 2021/2024 列出支持。不得用 Microsoft 365 最近构建的 API 反推 Office 2019。需要逐项 isSetSupported 及实际 SKU/build 验证；Common API 支持也不等于现代 shape API 支持。

任务面板或 content add-in 的网页 canvas 能运行自己的渲染，但没有由此得到“将 shader 安装到现有 Shape 填充”的支持。Office.js 的截图/静态图片路径也没有绕开静态提交本质。现有 COM + 外置 WebView2 更适合作为 Office 2019 本机探索基础；WebGPU 可用性仍依赖 WebView2 runtime、GPU/驱动/策略，不能由 Office 版本单独保证。

## 有限 PoC 与验收门槛

不直接集成生产 renderer。按两道门推进，每道都独立报告失败：

**A：面板直接 GPU 预览。** 单一矩形/圆角矩形，静态干净背景和缓存 contour，持续改折射/模糊/染色。只保留最新参数，最多 1–2 帧在途；复用纹理、减少 scene 重建，预览帧不得 mapAsync/toDataURL/磁盘/COM 导出。canvas 尺寸按面板 DPR，应用时才用最终 outputScale。先隔离性能瓶颈，再检查图片输出与预览视觉一致性。

**B：编辑区覆盖定位。** 最初用彩色轮廓覆盖而非移植完整玻璃；仅顶层形状、固定背景。实际 PPT 拖动若无法持续获取准确几何，立即判定原位拖动预览门槛失败。验证通过后才尝试 D3D11 shader。此阶段绝不修改所选形状 Left/Top/Width/Height/Rotation，不在拖动期间 Export、Visible/Select 或 ApplyFill。

| 项目 | 验收目标与记录方式 |
| --- | --- |
| 帧预算 | 60 fps 档 16.67 ms/帧；30 fps 档 33.33 ms/帧。记录 CPU 提交、GPU 时间（timestamp query 支持时）、呈现帧间隔 p50/p95/p99 和掉帧；rAF 调用频率不能充当实际呈现帧率。 |
| 连续性 | 固定测试机器/屏幕刷新率，暖机后每场景连续 60 秒、3 次。目标 60 档呈现间隔 p95 ≤ 20 ms，30 档 ≤ 40 ms；长帧 > 50 ms 数量单列，不能用平均值掩盖卡顿。 |
| 操作到显示 | 面板参数输入到显示：60 档 p95 ≤ 50 ms，30 档 ≤ 100 ms，作为目标；使用录屏/高速摄影或可靠呈现观测记录。仅“submit 完成”不能证明屏幕已经显示。拖动端到端另测，不能借用参数延迟。 |
| 首帧与提交 | 分别测 inspect、mask、背景捕获、解码/上传、首帧、GPU/readback、PNG encode、桥消息、ApplyFill、PPT 可见重绘的时间；报告冷/暖 p50/p95。首次捕获和单次应用不必进帧预算，但不能隐藏其等待时间。 |
| 几何 | 100/150/200% DPI，至少两档缩放、滚动、跨屏、多窗口，0/45/90°旋转，拖动/缩放；overlay 与目标误差目标 ≤ 2 物理像素，超差隐藏并报告。 |
| 无副作用 | 拖动前后比较目标几何/填充/标签/层级、选区、脏状态、撤销行为；必须没有 preview 引起的文档修改。验证后台图层可见性、选择没有被捕获动作改变。 |
| 背景语义 | 目标下方文字、上方遮挡、半透明层、目标已有旧填充分别测试；明确支持/不支持。WGC 使用帧截图证明无自反馈、无 UI 污染，未通过则停用该来源。 |
| 生命周期 | 切页、切窗口、关面板、关闭 PPT、最小化、设备丢失；无悬浮残留、无持续 GPU 活动、无错窗口写入。 |
| 静态结果 | 仅明确应用时写入；与预览对比并测试保存重开、PPT 导出/打印。覆盖预览不会自动进入这些输出。 |

测试必须记录 Office 2019/Microsoft 365 各自 SKU、build、32/64 位、Windows build、WebView2 runtime、GPU/驱动、DPI、缩放、幻灯片尺寸和形状数量。Office 2019 验收不能由现代 Office 测试替代。unsupported/device lost 时提供静态预览路径，不强行继续提交失效帧。

## 尚未解决的风险与停止条件

- 没有本机端到端性能数据，当前最慢环节与 30/60 fps 均 **NOT VERIFIED**。
- PowerPoint 拖动过程中可取得的 COM 几何粒度/时机 **NOT VERIFIED**；若只能获得释放后位置，B 不满足用户的真正拖动实时要求。
- 顶层覆盖如何保留上方对象、文字、选框与原填充的正确合成 **NOT VERIFIED**。PoC 限定场景通过不能升级为任意图形支持。
- Windows/Office 2019 兼容、截图排除、捕获延迟和跨 GPU 成本 **NOT VERIFIED**。
- 推荐先验证 A 的“显示链不再经过 PNG/COM”；若用户核心验收为编辑区实时，A 只是基础设施验证，必须继续 B 的坐标与几何门。B 门失败时应如实说明公开接口限制，不能用停稳刷新冒充实时。
