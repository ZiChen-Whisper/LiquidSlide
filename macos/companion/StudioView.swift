import SwiftUI

private typealias Payload = [String: Any]

private struct StudioGroup: Identifiable {
  let id, title: String
  let items: [StudioParameter]
  init?(_ row: Payload) {
    guard let title = row["title"] as? String else { return nil }
    id = row["id"] as? String ?? title; self.title = title
    items = (row["parameters"] as? [Payload] ?? []).compactMap(StudioParameter.init)
  }
}

private let samples: [String: NSImage] = Dictionary(uniqueKeysWithValues:
  ["clear", "white", "black", "frost"].compactMap { key in
    guard let url = Bundle.main.url(forResource: key, withExtension: "webp"),
          let image = NSImage(contentsOf: url) else { return nil }
    return (key, image)
  }
)

struct StudioBarSurface<S: Shape>: ViewModifier {
  let shape: S
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

  func body(content: Content) -> some View {
    content.background {
      if reduceTransparency {
        shape.fill(Color(nsColor: .windowBackgroundColor))
          .overlay { shape.stroke(.secondary.opacity(0.3), lineWidth: 1) }
      } else {
        Color.clear.glassEffect(.regular, in: shape)
      }
    }
  }
}

struct StudioView: View {
  @ObservedObject var model: StudioModel
  @StudioState private var advanced = false
  @AppStorage("preview.expanded") private var largePreview = true
  @AppStorage("preview.automaticComparison") private var automaticComparison = false
  @StudioState private var previewState = StudioPreviewState()
  @StudioState private var libraryAnchor = StudioAnchor()
  @StudioState private var libraryPlacement = LibraryPlacement()
  @StudioState private var resetSnapshot: Payload?
  @StudioState private var presetsOpen = false
  @StudioState private var saveOpen = false
  @StudioState private var topFade: CGFloat = 0
  @StudioState private var previewAboveViewport = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  private var motion: Animation? { StudioMotion.navigation.animation(reduced: reduceMotion) }
  private var settings: Payload { model.state["settings"] as? Payload ?? [:] }
  private var defaults: Payload { model.state["defaults"] as? Payload ?? [:] }
  private var selected: Payload? { model.state["selectedShape"] as? Payload }
  private var previewIdentity: [String?] {
    [model.documentKey, selected?["presentationId"] as? String, selected?["slideId"] as? String, selected?["id"] as? String]
  }
  private var prefs: Payload { model.state["preferences"] as? Payload ?? [:] }
  private var english: Bool { prefs["language"] as? String == "en" }
  private var isReal: Bool { model.state["real"] as? Bool == true }
  private var available: Bool { model.state["available"] as? Bool == true }
  private var busy: Bool { model.state["busy"] as? Bool == true }
  private var groups: [StudioGroup] { (model.state["groups"] as? [Payload] ?? []).compactMap(StudioGroup.init) }

  private let inset: CGFloat = 16
  private var accent: Color {
    scheme == .dark ? Color(red: 0.69, green: 0.65, blue: 1) : Color(red: 0.31, green: 0.28, blue: 0.77)
  }
  private func tr(_ zh: String, _ en: String) -> String { english ? en : zh }
  private func set(_ key: String, _ value: Any) { resetSnapshot = nil; model.send("set", ["key": key, "value": value]) }
  private var requestedSheet: Int { model.state["preferencesRequest"] as? Int ?? 0 }
  private var preferredScheme: ColorScheme? {
    switch prefs["theme"] as? String { case "light": .light; case "dark": .dark; default: nil }
  }
  var body: some View {
    GeometryReader { size in
      let compact = size.size.height < 540
      let width = max(1, size.size.width - 2 * inset)
      let ratio = model.preview.map { $0.size.width / max($0.size.height, 1) } ?? (480 / 315.333)
      let previewHeight = PreviewTransform.height(width: width, ratio: ratio, available: size.size.height)
      ScrollViewReader { proxy in
        ZStack {
          ScrollView {
            VStack(alignment: .leading, spacing: 18) {
              StudioDocumentPicker(model: model)
                .padding(.top, 5)
                .padding(.bottom, -5)
                .id("editorTop")
              preview(height: previewHeight)
                .disabled(model.offline)
                .onGeometryChange(for: Bool.self, of: {
                  $0.frame(in: .named("studioViewport")).maxY <= 0
                }) { previewAboveViewport = $0 }
              if !groups.isEmpty {
                Group {
                  materials(wide: size.size.width >= 640).id("materials")
                  Divider()
                  quickControls
                  Divider()
                  Button {
                    withAnimation(motion) { advanced = true }
                  } label: {
                    HStack {
                      sectionTitle(tr("高级设置", "Advanced settings"))
                      Spacer()
                      StudioGlyph("chevron-right", size: 16).foregroundStyle(.secondary)
                    }.frame(minHeight: 28).contentShape(Rectangle())
                  }
                  .buttonStyle(.plain).disabled(busy)
                }.disabled(model.offline)
              }
            }
            .padding(.horizontal, inset).padding(.bottom, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background { StudioScrollBlur(height: max(10, size.safeAreaInsets.top), strength: topFade) }
          }
          .onScrollGeometryChange(for: CGFloat.self) {
            min(1, max(0, ($0.contentOffset.y + $0.contentInsets.top) / 20))
          } action: { _, value in
            topFade = value
          }
          .scrollEdgeEffectHidden(true, for: .top)
          .mask {
            VStack(spacing: 0) {
              LinearGradient(colors: [.black.opacity(1 - topFade), .black], startPoint: .top, endPoint: .bottom)
                .frame(height: size.safeAreaInsets.top + 16)
              Rectangle()
            }.ignoresSafeArea(edges: .top)
          }
          .overlay(alignment: .top) {
            Color.clear.frame(height: 0)
              .modifier(StudioScrollHeader(titlebarHeight: size.safeAreaInsets.top))
              .allowsHitTesting(false).accessibilityHidden(true)
          }
          .opacity(advanced ? 0 : 1)
          .offset(x: advanced && !reduceMotion ? -16 : 0)
          .accessibilityHidden(advanced).allowsHitTesting(!advanced).disabled(advanced)
          if advanced {
            VStack(spacing: 0) {
              advancedNavigation(previewHeight: previewHeight)
              ScrollView {
                advancedControls.padding(.horizontal, inset).padding(.vertical, 12)
              }
              .scrollEdgeEffectHidden(true, for: .top)
              .mask {
                VStack(spacing: 0) {
                  LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: 10)
                  Rectangle()
                }
              }
            }
              .frame(maxWidth: .infinity, maxHeight: .infinity)
              .studioMotion(.disclosure, on: largePreview)
              .transition(reduceMotion ? .identity : .offset(x: 32).combined(with: .opacity))
          }
        }
        .scrollEdgeEffectHidden(true, for: .bottom)
        .onChange(of: !advanced && previewAboveViewport, initial: true) { _, visible in
          model.showTitlePreview = visible
        }
        .onChange(of: previewIdentity) { _, _ in
          resetSnapshot = nil
          previewState = StudioPreviewState(comparing: automaticComparison && model.state["pending"] as? Bool == true)
        }
        .onChange(of: model.state["pending"] as? Bool, initial: true) { _, pending in
          previewState.comparing = automaticComparison && pending == true
          previewState.split = 0.5
        }
        .onChange(of: automaticComparison) { _, auto in
          previewState.comparing = auto && model.state["pending"] as? Bool == true
        }
        .onChange(of: model.ribbonLibraryOpen) { _, open in
          if open { presetsOpen = false }
        }
        .onChange(of: model.returnToPreview) { _, _ in
          withAnimation(motion) {
            advanced = false
            proxy.scrollTo("editorTop", anchor: .top)
          }
        }
        .onChange(of: model.offline || model.showDocuments) { _, reveal in
          if reveal {
            withAnimation(motion) {
              advanced = false
              proxy.scrollTo("editorTop", anchor: .top)
            }
          }
        }
        .disabled(model.switchingTo != nil || model.batchRunning)
        .overlay(alignment: .topTrailing) {
          if let notice = model.dockNotice, advanced || topFade > 0 {
            Text(notice).font(.caption.weight(.medium)).padding(.horizontal, 10).padding(.vertical, 5)
              .background(.regularMaterial, in: Capsule()).shadow(color: .black.opacity(0.09), radius: 4, y: 2)
              .padding(.trailing, 12).padding(.top, 4).allowsHitTesting(false)
              .contentTransition(.opacity).transition(.opacity.combined(with: .offset(y: -4)))
          }
        }
        .studioMotion(on: model.dockNotice)
        .safeAreaInset(edge: .bottom, spacing: 0) {
          footer(compact: compact, narrow: size.size.width < 365)
            .disabled(model.switchingTo != nil || model.offline || model.batchRunning)
            .modifier(StudioBarSurface(shape: RoundedRectangle(cornerRadius: 17, style: .continuous)))
            .padding(.horizontal, 8).padding(.bottom, 8)
        }
      }
      .coordinateSpace(name: "studioViewport")
    }
    .background(Color(nsColor: .windowBackgroundColor).ignoresSafeArea())
    .preferredColorScheme(preferredScheme)
    .sheet(item: $model.tool) { tool in StudioToolsView(model:model, tool:tool).preferredColorScheme(preferredScheme) }
    .onChange(of: requestedSheet) { _, request in if request > 0 { model.present?(.preferences) } }
  }

  private func advancedNavigation(previewHeight: CGFloat) -> some View {
    let back = tr("返回工作台", "Back to studio")
    let toggle = largePreview ? tr("收起预览", "Collapse preview") : tr("展开预览", "Expand preview")
    return VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 7) {
        StudioBackButton(label: back, shortcut: KeyboardShortcut("[", modifiers: .command)) {
          withAnimation(motion) { advanced = false }
        }
        sectionTitle(tr("高级设置", "Advanced"))
        Spacer(minLength: 1)
        resetButton.disabled(busy || model.offline)
        Button { largePreview.toggle() } label: {
          StudioGlyph(largePreview ? "collapse-preview" : "expand-preview", size: 14)
            .frame(width: 22, height: 22)
            .contentTransition(.opacity)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle).buttonSizing(.flexible)
        .frame(width: 26, height: 26).accessibilityLabel(toggle).help(toggle)
      }
      StudioReveal(progress: largePreview ? 1 : 0) {
        preview(height: previewHeight).padding(.top, 14)
      }
      .clipped()
      .opacity(largePreview ? 1 : 0)
      .disabled(!largePreview || model.offline)
      .accessibilityHidden(!largePreview)
      .allowsHitTesting(largePreview)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, inset).padding(.top, 10).padding(.bottom, 12)
    .fixedSize(horizontal: false, vertical: true)
  }

  private func preview(height: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      let canPreview = selected != nil && available && model.state["canPreviewSlide"] as? Bool == true && !model.offline
      let hint = tr("请在 PowerPoint 中单选一个可填充的图形。", "Select one fillable shape in PowerPoint.")
      HStack(spacing: 6) {
        sectionTitle(tr("材质预览", "Preview")).fixedSize()
        Spacer(minLength: 0)
        if !canPreview {
          ViewThatFits(in: .horizontal) {
            Text(tr("请先选图形", "Select a shape")).fixedSize()
            Image(systemName: "info.circle")
          }.font(.caption).foregroundStyle(.secondary).help(hint)
        }
        Toggle(tr("真实预览", "Live preview"), isOn: Binding(
          get: { isReal && canPreview }, set: { value in
            guard !busy, value != isReal, !value || canPreview else { return }
            model.send("real", ["value": value])
          }))
          .toggleStyle(.switch).controlSize(.small).font(.callout).fixedSize()
          .accessibilityLabel(tr("真实预览", "Live preview"))
          .disabled(busy || !canPreview)
          .opacity(canPreview ? 1 : 0.48)
          .help(canPreview
            ? tr("开启后使用幻灯片背景，关闭后使用示例背景。", "Use the slide background when on and the sample background when off.")
            : hint)
      }
      .studioMotion(on: canPreview)
      let image = model.preview
      Color.clear
        .frame(height: height)
        .frame(maxWidth: .infinity)
        .background(.quaternary.opacity(0.55))
        .overlay {
          if image != nil { Color.clear }
          else if let error = model.state["previewError"] as? String, !error.isEmpty {
            Text(error).font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center).padding()
          } else if isReal && !canPreview {
            Text(hint)
              .font(.callout).foregroundStyle(.secondary)
          } else { ProgressView().controlSize(.small) }
        }
        .clipShape(.rect(cornerRadius: 13))
        .overlay { RoundedRectangle(cornerRadius: 13).strokeBorder(.primary.opacity(0.07)) }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(tr("液态玻璃预览", "Liquid glass preview"))
        .modifier(StudioInspection(model: model, viewportState: $previewState))
        .clipShape(.rect(cornerRadius: 13))
      if let name = selected?["name"] as? String {
        Label(name, glyph: "scan").lineLimit(1).truncationMode(.middle)
          .font(.caption).foregroundStyle(.secondary).help(name)
          .contentTransition(.opacity).studioMotion(on: name)
      }
      if model.state["needsRefresh"] as? Bool == true {
        HStack {
          Text(tr("位置或背景有变化", "Position or background changed")).font(.caption).foregroundStyle(.secondary)
          Spacer()
          Button(tr("更新折射", "Update glass")) { model.send("apply") }
            .buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
            .disabled(busy || model.state["pending"] as? Bool == true)
            .help(tr("按图形上次应用的参数更新。若有待应用调整，请先确认。", "Update with applied values. Resolve pending edits first."))
        }
      }
      if selected?["shapeMode"] as? String == "custom", model.state["usingReferenceContour"] as? Bool == true {
        Text(tr("示例轮廓", "Reference contour")).font(.caption).foregroundStyle(.secondary)
      }
    }
    .studioMotion(on: selected != nil)
    .studioMotion(on: model.state["needsRefresh"] as? Bool)
  }

  private func sectionTitle(_ title: String) -> some View {
    Text(title).font(.system(size: 15, weight: .semibold)).accessibilityAddTraits(.isHeader)
  }

  private var savePreset: some View {
    Button { saveOpen.toggle() } label: {
      Label(tr("保存预设", "Save preset"), glyph: "plus")
    }
    .buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
    .disabled(busy || settings.isEmpty)
    .popover(isPresented: $saveOpen, arrowEdge: .bottom) {
      StudioSavePresetView(model: model, close: { saveOpen = false })
        .interactiveDismissDisabled(model.saveWritePending)
    }
  }

  private func materials(wide: Bool) -> some View {
    let favorites = (model.state["presets"] as? [Payload] ?? []).filter { $0["pinned"] as? Bool == true }
    let recent = model.state["recent"] as? [String] ?? []
    let ranked = favorites.enumerated().sorted {
      let a = recent.firstIndex(of: $0.element["id"] as? String ?? "") ?? Int.max
      let b = recent.firstIndex(of: $1.element["id"] as? String ?? "") ?? Int.max
      return a == b ? $0.offset < $1.offset : a < b
    }
    let materials = (model.state["materials"] as? [Payload] ?? []) + ranked.prefix(wide ? 4 : 2).map(\.element)
    let tiles = materials.compactMap { item -> (id: String, data: Payload)? in
      guard let id = item["id"] as? String else { return nil }
      return (id, item)
    }
    let columns = Array(repeating: GridItem(.flexible(minimum: 0), spacing: 9), count: wide ? 4 : 2)
    return VStack(alignment: .leading, spacing: 9) {
      HStack(spacing: 8) {
        sectionTitle(tr("材质", "Materials"))
        Spacer(minLength: 2)
        Button {
          libraryPlacement = LibraryPlacement(anchor: libraryAnchor)
          presetsOpen.toggle()
        } label: {
          Label(favorites.count > (wide ? 4 : 2) ? tr("全部预设", "All presets") : tr("我的预设", "My presets"), glyph: "gallery-vertical-end")
        }.buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
        .background(StudioAnchorReader(anchor: libraryAnchor))
        .popover(isPresented: $presetsOpen, arrowEdge: libraryPlacement.edge) {
          StudioLibraryView(model: model, close: { presetsOpen = false }, placement: libraryPlacement)
            .interactiveDismissDisabled(model.preventLibraryClose || model.libraryWritePending)
        }
        savePreset
      }
      LazyVGrid(columns: columns, alignment: .leading, spacing: 8) {
        ForEach(tiles, id: \.id) { tile in
          let (id, item) = tile
          let active = model.state["activePresetId"] as? String == id
          let name = item["name"] as? String ?? id
          let height: CGFloat = 44
          let diameter: CGFloat = 34
          Button { resetSnapshot = nil; model.send("preset", ["id": id]) } label: {
            HStack(spacing: 3) {
              Text(name).font(.system(size: 12, weight: .medium))
                .lineLimit(2).fixedSize(horizontal: false, vertical: true)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
              StudioGlyph("check", size: 11)
                .foregroundStyle(accent).opacity(active ? 1 : 0).accessibilityHidden(true)
            }
            .padding(.leading, diameter + 5)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
          }
          .buttonStyle(.glass(active ? .regular.tint(accent.opacity(0.22)) : .regular))
          .buttonBorderShape(.capsule).controlSize(.small).buttonSizing(.flexible)
          .frame(height: height)
          .overlay(alignment: .leading) {
            if samples[id] == nil {
              PresetThumbnail(source: item["thumbnail"] as? String)
                .frame(width: diameter, height: diameter)
                .frame(width: height, height: height).allowsHitTesting(false)
            } else if let sample = samples[id] {
              Image(nsImage: sample).resizable().interpolation(.high).scaledToFit()
                .frame(width: diameter, height: diameter)
                .frame(width: height, height: height)
                .allowsHitTesting(false).accessibilityHidden(true)
            }
          }
          .disabled(busy || !available || selected == nil).studioMotion(on: active)
          .accessibilityLabel(name).accessibilityAddTraits(active ? [.isSelected] : [])
          .help(tr("立即应用到所选图形", "Apply immediately to the selected shape"))
        }
      }
      .studioMotion(.disclosure, on: tiles.map(\.id))
    }
  }

  private var resetButton: some View {
    HStack(spacing: 6) {
      if let before = resetSnapshot {
        Button {
          model.send("restoreDraft", before)
          resetSnapshot = nil
        } label: { Label(tr("撤销重置", "Undo reset"), glyph: "rotate-cw") }
      } else {
        Button {
          var snapshot: Payload = ["settings": settings, "pending": model.state["pending"] as? Bool == true]
          snapshot["target"] = selected
          snapshot["activePresetId"] = model.state["activePresetId"] as? String
          resetSnapshot = snapshot
          model.send("reset")
        } label: { Label(tr("重置全部参数", "Reset all"), glyph: "rotate-ccw") }
      }
    }.buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
      .studioMotion(on: resetSnapshot != nil)
  }

  private func parameter(_ p: StudioParameter) -> some View {
    StudioMaterialParameter(p: p, value: settings[p.id] as? Double ?? p.lower,
      standard: defaults[p.id] as? Double ?? p.lower, applied: (model.state["baseline"] as? Payload)?[p.id] as? Double, english: english) { set(p.id, $0) }
  }
  private var quickControls: some View {
    let all = groups.flatMap(\.items)
    return VStack(alignment: .leading, spacing: 11) {
      HStack {
        sectionTitle(tr("自定义材质", "Adjustments"))
        Spacer()
        resetButton
      }
      ForEach(StudioParameter.commonKeys.compactMap { key in all.first { $0.id == key } }) { parameter($0) }
      tintControls
    }.disabled(busy)
  }

  private var tintData: [String: Double] { settings["tint"] as? [String: Double] ?? [:] }
  private var tintControls: some View {
    VStack(spacing: 10) {
      StudioColorControl(title: tr("玻璃颜色", "Glass color"), english: english, selection: Binding(get: {
        Color(.sRGB, red: tintData["r"] ?? 1, green: tintData["g"] ?? 1, blue: tintData["b"] ?? 1)
      }, set: { color in
        guard let rgb = NSColor(color).usingColorSpace(.sRGB) else { return }
        set("tint", ["r": rgb.redComponent, "g": rgb.greenComponent, "b": rgb.blueComponent,
                     "a": tintData["a"] ?? 0])
      }), enableTint: tintData["a"] == 0 ? {
        var next = tintData; next["a"] = 0.1; set("tint", next)
      } : nil)
      StudioNumberControl(label: tr("染色强度", "Tint strength"), detail: tr("0 无染色，1 完全覆盖。", "0 is clear. 1 is fully tinted."),
        value: tintData["a"] ?? 0, range: 0...1, step: 0.01,
        defaultValue: (defaults["tint"] as? [String: Double])?["a"] ?? 0.1, english: english,
        applied: ((model.state["baseline"] as? Payload)?["tint"] as? [String: Double])?["a"]) {
          var next = tintData; next["a"] = $0; set("tint", next)
        }
    }
  }

  private func optionPicker(_ key: String, _ title: String, _ items: [(String, String)], numeric: Bool = false) -> some View {
    let current = settings[key].map { String(describing: $0) } ?? ""
    return StudioMenuPicker(title: title, options: items, selection: Binding(get: { current }, set: { value in
      if numeric, let n = Double(value) { set(key, n) } else { set(key, value) }
    })).font(.callout)
  }

  private func boolean(_ key: String, _ label: String) -> some View {
    Toggle(label, isOn: Binding(get: { settings[key] as? Bool ?? false }, set: { set(key, $0) }))
      .font(.callout).toggleStyle(.checkbox)
  }

  private var advancedControls: some View {
    VStack(alignment: .leading, spacing: 15) {
      optionPicker("outputScale", tr("输出倍率", "Output scale"), [("1","1×"),("2","2×"),("3","3×")], numeric: true)
      if selected?["shapeMode"] == nil {
        optionPicker("shapeMode", tr("示例形状", "Sample shape"), [("roundedRectangle",tr("圆角矩形","Rounded rectangle")),("circle",tr("正圆","Circle")),
          ("custom",tr("示例轮廓","Reference contour"))])
      }
      ForEach(groups) { group in
        Divider()
        advancedGroup(group)
      }
    }.disabled(busy)
  }

  private func advancedGroup(_ group: StudioGroup) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      Text(group.id == "高级" ? tr("渲染选项", "Rendering options") : group.title)
        .font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
        .accessibilityAddTraits(.isHeader)
      ForEach(group.items.filter { !StudioParameter.commonKeys.contains($0.id) }) { parameter($0) }
      if group.id == "高光与反射" {
        optionPicker("specularWidth", tr("高光宽度", "Highlight width"),
          StudioParameter.highlightWidths(english), numeric: true)
      }
      if group.id == "折射" {
        optionPicker("surfaceProfile", tr("表面轮廓","Surface profile"),
          [("convex",tr("凸面","Convex")),("concave",tr("凹面","Concave")),("lip",tr("边缘唇形","Lip"))])
      }
      if group.id == "高级" {
        boolean("normalDivergenceBlendEnabled", tr("启用法线门控","Enable normal gating"))
        boolean("debugDisplacement", tr("显示位移调试图","Show displacement debug view"))
      }
    }
  }

  private func footer(compact: Bool, narrow: Bool) -> some View {
    let canApply = available && selected != nil && !busy
    let status = model.connectionNotice ?? (model.state["status"] as? String) ?? tr("正在连接 PowerPoint…", "Connecting to PowerPoint…")
    return VStack(alignment: .leading, spacing: 7) {
      HStack(spacing: 6) {
        if model.connectionNotice == nil && model.state["pending"] as? Bool == true && !busy {
          Text(tr("待应用", "Unapplied")).font(.caption.weight(.semibold)).foregroundStyle(accent)
        }
        if busy && !model.offline { ProgressView().controlSize(.mini) }
        Text(status)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(compact ? 2 : 3)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
          .textSelection(.enabled)
          .help(status)
          .contentTransition(.opacity)
          .studioMotion(on: status)
      }.foregroundStyle(.secondary)
        .studioMotion(on: busy)
        .studioMotion(on: model.state["pending"] as? Bool)
      HStack(spacing: narrow ? 5 : 7) {
        if model.state["supportsShadow"] as? Bool != false {
          Button { model.send("shadow") } label: {
            Label(tr("加阴影", "Shadow"), glyph: "square-shadow")
          }
          .buttonStyle(.glass).buttonBorderShape(.capsule)
          .help(tr("添加图形阴影", "Add shape shadow"))
        }
        Button { model.send("outline") } label: {
          Label(tr("去框线", narrow ? "No line" : "Outline off"), glyph: "square-dashed-off")
        }.buttonStyle(.glass).buttonBorderShape(.capsule)
          .help(tr("去除图形描边", "Remove shape outline"))
        Button { resetSnapshot = nil; model.send("apply") } label: {
          Label(tr("应用效果", narrow ? "Apply" : "Apply effect"), glyph: "check")
            .fixedSize(horizontal: true, vertical: false).frame(maxWidth: .infinity)
        }
          .modifier(StudioPrimaryAction())
          .accessibilityLabel(tr("应用效果", "Apply effect"))
          .keyboardShortcut(.return, modifiers: .command)
      }
      .tint(nil).controlSize(narrow ? .regular : .large)
        .font(.system(size: narrow ? 11.5 : 12, weight: .semibold)).lineLimit(1).disabled(!canApply)
    }
    .padding(.horizontal, 10).padding(.vertical, 9)
    .frame(maxWidth: .infinity)
  }
}
