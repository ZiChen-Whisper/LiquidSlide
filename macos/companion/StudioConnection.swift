import SwiftUI

struct StudioConnectionView: View {
  @ObservedObject var model: StudioModel
  let title: String
  let detail: String
  let canRetry: Bool
  let retry: () -> Void

  var body: some View {
    VStack(spacing: 14) {
      Image(nsImage: NSApp.applicationIconImage)
        .resizable().frame(width: 76, height: 76)
        .accessibilityHidden(true)
      Text(title).font(.title3.weight(.semibold))
      Text(detail)
        .font(.callout).foregroundStyle(.secondary)
        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: 252)
      StudioDocumentPicker(model: model).frame(maxWidth: 300)
      if canRetry {
        Button(action: retry) { Label("重新连接", glyph: "rotate-cw") }
          .buttonStyle(.glass).buttonBorderShape(.capsule).padding(.top, 6)
      }
    }
    .padding(24)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Color(nsColor: .windowBackgroundColor))
  }
}

private struct DocumentWindows: Decodable {
  let windows: [String]
  let current: String?
}

// The visible trigger stays in SwiftUI. AppKit owns menu tracking, keyboard
// navigation, checkmarks, scrolling and selection, including when offline.
@MainActor final class StudioAnchor: NSObject {
  weak var view: NSView?
  private var selected: String?
  @objc private func choose(_ sender: NSMenuItem) { selected = sender.representedObject as? String }

  func present(_ rows: [(key: String, title: String)], current: String?, notice: String?, prefix: String) -> String? {
    guard let view, let window = view.window, window.isVisible, window.isKeyWindow else { return nil }
    selected = nil
    let menu = NSMenu()
    menu.autoenablesItems = false
    menu.minimumWidth = view.bounds.width
    if let notice {
      menu.addItem(withTitle: notice, action: nil, keyEquivalent: "").isEnabled = false
      if !rows.isEmpty { menu.addItem(.separator()) }
    }
    var checked: NSMenuItem?
    for row in rows {
      let item = menu.addItem(withTitle: row.title, action: #selector(choose(_:)), keyEquivalent: "")
      item.target = self
      item.representedObject = row.key
      item.toolTip = row.key.components(separatedBy: "\u{1e}").first
      item.setAccessibilityLabel(prefix + row.title)
      if row.key == current { item.state = .on; checked = item }
    }
    let point = NSPoint(x: view.bounds.minX, y: view.isFlipped ? view.bounds.maxY : view.bounds.minY)
    menu.popUp(positioning: checked, at: checked == nil ? point : NSPoint(x: 0, y: view.bounds.midY), in: view)
    return selected
  }
}

struct StudioAnchorReader: NSViewRepresentable {
  let anchor: StudioAnchor
  final class Marker: NSView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
  }
  func makeNSView(context: Context) -> Marker { Marker() }
  func updateNSView(_ view: Marker, context: Context) { anchor.view = view }
}

struct StudioDocumentPicker: View {
  @ObservedObject var model: StudioModel
  @StudioState private var anchor = StudioAnchor()
  @StudioState private var loading = false
  @StudioState private var switchError = ""
  private func l(_ zh: String, _ en: String) -> String { model.english ? en : zh }
  private func name(_ key: String) -> String {
    let parts = key.components(separatedBy: "\u{1e}")
    return ((parts.first ?? key) as NSString).lastPathComponent
  }
  private var label: String {
    if let key = model.switchingTo { return name(key) }
    if let key = model.documentKey { return name(key) }
    return l("选择 PowerPoint 窗口", "Choose a PowerPoint window")
  }
  private var connected: Bool {
    !model.offline && model.switchingTo == nil && model.documentKey != nil && model.state["settings"] != nil
  }
  private var status: String {
    if model.switchingTo != nil { return l("连接中", "Connecting") }
    if model.movedDocument != nil || model.issue == .missing && model.documentKey != nil { return l("待确认", "Confirm") }
    if model.offline { return l("未连接", "Offline") }
    return connected ? l("已连接", "Connected") : l("连接中", "Connecting")
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack(spacing: 10) {
        HStack(spacing: 5) {
          if !connected && !model.offline { ProgressView().controlSize(.mini) }
          else { Circle().fill(connected ? Color.green : .orange).frame(width: 6, height: 6) }
          Text(connected ? model.dockNotice ?? status : status).contentTransition(.opacity)
            .font(.caption.weight(.medium)).foregroundStyle(.secondary)
        }.fixedSize().help(model.connectionNotice ?? (model.dockNotice != nil ? model.dockHelp : status))
        Button { switchError = ""; model.showDocuments = true } label: {
          HStack(spacing: 6) {
            Text(label).lineLimit(1).truncationMode(.middle).contentTransition(.opacity)
            Spacer(minLength: 0)
            if loading { ProgressView().controlSize(.mini) }
            else { StudioGlyph("chevron-right", size: 13).rotationEffect(.degrees(90)) }
          }.frame(maxWidth: .infinity)
        }.buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small).buttonSizing(.flexible)
          .background(StudioAnchorReader(anchor: anchor))
          .accessibilityLabel(l("连接文稿", "Connected presentation") + " " + label)
          .help(model.connectionNotice ?? model.documentKey?.components(separatedBy: "\u{1e}").first ?? label)
          .disabled(model.switchingTo != nil || model.batchRunning || loading)
      }
      if !switchError.isEmpty {
        Text(switchError).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      }
    }
    .studioMotion(on: status)
    .studioMotion(on: label)
    .studioMotion(on: model.dockNotice)
    .studioMotion(on: switchError)
    .studioMotion(on: loading)
    .task(id: model.showDocuments) {
      let requested = model.showDocuments
      if requested || (model.documentKey == nil && !model.offline) { await reload(present: requested) }
    }
    .task(id: model.switchingTo) {
      guard model.switchingTo != nil else { return }
      do { try await Task.sleep(for: .seconds(35)) } catch { return }
      guard !Task.isCancelled else { return }
      model.switchingTo = nil
      switchError = l("连接尚未完成。请在目标文稿的「开始」中点击「连接 LiquidSlide」。", "Choose Home → Connect LiquidSlide in the target window.")
    }
  }

  private func reload(present: Bool) async {
    loading = present
    defer { if !Task.isCancelled { loading = false; if present { model.showDocuments = false } } }
    do {
      let data = try await panelRequest("documents", ["client":model.sessionClient])
      let list = try JSONDecoder().decode(DocumentWindows.self, from: data)
      guard !Task.isCancelled, model.switchingTo == nil else { return }
      if let current = list.current {
        model.documentKey = current
        if model.issue != nil && model.movedDocument == nil { model.issue = nil; model.send("refresh") }
      } else { model.issue = .missing }
      guard present, !model.batchRunning else { return }
      let groups = Dictionary(grouping: list.windows, by: name)
      let rows: [(key: String, title: String)] = list.windows.map { key in
        let file = name(key)
        guard groups[file, default: []].count > 1 else { return (key, file) }
        return (key, key.replacingOccurrences(of: "\u{1e}", with: " · "))
      }
      loading = false
      let notice = rows.isEmpty ? l("没有打开的演示文稿", "No open presentations") : nil
      let choice = anchor.present(rows, current: connected ? model.documentKey : nil, notice: notice,
                                  prefix: l("连接 ", "Connect to "))
      if let choice, !Task.isCancelled { select(choice) }
    } catch {
      guard !Task.isCancelled else { return }
      switchError = failure(error)
    }
  }

  private func failure(_ reason: Error) -> String {
    if let rejection = reason as? PanelRejection {
      if rejection.error.contains("自动化") {
        model.issue = .denied
        return model.connectionNotice ?? rejection.error
      }
      if rejection.error == "无法读取 PowerPoint 窗口。" { model.issue = .unreadable }
      return model.english ? "PowerPoint could not access this window. Open the menu again." : rejection.error
    }
    model.issue = .service
    return l("本地服务未响应，请重新连接。", "The local service is unavailable. Reconnect to try again.")
  }

  private func select(_ key: String) {
    guard model.switchingTo == nil else { return }
    if key == model.documentKey && !model.offline {
      model.showDocuments = false
      return
    }
    switchError = ""
    model.switchingTo = key
    model.showDocuments = false
    Task {
      do { _ = try await panelRequest("switch", ["client":model.sessionClient, "windowKey":key]) }
      catch {
        guard model.switchingTo == key else { return }
        model.switchingTo = nil
        switchError = failure(error)
      }
    }
  }
}
