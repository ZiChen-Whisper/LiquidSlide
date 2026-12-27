import AppKit
import SwiftUI

private typealias StudioRecord = [String: Any]

private struct LibraryPreset: Identifiable {
  let record: StudioRecord
  let id: String
  let name: String
  let description: String
  let pinned: Bool
  let settings: StudioRecord
  init?(_ record: StudioRecord) {
    guard let id = record["id"] as? String, let name = record["name"] as? String,
          let settings = record["settings"] as? StudioRecord else { return nil }
    self.record = record
    self.id = id
    self.name = name
    self.settings = settings
    description = record["description"] as? String ?? ""
    pinned = record["pinned"] as? Bool ?? false
  }
}

private func sheetTheme(_ state: StudioRecord) -> ColorScheme? {
  switch (state["preferences"] as? StudioRecord)?["theme"] as? String {
  case "light": .light
  case "dark": .dark
  default: nil
  }
}

@MainActor private func libraryMutation(_ model: StudioModel) -> StudioRecord {
  model.state["lastMutation"] as? StudioRecord ?? [:]
}

struct PresetThumbnail: View {
  let source: String?
  @StudioState private var image: NSImage?
  var body: some View {
    Group {
      if let image { Image(nsImage: image).resizable().interpolation(.high).scaledToFit() }
      else {
        StudioGlyph("circle").font(.body.weight(.medium))
          .foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(.quaternary.opacity(0.65))
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .clipShape(Circle())
    .accessibilityHidden(true)
    .studioMotion(on: image != nil)
    .task(id: source) {
      guard let source, let comma = source.firstIndex(of: ","),
            let data = Data(base64Encoded: String(source[source.index(after: comma)...])) else {
        image = nil
        return
      }
      image = NSImage(data: data)
    }
  }
}

// Feed intermediate intrinsic sizes to both SwiftUI and AppKit popover hosts.
// The content keeps its final layout while the glass reveals it from the top.
private struct PresetViewport: AnimatableModifier {
  var size: CGSize
  var animatableData: AnimatablePair<CGFloat, CGFloat> {
    get { AnimatablePair(size.width, size.height) }
    set { size = CGSize(width: newValue.first, height: newValue.second) }
  }
  func body(content: Content) -> some View {
    content.fixedSize()
      .frame(width: size.width > 0 ? size.width : nil, height: size.height > 0 ? size.height : nil, alignment: .top)
      .clipped()
  }
}

// Decide once for both list and editor. Reserve the popover arrow and the screen margin.
struct LibraryPlacement {
  var edge: Edge = .bottom
  var height: CGFloat = 462
  @MainActor init(anchor: StudioAnchor? = nil) {
    guard let view = anchor?.view, let window = view.window, let screen = window.screen else { return }
    let button = window.convertToScreen(view.convert(view.bounds, to: nil))
    let visible = screen.visibleFrame
    let below = button.minY - visible.minY - 48
    if below >= 350 {
      height = min(height, floor(below))
    } else {
      edge = button.minX - visible.minX > visible.maxX - button.maxX ? .leading : .trailing
      height = min(height, visible.height - 48)
    }
  }
}

struct StudioLibraryView: View {
  static let compactWidth: CGFloat = 208
  private static let maxListWidth: CGFloat = 360
  @ObservedObject var model: StudioModel
  let close: () -> Void
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @StudioState private var listSize: CGSize = .zero
  var placement: LibraryPlacement? = nil
  private var editSize: CGSize { CGSize(width: 308, height: placement?.height ?? 462) }
  private var expand: Animation? { reduceMotion ? nil : .smooth(duration: 0.32) }
  @StudioState private var editing: LibraryPreset?
  @StudioState private var operation: String?
  @StudioState private var notice = ""
  @StudioState private var applying = false
  @StudioState private var query = ""
  @FocusState private var searchFocused: Bool
  @StudioState private var dragPrefix = UUID().uuidString + "/"
  @StudioState private var dropTarget: String?
  private var english: Bool { (model.state["preferences"] as? StudioRecord)?["language"] as? String == "en" }
  private func l(_ zh: String, _ en: String) -> String { english ? en : zh }
  private var items: [LibraryPreset] {
    (model.state["presets"] as? [StudioRecord] ?? []).compactMap(LibraryPreset.init)
  }
  private var sequence: Int { libraryMutation(model)["seq"] as? Int ?? 0 }
  private var bridgeBusy: Bool { model.state["busy"] as? Bool ?? true }

  var body: some View {
    ZStack(alignment: .top) {
      if let editing {
        StudioPresetDetail(model: model, original: editing) { withAnimation(expand) { self.editing = nil } }
          .id(editing.id)
          .frame(width: editSize.width, height: editSize.height)
          .transition(.opacity)
      } else {
        VStack(spacing: 0) {
          if items.isEmpty {
            ContentUnavailableView {
              Label(l("尚无预设", "No saved presets"), glyph: "bookmark")
            } description: {
              Text(l("可在工作台保存第一个预设。", "Save your first preset in Studio."))
            }
            .fixedSize(horizontal: false, vertical: true)
          } else {
            if items.count > 4 {
              TextField(l("搜索名称或描述", "Search name or description"), text: $query)
                .textFieldStyle(.roundedBorder).padding(8)
                .focused($searchFocused).onAppear { searchFocused = true }
            }
            if filteredItems.isEmpty {
              Text(l("没有匹配的预设", "No matching presets")).font(.callout).padding()
            } else if items.count <= 4 {
              VStack(spacing: 0) { presetRows }
                .padding(.horizontal, 10).padding(.vertical, 5)
            } else {
              ScrollView {
                LazyVStack(spacing: 0) { presetRows }
                  .padding(.horizontal, 10).padding(.vertical, 5)
              }
              .frame(height: 190)
              .scrollBounceBehavior(.basedOnSize)
            }
            if !notice.isEmpty {
              Divider()
              Text(notice).font(.caption).foregroundStyle(.secondary).lineLimit(2).help(notice)
                .contentTransition(.opacity)
                .studioMotion(on: notice)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10).padding(.vertical, 7)
            }
          }
        }
        .frame(minWidth: placement == nil ? Self.compactWidth : editSize.width, maxWidth: placement == nil ? Self.maxListWidth : editSize.width)
        .fixedSize(horizontal: true, vertical: true)
        .onGeometryChange(for: CGSize.self) { $0.size } action: { measured in
          withAnimation(listSize == .zero ? nil : expand) { listSize = measured }
        }
        .onExitCommand { close() }
        .onChange(of: model.state["status"] as? String) { _, status in
          if applying, let status, !status.isEmpty { notice = status }
        }
        .onChange(of: sequence) { _, _ in
          let result = libraryMutation(model)
          guard let operation, result["command"] as? String == operation else { return }
          self.operation = nil
          applying = false
          notice = result["message"] as? String ?? ""
        }
      }
    }
    .studioMotion(.disclosure, on: items.map(\.id))
    .modifier(PresetViewport(size: editing == nil ? listSize : editSize))
    .modifier(StudioPopoverSurface())
    .preferredColorScheme(sheetTheme(model.state))
    .onAppear { model.send("libraryOpen", ["value": true]) }
    .onDisappear { model.send("libraryOpen", ["value": false]) }
  }

  private var filteredItems: [LibraryPreset] {
    let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
    return items.count <= 4 || term.isEmpty ? items : items.filter {
      $0.name.localizedCaseInsensitiveContains(term) || $0.description.localizedCaseInsensitiveContains(term)
    }
  }
  @ViewBuilder private var presetRows: some View {
    let records = filteredItems
    // A lazy stack measures only visible rows. Include offscreen names in its ideal width.
    let labelWidth = items.count > 4 ? Self.widestLabel(in: items) : nil
    ForEach(Array(records.enumerated()), id: \.element.id) { index, item in
      row(item, index: items.firstIndex(where: { $0.id == item.id }) ?? index, labelWidth: labelWidth)
    }
  }

  private static func widestLabel(in records: [LibraryPreset]) -> CGFloat {
    let body = NSFont.preferredFont(forTextStyle: .body)
    let nameFont = NSFont.systemFont(ofSize: body.pointSize, weight: .medium)
    let caption = NSFont.preferredFont(forTextStyle: .caption1)
    return ceil(records.reduce(CGFloat.zero) { width, item in
      max(width, (item.name as NSString).size(withAttributes: [.font: nameFont]).width,
          (item.description as NSString).size(withAttributes: [.font: caption]).width)
    })
  }

  private func row(_ item: LibraryPreset, index: Int, labelWidth: CGFloat?) -> some View {
    HStack(alignment: .center, spacing: 6) {
      applyButton(item, labelWidth: labelWidth)
        .padding(.trailing, 7)
        .draggable(dragPrefix + item.id) {
          Label(item.name, glyph: "bookmark").padding(8)
        }
      let favoriteLabel = item.pinned ? l("取消收藏", "Remove from favorites") : l("收藏", "Add to favorites")
      Button {
        operation = "favoritePreset"
        model.send("favoritePreset", ["id": item.id, "value": !item.pinned,
          "original": ["token": item.record["token"] as? String ?? ""]])
      } label: {
        StudioGlyph("star", filled: item.pinned).contentTransition(.opacity).studioMotion(on: item.pinned)
      }
      .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.small)
      .accessibilityLabel(favoriteLabel + " " + item.name)
      .help(favoriteLabel + l(" · 工作台和功能区", " · Studio and ribbon"))
      Button { apply(item) } label: { StudioGlyph("paintbrush") }
        .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.small)
        .accessibilityLabel(l("应用预设", "Apply preset") + " " + item.name)
        .help(l("应用到所选图形", "Apply to selected shape"))
        .disabled(!canApply)
      Button(l("编辑", "Edit")) { withAnimation(expand) { editing = item } }
        .buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
        .accessibilityLabel(l("编辑预设", "Edit preset") + " " + item.name)
      if items.count > 1 {
        Menu {
          Button { move(item, to: index - 1) } label: { Label(l("上移", "Move up"), glyph: "arrow-up") }.disabled(index == 0)
          Button { move(item, to: index + 1) } label: { Label(l("下移", "Move down"), glyph: "arrow-down") }.disabled(index + 1 == items.count)
        } label: {
          StudioGlyph("arrow-up-down")
        }
        .menuStyle(.button).buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.small).menuIndicator(.hidden).fixedSize()
        .accessibilityLabel(l("调整顺序", "Reorder") + " " + item.name)
        .help(l("调整顺序", "Reorder"))
      }
    }
    .padding(.vertical, 5)
    .background(RoundedRectangle(cornerRadius: 8).fill(dropTarget == item.id ? Color.accentColor.opacity(0.12) : .clear))
    .studioMotion(on: dropTarget == item.id)
    .dropDestination(for: String.self) { payload, _ in
      guard operation == nil, !bridgeBusy,
            let value = payload.first, value.hasPrefix(dragPrefix),
            let source = items.first(where: { $0.id == String(value.dropFirst(dragPrefix.count)) }),
            source.id != item.id else { return false }
      move(source, to: index)
      return true
    } isTargeted: { targeted in
      if targeted { dropTarget = item.id }
      else if dropTarget == item.id { dropTarget = nil }
    }
    .accessibilityElement(children: .contain)
    .disabled(operation != nil || bridgeBusy)
  }
  private var canApply: Bool {
    model.connectionNotice == nil && model.state["available"] as? Bool == true && model.state["selectedShape"] as? StudioRecord != nil
  }

  private func apply(_ item: LibraryPreset) {
    applying = true
    notice = l("正在应用预设…", "Applying preset…")
    model.send("applySaved", ["id": item.id])
  }

  private func applyButton(_ item: LibraryPreset, labelWidth: CGFloat?) -> some View {
    let isActive = model.state["activePresetId"] as? String == item.id
    let action = l("应用预设", "Apply preset")
    let help = [action + " " + item.name, item.description].filter { !$0.isEmpty }.joined(separator: "\n")
    return Button {
      apply(item)
    } label: {
      HStack(spacing: 7) {
        PresetThumbnail(source: item.record["thumbnail"] as? String).frame(width: 34, height: 34)
        VStack(alignment: .leading, spacing: 3) {
          Text(item.name).font(.body.weight(.medium)).lineLimit(2)
          if !item.description.isEmpty {
            Text(item.description).lineLimit(2).font(.caption).foregroundStyle(.secondary)
          }
        }.multilineTextAlignment(.leading)
          .frame(idealWidth: labelWidth, alignment: .leading)
        if isActive || labelWidth != nil {
          StudioGlyph("check", size: 12).foregroundStyle(Color.accentColor)
            .opacity(isActive ? 1 : 0).accessibilityHidden(true)
        }
      }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
    }
    .accessibilityLabel(action + " " + item.name)
    .accessibilityAddTraits(isActive ? .isSelected : [])
    .help(help)
    .buttonStyle(.plain)
    .disabled(!canApply)
  }

  private func move(_ item: LibraryPreset, to index: Int) {
    guard operation == nil, !bridgeBusy, items.indices.contains(index) else { return }
    operation = "movePreset"
    model.send("movePreset", ["id": item.id, "target": items[index].id])
  }
}

private struct PresetDisclosureStyle: DisclosureGroupStyle {
  let english: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func makeBody(configuration: Configuration) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Button {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.14)) {
          configuration.isExpanded.toggle()
        }
      } label: {
        HStack(spacing: 7) {
          StudioGlyph("chevron-right", size: 12)
            .rotationEffect(.degrees(configuration.isExpanded ? 90 : 0))
            .foregroundStyle(.secondary).accessibilityHidden(true)
          configuration.label
          Spacer(minLength: 0)
        }.frame(minHeight: 26).contentShape(Rectangle())
      }.buttonStyle(.plain)
        .accessibilityValue(configuration.isExpanded ? (english ? "Expanded" : "已展开") : (english ? "Collapsed" : "已收起"))
      if configuration.isExpanded {
        configuration.content.transition(.opacity)
      }
    }
  }
}

private struct PresetDestructiveButton: View {
  @Environment(\.isEnabled) private var enabled
  let title: String
  var emphasized = false
  let action: () -> Void

  var body: some View {
    let rose = Color(red: 0.63, green: 0.18, blue: 0.25)
    Button(role: .destructive, action: action) {
      Text(title)
        .fontWeight(emphasized ? .semibold : nil)
        .foregroundStyle(enabled ? Color.white : Color.secondary)
    }
    .buttonStyle(.glass)
    .buttonBorderShape(.capsule)
    .tint(rose.opacity(0.65))
    .background(enabled ? rose.opacity(0.72) : .clear, in: Capsule())
  }
}

private struct PresetBackAnchor: PreferenceKey {
  static var defaultValue: Anchor<CGRect>? { nil }
  static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) {
    value = nextValue() ?? value
  }
}

private struct StudioPresetDetail: View {
  @ObservedObject var model: StudioModel
  @StudioState private var original: LibraryPreset
  let close: () -> Void
  @StudioState private var name: String
  @StudioState private var footerHeight: CGFloat = 0
  @StudioState private var notes: String
  @StudioState private var copying = false
  @StudioState private var renaming = false
  @StudioState private var renameDraft = ""
  @StudioState private var showingApplyStatus = false
  @StudioState private var draftReceipt = ""
  @StudioState private var settings: StudioRecord
  @StudioState private var operation: String?
  @StudioState private var errorMessage = ""
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
  private let topFade: CGFloat = 28
  private enum Field { case name, notes, back, remove, cancelPrompt }
  @FocusState private var field: Field?
  @StudioState private var alert: DetailPrompt?
  private enum DetailPrompt { case discard, remove }
  init(model: StudioModel, original: LibraryPreset, close: @escaping () -> Void) {
    self.model = model; _original = State(initialValue: original); self.close = close
    _name = State(initialValue: original.name)
    _notes = State(initialValue: original.description)
    _settings = State(initialValue: original.settings)
  }
  private var english: Bool { (model.state["preferences"] as? StudioRecord)?["language"] as? String == "en" }
  private func l(_ zh: String, _ en: String) -> String { english ? en : zh }
  private var dirty: Bool {
    name != original.name || notes != original.description
      || !NSDictionary(dictionary: original.settings).isEqual(to: settings)
  }
  private var groups: [StudioRecord] { model.state["groups"] as? [StudioRecord] ?? [] }
  private var defaults: StudioRecord { model.state["defaults"] as? StudioRecord ?? [:] }
  private var tint: [String: Double] { settings["tint"] as? [String: Double] ?? [:] }
  private var sequence: Int { libraryMutation(model)["seq"] as? Int ?? 0 }
  private var bridgeBusy: Bool { model.state["busy"] as? Bool ?? true }
  private var previewKey: Data {
    (try? JSONSerialization.data(withJSONObject: settings, options: [.sortedKeys])) ?? Data()
  }
  var body: some View {
    VStack(spacing: reduceTransparency ? 0 : -12) {
      detailHeader.zIndex(1)
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          VStack(alignment: .leading, spacing: 11) {
            Text(l("自定义材质", "Adjustments")).font(.headline)
            let parameters = groups.flatMap { ($0["parameters"] as? [StudioRecord] ?? []).compactMap(StudioParameter.init) }
            ForEach(StudioParameter.commonKeys.compactMap { key in parameters.first { $0.id == key } }) { parameter($0) }
            StudioColorControl(title: l("玻璃颜色", "Glass color"), english: english, selection: color, enableTint: tint["a"] == 0 ? {
              var next = tint; next["a"] = 0.1; settings["tint"] = next
            } : nil)
            StudioNumberControl(label: l("染色强度", "Tint strength"), detail: "", value: tint["a"] ?? 0,
              range: 0...1, step: 0.01, defaultValue: (defaults["tint"] as? [String: Double])?["a"] ?? 0.1,
              english: english) { value in var next = tint; next["a"] = value; settings["tint"] = next }
          }
          VStack(alignment: .leading, spacing: 8) {
            Text(l("描述", "Description")).font(.headline)
            TextField(l("添加描述", "Add a description"), text: $notes, axis: .vertical)
              .focused($field, equals: .notes).lineLimit(2...4).studioInput(focused: field == .notes)
              .onChange(of: notes) { _, v in if v.utf16.count > 240 { notes = limitedPresetText(v, to: 240) } }

          }
          DisclosureGroup(l("输出", "Output")) {
            VStack(alignment: .leading, spacing: 10) {
              picker(l("输出倍率", "Output scale"), "outputScale", [("1","1×"),("2","2×"),("3","3×")], numeric: true)
            }.padding(.vertical, 8)
          }
          ForEach(groups.indices, id: \.self) { i in group(groups[i]) }
        }.disclosureGroupStyle(PresetDisclosureStyle(english: english))
          .padding(16).padding(.top, reduceTransparency ? 0 : 12)
          .disabled(operation != nil || bridgeBusy)
          .background {
            ZStack {
              StudioScrollBlur(height: topFade - 14)
              StudioScrollBlur(height: footerHeight, edge: .bottom)
            }
          }
      }
      .scrollContentBackground(.hidden)
      .scrollEdgeEffectHidden(true, for: .top)
      .scrollEdgeEffectHidden(true, for: .bottom)
      .mask {
        VStack(spacing: 0) {
          if !reduceTransparency {
            LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
              .frame(height: topFade)
          }
          Rectangle()
        }
      }
      .safeAreaInset(edge: .bottom, spacing: 0) {
        VStack(alignment: .leading, spacing: 6) {
          if !errorMessage.isEmpty {
            Text(errorMessage).font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
          } else if showingApplyStatus {
            let status = draftReceipt.isEmpty ? model.state["status"] as? String ?? "" : draftReceipt
            Text(status).font(.caption).foregroundStyle(.secondary).lineLimit(2).help(status)
          }
          HStack {
            PresetDestructiveButton(title: l("删除", "Delete")) { alert = .remove }
              .focused($field, equals: .remove)
            Spacer(minLength: 8)
            Button(l("另存为", "Save as")) {
              copying = true
              renameDraft = limitedPresetText(name, to: 32) + l(" 副本", " Copy")
              renaming = true
            }.buttonStyle(.glass).buttonBorderShape(.capsule).disabled(renaming)
            let canSave = dirty && !bridgeBusy && operation == nil && !renaming
            Button(l("保存预设更改", "Save preset changes")) { save() }
              .modifier(StudioPrimaryAction())
              .keyboardShortcut(.return, modifiers: .command)
              .disabled(!canSave)
          }
        }
        .studioMotion(on: dirty)
        .studioMotion(on: errorMessage)
        .studioMotion(on: showingApplyStatus)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { footerHeight = $0 }
        .modifier(StudioScrollHeader())
        .disabled(operation != nil || bridgeBusy)
      }
    }
    .disabled(alert != nil)
    .accessibilityHidden(alert != nil)
    .overlayPreferenceValue(PresetBackAnchor.self) { backAnchor in
      GeometryReader { geometry in
        ZStack {
          if let alert {
            Color.clear.contentShape(Rectangle()).onTapGesture { cancelPrompt() }
              .accessibilityHidden(true).transition(.identity)
            let removing = alert == .remove
            let origin = backAnchor.map { geometry[$0].origin } ?? .zero
            confirmation(alert)
              .transition(reduceMotion ? .opacity :
                .scale(scale: 0.32, anchor: removing ? .bottomLeading : .topLeading).combined(with: .opacity))
              .padding(.leading, removing ? 14 : origin.x)
              .padding(.top, removing ? 0 : origin.y)
              .padding(.bottom, removing ? 10 : 0)
              .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: removing ? .bottomLeading : .topLeading)
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .allowsHitTesting(alert != nil)
        .animation(reduceMotion ? .easeOut(duration: 0.14) :
          (alert == nil ? .easeIn(duration: 0.17) : .timingCurve(0.2, 0.74, 0.28, 1, duration: 0.26)), value: alert)
      }
      .allowsHitTesting(alert != nil)
    }
    .onChange(of: dirty, initial: true) { _, new in model.preventLibraryClose = new }
    .onChange(of: operation, initial: true) { _, new in model.libraryWritePending = new != nil }
    .task(id: previewKey) {
      showingApplyStatus = false
      draftReceipt = ""
      try? await Task.sleep(for: .milliseconds(120))
      guard !Task.isCancelled else { return }
      model.send("draftPreview", ["settings": settings])
    }
    .onDisappear {
      alert = nil
      model.send("endDraftPreview")
      model.draftPreview = nil
      model.preventLibraryClose = false
      model.libraryWritePending = false
    }
    .onChange(of: sequence) { _, _ in
      let result = libraryMutation(model)
      if result["command"] as? String == "applyDraft", showingApplyStatus {
        draftReceipt = result["message"] as? String ?? ""
      }
      guard let operation, result["command"] as? String == operation else { return }
      self.operation = nil
      if result["ok"] as? Bool == true {
        if operation == "favoritePreset" || operation == "renamePreset" {
          if let record = (model.state["presets"] as? [StudioRecord])?.first(where: { $0["id"] as? String == original.id }),
             let saved = LibraryPreset(record) { original = saved; name = saved.name }
        } else { close() }
      }
      else { errorMessage = result["message"] as? String ?? l("保存失败，请重试。", "Couldn’t save. Try again.") }
    }
  }
  private var detailHeader: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 9) {
        StudioBackButton(label: l("返回预设列表", "Back to presets"), shortcut: .cancelAction) {
          if dirty { alert = .discard } else { close() }
        }
        .focused($field, equals: .back)
        .anchorPreference(key: PresetBackAnchor.self, value: .bounds) { $0 }
        Text(l("预设详情", "Preset details")).font(.system(size: 15, weight: .semibold)).accessibilityAddTraits(.isHeader)
      }
      HStack(spacing: 12) {
        Group {
          if let image = model.draftPreview {
            Image(nsImage: image).resizable().interpolation(.high).scaledToFill()
          } else {
            RoundedRectangle(cornerRadius: 10).fill(.quaternary).overlay { ProgressView().controlSize(.small) }
          }
        }
        .studioMotion(on: model.draftPreview != nil)
        .frame(width: 88, height: 64).clipShape(.rect(cornerRadius: 10))
        .accessibilityElement(children: .ignore).accessibilityAddTraits(.isImage)
        .accessibilityLabel(l("材质预览", "Material preview"))
        VStack(alignment: .leading, spacing: 8) {
          Text(name).font(.title3.weight(.semibold)).lineLimit(1).truncationMode(.tail).help(name)
          presetActions
        }
      }
      if let error = model.state["draftPreviewError"] as? String, !error.isEmpty {
        Text(error).font(.caption).foregroundStyle(.secondary).lineLimit(2).help(error)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding([.top, .horizontal], 14)
    .modifier(StudioScrollHeader())
    .disabled(operation != nil || bridgeBusy)
  }

  // Keep the prompt inside the presenting popover. A window-modal alert can
  // outlive the ribbon's transient anchor when focus returns to PowerPoint.
  private func confirmation(_ prompt: DetailPrompt) -> some View {
    let removing = prompt == .remove
    let title = removing
      ? l("删除「\(original.name)」？", "Delete “\(original.name)”?")
      : l("放弃对「\(original.name)」的更改？", "Discard changes to “\(original.name)”?")
    let message = removing
      ? l("幻灯片上已应用的效果会保留。", "Effects already on your slides will stay.")
      : l("预设会保留上次保存的版本。", "The last saved version of this preset will be kept.")
    return VStack(alignment: .leading, spacing: 8) {
      Text(title).font(.headline).fixedSize(horizontal: false, vertical: true)
      Text(message)
        .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      HStack(spacing: 6) {
        Button(removing ? l("取消", "Cancel") : l("继续编辑", "Keep editing")) { cancelPrompt() }
          .focused($field, equals: .cancelPrompt)
          .keyboardShortcut(.cancelAction)
        Group {
          if removing {
            PresetDestructiveButton(title: l("删除预设", "Delete preset"), emphasized: true) {
              guard operation == nil, !bridgeBusy else { return }
              alert = nil
              operation = "deletePreset"
              model.send("deletePreset", ["id": original.id, "original": ["token": original.record["token"] as? String ?? ""]])
            }
          } else {
            PresetDestructiveButton(title: l("放弃更改", "Discard Changes"), emphasized: true) {
              alert = nil
              close()
            }
          }
        }.disabled(operation != nil || bridgeBusy)
      }.buttonStyle(.glass).buttonBorderShape(.capsule)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.top, 2)
    }
    .padding(12)
    .frame(maxWidth: removing ? 218 : 244, alignment: .leading)
    .fixedSize(horizontal: true, vertical: true)
    .modifier(StudioBarSurface(shape: RoundedRectangle(cornerRadius: 18, style: .continuous)))
    .accessibilityElement(children: .contain)
    .onAppear { field = .cancelPrompt }
    .onReceive(NotificationCenter.default.publisher(for: NSWindow.didResignKeyNotification)) { _ in alert = nil }
    .onReceive(NotificationCenter.default.publisher(for: NSApplication.didResignActiveNotification)) { _ in alert = nil }
  }

  private func cancelPrompt() {
    let trigger: Field = alert == .remove ? .remove : .back
    alert = nil
    field = trigger
  }

  private var presetActions: some View {
    HStack(spacing: 6) {
      let favorite = original.pinned ? l("取消收藏", "Remove from favorites") : l("收藏", "Add to favorites")
      Button {
        showingApplyStatus = false
        errorMessage = ""
        operation = "favoritePreset"
        model.send("favoritePreset", ["id": original.id, "value": !original.pinned,
          "original": ["token": original.record["token"] as? String ?? ""]])
      } label: {
        StudioGlyph("star", filled: original.pinned).contentTransition(.opacity).studioMotion(on: original.pinned)
      }
      .buttonBorderShape(.circle).accessibilityLabel(favorite).help(favorite)

      Button {
        showingApplyStatus = true
        draftReceipt = ""
        errorMessage = ""
        if !dirty {
          model.send("applySaved", ["id": original.id])
        } else { model.send("applyDraft", ["settings": settings]) }
      } label: { Text(l("应用到图形", "Apply to shape")) }
      .buttonBorderShape(.capsule).accessibilityLabel(l("应用到所选图形", "Apply to selected shape"))
      .help(l("应用到所选图形", "Apply to selected shape"))
      .disabled(model.connectionNotice != nil || model.state["available"] as? Bool != true || model.state["selectedShape"] as? StudioRecord == nil)

      Button(l("重命名", "Rename")) {
        copying = false
        renameDraft = name
        renaming = true
      }
      .buttonBorderShape(.capsule)
      .popover(isPresented: $renaming) {
        VStack(alignment: .leading, spacing: 8) {
          Text(copying ? l("另存为新预设", "Save as new preset") : l("重命名预设", "Rename preset")).font(.headline)
          TextField(l("名称", "Name"), text: $renameDraft)
            .focused($field, equals: .name).studioInput(focused: field == .name)
            .onChange(of: renameDraft) { _, v in
              if v.utf16.count > 40 { renameDraft = limitedPresetText(v, to: 40) }
            }
            .onSubmit { acceptName() }
          HStack {
            Spacer()
            Button(l("完成", "Done")) { acceptName() }
              .buttonStyle(.glass).buttonBorderShape(.capsule)
              .disabled(renameDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          }
        }.padding(12).frame(width: 202)
          .onAppear { field = .name }
          .onExitCommand { renaming = false }
      }
    }.buttonStyle(.glass).controlSize(.small)
  }

  private func acceptName() {
    let trimmed = renameDraft.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return }
    guard operation == nil, !bridgeBusy else { return }
    renaming = false
    if copying {
      if (model.state["presets"] as? [StudioRecord])?.contains(where: { $0["name"] as? String == trimmed }) == true {
        errorMessage = l("名称已存在，请换个名称。", "Please choose a different name.")
        return
      }
      operation = "savePreset"
      model.send("savePreset", ["settings":settings,"name":trimmed,"description":notes])
      return
    }
    guard trimmed != name else { return }
    operation = "renamePreset"
    errorMessage = ""
    model.send("renamePreset", ["id": original.id, "name": trimmed, "original": ["token": original.record["token"] as? String ?? ""]])
  }

  private var color: Binding<Color> {
    Binding {
      Color(.sRGB, red: tint["r"] ?? 1, green: tint["g"] ?? 1, blue: tint["b"] ?? 1)
    } set: { value in
      guard let rgb = NSColor(value).usingColorSpace(.sRGB) else { return }
      let next: [String: Double] = ["r": rgb.redComponent, "g": rgb.greenComponent,
                                    "b": rgb.blueComponent, "a": tint["a"] ?? 0]
      settings["tint"] = next
    }
  }
  private func parameter(_ p: StudioParameter) -> some View {
    StudioMaterialParameter(p: p, value: settings[p.id] as? Double ?? p.lower,
      standard: defaults[p.id] as? Double ?? p.lower, english: english) { settings[p.id] = $0 }
  }

  @ViewBuilder private func group(_ group: StudioRecord) -> some View {
    let parameters = (group["parameters"] as? [StudioRecord] ?? []).compactMap(StudioParameter.init)
    let keys = parameters.map(\.id)
    DisclosureGroup(group["title"] as? String ?? "") {
      VStack(alignment: .leading, spacing: 10) {
        ForEach(parameters.filter { !StudioParameter.commonKeys.contains($0.id) }) { parameter($0) }
        if keys.contains("ior") {
          picker(l("表面轮廓", "Surface profile"), "surfaceProfile",
            [("convex", l("凸面", "Convex")), ("concave", l("凹面", "Concave")), ("lip", l("边缘唇形", "Lip"))])
        }
        if keys.contains("specularStrength") {
          picker(l("高光宽度", "Highlight width"), "specularWidth", StudioParameter.highlightWidths(english), numeric: true)
        }
        if keys.contains("normalDivergenceBlendPower") {
          boolean(l("启用法线门控", "Normal gating"), "normalDivergenceBlendEnabled")
          boolean(l("显示位移调试图", "Show displacement map"), "debugDisplacement")
        }
      }.padding(.vertical, 8)
    }
  }
  private func picker(_ title: String, _ key: String, _ options: [(String, String)], numeric: Bool = false) -> some View {
    StudioMenuPicker(title: title, options: options, selection: Binding<String>(
      get: { if let n = settings[key] as? NSNumber { return n.doubleValue.formatted(.number.locale(Locale(identifier: "en_US_POSIX")).grouping(.never)) }
        return settings[key] as? String ?? options[0].0 },
      set: { if numeric, let n = Double($0) { settings[key] = n } else { settings[key] = $0 } }))
  }
  private func boolean(_ title: String, _ key: String) -> some View {
    Toggle(title, isOn: Binding(get: { settings[key] as? Bool ?? false }, set: { settings[key] = $0 }))
  }
  private func save() {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, operation == nil, !bridgeBusy else { return }
    let item: StudioRecord = ["id": original.id, "name": trimmed, "description": notes.trimmingCharacters(in: .whitespacesAndNewlines),
                             "pinned": original.pinned, "settings": settings]
    operation = "updatePreset"; errorMessage = ""
    model.send("updatePreset", ["original": ["token": original.record["token"] as? String ?? ""], "item": item])
  }
}

/// Keep the native popover rim and arrow. Add contrast behind text over the colorful preview.
struct StudioPopoverSurface: ViewModifier {
  @Environment(\.accessibilityReduceTransparency) private var opaque
  func body(content: Content) -> some View {
    content.background {
      if !opaque { Color.clear.glassEffect(.regular, in: Rectangle()).ignoresSafeArea() }
      Color(nsColor: .windowBackgroundColor).opacity(opaque ? 1 : 0.64).ignoresSafeArea()
    }
  }
}
