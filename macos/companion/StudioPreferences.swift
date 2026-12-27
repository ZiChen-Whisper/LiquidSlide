import SwiftUI

struct StudioPreferencesView: View {
  @ObservedObject var model: StudioModel
  let close: () -> Void
  @AppStorage("preview.zoomStep") private var zoomStep = 10
  @AppStorage("preview.labels") private var showLabels = true
  @AppStorage("preview.automaticComparison") private var automaticComparison = false
  @AppStorage("preview.expanded") private var expanded = true
  @StudioState private var saving = false
  @StudioState private var errorMessage = ""
  private var preferences: [String: String] { model.state["preferences"] as? [String: String] ?? [:] }
  private var english: Bool { preferences["language"] == "en" }
  private func l(_ zh: String, _ en: String) -> String { english ? en : zh }
  var body: some View {
    ZStack(alignment: .topLeading) {
      pane.id(model.settingsPane)
        .transition(.opacity)
    }
    .studioMotion(.zoom, on: model.settingsPane)
    .studioMotion(on: errorMessage)
    .toggleStyle(.switch)
    .onExitCommand { close() }
    .onChange(of: (model.state["lastMutation"] as? [String: Any])?["seq"] as? Int ?? 0) { _, _ in
      let result = model.state["lastMutation"] as? [String: Any] ?? [:]
      guard result["command"] as? String == "preferences" else { return }
      saving = false
      errorMessage = result["ok"] as? Bool == true ? "" : result["message"] as? String ?? l("保存失败，请重试。", "Couldn’t save. Try again.")
    }
  }

  @ViewBuilder private var pane: some View {
    switch model.settingsPane {
    case .general:
      Form {
        Section {
          Picker(l("语言", "Language"), selection: selection("language", "zh")) {
            Text("中文").tag("zh")
            Text("English").tag("en")
          }
          Picker(l("外观", "Appearance"), selection: selection("theme", "auto")) {
            Text(l("跟随系统", "System")).tag("auto")
            Text(l("浅色", "Light")).tag("light")
            Text(l("深色", "Dark")).tag("dark")
          }
          if !errorMessage.isEmpty {
            Text(errorMessage).font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
          }
        }.disabled(saving || (model.state["busy"] as? Bool ?? true))
        Section {
          Toggle(l("在高级设置中展开预览", "Expand preview in advanced settings"), isOn: $expanded)
        }
      }.formStyle(.grouped)
    case .preview:
      Form {
        Section {
          Picker(l("快捷键缩放步长", "Keyboard zoom step"), selection: $zoomStep) {
            ForEach([5, 10, 25], id: \.self) { Text("\($0)%").tag($0) }
          }
        } footer: {
          Text(l("鼠标悬停在预览窗口上时，按 ⌘+ 放大，按 ⌘− 缩小。每按一次，缩放比例就增加或减少 \(zoomStep) 个百分点。",
                 "Hover over the preview and press ⌘+ to zoom in or ⌘− to zoom out. Each press changes the zoom by \(zoomStep) percentage points."))
            .fixedSize(horizontal: false, vertical: true)
            .contentTransition(.opacity).studioMotion(on: zoomStep)
        }
        Section {
          Toggle(l("调整参数时自动显示左右对比", "Automatically compare when editing"), isOn: $automaticComparison)
          Toggle(l("显示「调整前」和「调整后」标签", "Show Before and After labels"), isOn: $showLabels)
        } footer: {
          Text(l("点预览左下角的对比图标，拖动分界线即可查看调整前后的区别。", "You can also click the comparison icon and drag the divider."))
        }
      }.formStyle(.grouped)
    case .about: StudioAboutView(model: model, close: close)
    }
  }

  private func selection(_ key: String, _ fallback: String) -> Binding<String> {
    Binding(get: { preferences[key] ?? fallback }, set: { value in
      guard !saving else { return }
      var next = preferences; next[key] = value
      saving = true; errorMessage = ""
      model.send("preferences", next)
    })
  }
}
