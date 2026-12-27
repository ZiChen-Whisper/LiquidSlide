import AppKit
import Combine

@MainActor
final class StudioModel: ObservableObject {
  @Published var state: [String: Any] = [:]
  // Associate a discrete material change with its rendered frame, not the earlier
  // settings message. Consecutive frames from a slider keep the same identity.
  private(set) var previewPresetID: String?
  @Published var preview: NSImage?
  @Published var baselinePreview: NSImage?
  @Published var draftPreview: NSImage?
  @Published var settingsPane = StudioSettingsPane.general
  @Published var showTitlePreview = false
  @Published var returnToPreview = 0
  var readyStart: Date?
  var lastStage = "open"
  func markReady() {
    guard let start = readyStart else { return }
    StudioMetrics.add("ready", Date().timeIntervalSince(start)*1000)
    lastStage = "ready"; readyStart = nil
  }
  var recovering = false
  var lastRecovery = Date.distantPast
  @Published var movedDocument: String?
  var sessionClient = UUID().uuidString
  @Published var documentKey: String?
  @Published var switchingTo: String?
  enum ConnectionIssue { case service, missing, denied, unreadable }
  @Published var issue: ConnectionIssue? {
    didSet { if issue != nil && batchRunning { send("cancelGlass") } }
  }
  @Published var showDocuments = false
  @Published var tool: StudioTool?
  @Published var batch: [String: Any] = [:]
  @Published var transfer: [String: Any] = [:]
  @Published var batchRunning = false
  @Published var canUndoImport = false
  var offline: Bool { issue != nil || movedDocument != nil }
  var connectionNotice: String? {
    if let movedDocument { return english ? "File changed to \(movedDocument). Confirm the window above." : "文稿已另存为「\(movedDocument)」，请在上方确认新窗口。" }
    if switchingTo != nil { return english ? "Waiting for PowerPoint to connect…" : "正在等待 PowerPoint 连接…" }
    switch issue {
    case .denied:
      return english ? "Allow PowerPoint in System Settings → Privacy & Security → Automation, then reconnect." :
        "请在系统设置 → 隐私与安全性 → 自动化中允许本地服务控制 PowerPoint，然后重新连接。"
    case .service:
      return english ? "Connection lost. Choose a window above to reconnect." : "连接已断开，请在上方选择窗口重新连接。"
    case .missing:
      if let path = documentKey?.components(separatedBy:"\u{1e}").first {
        let file = (path as NSString).lastPathComponent
        return english ? "“\(file)” closed or changed. Choose a window above." : "「\(file)」已关闭或另存，请在上方确认文稿。"
      }
      return english ? "Choose an open PowerPoint window above." : "请在上方选择要连接的 PowerPoint 窗口。"
    case .unreadable:
      return english ? "PowerPoint windows are unavailable. Open the window menu again." : "暂时无法读取 PowerPoint 窗口，请重新打开上方的窗口菜单。"
    case nil: return nil
    }
  }
  func didConnect(_ key: String?) {
    movedDocument = nil
    documentKey = key
    issue = nil
    switchingTo = nil
    showDocuments = false
  }
  @Published var canDock = false
  @Published var docking = false
  @Published var dockNotice: String?
  private var dismissDockNotice: Task<Void, Never>?
  func showDockStatus(_ title: String, _ detail: String, pending: Bool) {
    dismissDockNotice?.cancel()
    docking = pending
    let englishTitle = [
      "正在并排":"Docking…", "已并排":"Docked", "文稿窗口已移动":"Window moved",
      "文稿已恢复":"Reconnected", "正在放映":"Presenting", "退出全屏后并排":"Exit full screen",
      "需要授权":"Access required", "空间不足":"Not enough space", "未定位文稿":"No window",
      "服务未连接":"Offline", "重试并排":"Retry docking"
    ][title] ?? "Dock beside PowerPoint"
    dockHelp = english ? englishTitle : title + " " + detail
    dockNotice = english ? englishTitle : pending ? "正在并排…" : title
    if !pending {
      dismissDockNotice = Task { [weak self] in
        do { try await Task.sleep(for: .seconds(title == "已并排" ? 1.4 : 3)) } catch { return }
        self?.dockNotice = nil
      }
    }
  }
  @Published var dockHelp = "与 PowerPoint 并排"
  var english: Bool { (state["preferences"] as? [String: Any])?["language"] as? String == "en" }
  var present: ((StudioDestination) -> Void)?
  @Published var ribbonLibraryOpen = false
  @Published var preventLibraryClose = false
  @Published var libraryWritePending = false
  @Published var saveWritePending = false
  var dispatch: ((String, [String: Any]) -> Void)?
  func send(_ name: String, _ args: [String: Any] = [:]) { dispatch?(name, args) }
  func receive(_ message: [String: Any]) {
    switch message["type"] as? String {
    case "measurement":
      guard let stage = message["stage"] as? String, ["preview","apply"].contains(stage),
            let ms = message["milliseconds"] as? Double else { return }
      StudioMetrics.add(stage,ms)
      lastStage = stage
    case "batch":
      batch = message
      batchRunning = ["reading","running"].contains(message["phase"] as? String ?? "")
    case "transfer":
      transfer = message
      if message["phase"] as? String == "finished" { canUndoImport = (message["count"] as? Int ?? 0) > 0 }
      if message["phase"] as? String == "undone" { canUndoImport = false }
    case "documentChanged":
      guard let name = message["file"] as? String, !name.isEmpty else { return }
      if batchRunning { send("cancelGlass") }
      movedDocument = (name as NSString).lastPathComponent
      if !batchRunning { showDocuments = true }
    case "state":
      if let next = message["state"] as? [String: Any] { state = next; if next["settings"] != nil { markReady() } }
    case "baselinePreview":
      if let raw = message["image"] as? String, let comma = raw.firstIndex(of: ","),
         let data = Data(base64Encoded: String(raw[raw.index(after: comma)...])) {
        baselinePreview = NSImage(data: data)
      } else { baselinePreview = nil }
    case "preview", "draftPreview":
      let draft = message["type"] as? String == "draftPreview"
      guard let raw = message["image"] as? String, let comma = raw.firstIndex(of: ","),
            let data = Data(base64Encoded: String(raw[raw.index(after: comma)...])) else {
        if draft { draftPreview = nil } else { preview = nil }
        return
      }
      if draft { draftPreview = NSImage(data: data) }
      else {
        previewPresetID = state["activePresetId"] as? String
        preview = NSImage(data: data)
      }
    case "error": state["status"] = message["message"] as? String
    default: break
    }
  }
}
