import AppKit

private struct WindowReply: Decodable {
  let state: String
  let bounds: [Int]?
  var rect: CGRect? {
    guard let b = bounds, b.count == 4, b[2] > b[0], b[3] > b[1] else { return nil }
    return CGRect(x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1])
  }
}

private final class ReplyBox: @unchecked Sendable {
  var reply = WindowReply(state: "OFFLINE", bounds: nil)
}

private final class WindowService: @unchecked Sendable {
  let client: String
  let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
  init(_ client: String) { self.client = client }
  deinit { session.finishTasksAndInvalidate() }
  func call(_ action: String, expected: [Int]? = nil, proposed: [Int]? = nil) -> WindowReply {
    var request = URLRequest(
      url: URL(string: PanelSession.origin + "/api/panel/window")!,
      cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
    request.httpMethod = "POST"
    request.setValue(PanelSession.origin, forHTTPHeaderField: "Origin")
    request.setValue("1", forHTTPHeaderField: "X-LiquidSlide")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    struct Body: Encodable {
      let action: String, client: String
      let expected: [Int]?, proposed: [Int]?
    }
    request.httpBody = try? JSONEncoder().encode(
      Body(action: action, client: client, expected: expected, proposed: proposed))
    let done = DispatchSemaphore(value: 0)
    let box = ReplyBox()
    let task = session.dataTask(with: request) { data, response, _ in
      if let data, (response as? HTTPURLResponse)?.statusCode == 200,
        let reply = try? JSONDecoder().decode(WindowReply.self, from: data)
      {
        box.reply = reply
      }
      done.signal()
    }
    task.resume()
    done.wait()
    return box.reply
  }
}

@MainActor final class Dock {
  private let panel: NSPanel
  private let worker = DispatchQueue(label: "org.liquidslide.window", qos: .userInitiated)
  private let service: WindowService
  private let status: (String, String, Bool) -> Void
  var connectionChanged: ((StudioModel.ConnectionIssue?) -> Void)?
  private var timer: Timer?
  private var checking = false, docking = false, stopped = false, attached = false
  private var lastBounds: [Int]?
  private var lastDockFrame: NSRect?
  private var hiddenForSlideshow = false
  private var lastProbe = Date.distantPast
  init(panel: NSPanel, session: PanelSession, status: @escaping (String, String, Bool) -> Void) {
    self.panel = panel
    self.service = WindowService(session.client)
    self.status = status
  }
  private func flip(_ rect: CGRect) -> CGRect {
    CGRect(
      x: rect.minX, y: (NSScreen.screens.first?.frame.maxY ?? 0) - rect.maxY, width: rect.width,
      height: rect.height)
  }
  private func area(_ r: CGRect) -> CGFloat { r.isNull ? 0 : r.width * r.height }

  func start() {
    guard !stopped, !docking else { return }
    docking = true
    status("正在并排", "正在定位对应的 PowerPoint 文稿窗口。", true)
    // Restore just the panel immediately if it was dragged away. Revalidate
    // PowerPoint asynchronously before touching the presentation window.
    if attached, let frame = lastDockFrame, frame != panel.frame,
       NSScreen.screens.contains(where: { $0.visibleFrame.insetBy(dx: -2, dy: -2).contains(frame) }) {
      panel.moveStudioWindow(to: frame)
    }
    // A manual request during a background probe owns its pending result.
    guard !checking else { return }
    checking = true
    let service = self.service
    worker.async { [weak self] in
      let reply = service.call("inspect")
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        self.attach(reply)
      }
    }
  }

  private func present() {
    panel.makeKeyAndOrderFront(nil)
    NSApp.activate()
  }

  private func failed(_ state: String) {
    checking = false
    attached = false
    let detail: (String, String)
    switch state {
    case "DENIED":
      detail = ("需要授权", "请允许 LiquidSlide 本地服务控制 Microsoft PowerPoint，然后在该文稿中重新打开工作台。")
    case "EMPTY", "MISSING":
      detail = ("未定位文稿", "请回到目标文稿并点击「打开工作台」，以重新关联窗口。")
    case "NARROW": detail = ("空间不足", "请扩大桌面可用空间，再点此并排。")
    case "FULLSCREEN": detail = ("退出全屏后并排", "请先退出 PowerPoint 全屏，然后点此并排。")
    case "MOVED": detail = ("重试并排", "文稿窗口的位置已改变，点此按当前位置并排。")
    case "OFFLINE": detail = ("服务未连接", "请检查本地服务后点此重试并排。")
    default: detail = ("重试并排", "PowerPoint 暂未能调整窗口。点击重试，或继续使用当前独立面板。")
    }
    docking = false
    status(detail.0, detail.1, false)
    reportConnection(state)
    present()
  }

  private func reportConnection(_ state: String) {
    switch state {
    case "MISSING", "EMPTY": connectionChanged?(.missing)
    case "DENIED": connectionChanged?(.denied)
    case "OFFLINE": connectionChanged?(.service)
    case "ERROR": connectionChanged?(.unreadable)
    case "WINDOW": connectionChanged?(nil)
    default: break
    }
  }

  private func attach(_ reply: WindowReply) {
    guard !stopped else { return }
    if reply.state == "SHOW" {
      checking = false
      docking = false
      status("正在放映", "退出放映后可重新并排。", false)
      hiddenForSlideshow = true
      panel.orderOut(nil)
      watch()
      return
    }
    guard let rect = reply.rect, let prior = reply.bounds else {
      failed(reply.state)
      return
    }
    let current = flip(rect)
    guard
      let display = NSScreen.screens.max(by: {
        area($0.frame.intersection(current)) < area($1.frame.intersection(current))
      })
    else {
      failed("ERROR")
      return
    }
    let frame = display.visibleFrame
    if abs(current.height - display.frame.height) < 3
      && abs(current.width - display.frame.width) < 3
    {
      failed("FULLSCREEN")
      return
    }
    let width: CGFloat = 332
    let gap: CGFloat = 5
    @discardableResult func place(beside ppt: CGRect) -> NSRect {
      let height = min(max(ppt.height, 430), frame.height)
      let y = min(max(frame.minY, ppt.maxY - height), frame.maxY - height)
      let target = NSRect(x: ppt.maxX + gap, y: y, width: width, height: height)
      panel.moveStudioWindow(to: target)
      return target
    }
    let service = self.service
    func position(_ result: WindowReply) {
      guard !stopped else { return }
      guard let bounds = result.rect else {
        failed(result.state)
        return
      }
      let ppt = flip(bounds)
      guard ppt.maxX + gap + width <= frame.maxX + 2 else {
        worker.async { [service] in _ = service.call("release") }
        failed("NARROW")
        return
      }
      lastDockFrame = place(beside: ppt)
      checking = false
      attached = true
      lastBounds = result.bounds
      reportConnection(result.state)
      docking = false
      status("已并排", "PowerPoint 在左，工作台在右。点击可按当前窗口位置重新并排。", false)
      present()
      watch()
    }
    if current.maxX + gap + width <= frame.maxX {
      position(reply)
      return
    }
    var left = current
    left.size.width = min(current.width, frame.width - width - gap)
    guard left.width >= 560 else {
      failed("NARROW")
      return
    }
    left.origin.x = min(max(frame.minX, current.minX), frame.maxX - width - gap - left.width)
    // Show the editor at its final position while PowerPoint finishes reserving the space.
    place(beside: left)
    panel.orderFront(nil)
    let proposed = flip(left)
    let edges = [proposed.minX, proposed.minY, proposed.maxX, proposed.maxY].map {
      Int($0.rounded())
    }
    worker.async {
      let result = service.call("dock", expected: prior, proposed: edges)
      DispatchQueue.main.async { position(result) }
    }
  }

  private func watch() {
    timer?.invalidate()
    timer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated { self?.poll() }
    }
  }
  private func poll() {
    guard !stopped, !checking else { return }
    if !panel.occlusionState.contains(.visible) && !hiddenForSlideshow && Date().timeIntervalSince(lastProbe) < 9 { return }
    lastProbe = Date()
    checking = true
    let service = self.service
    worker.async { [weak self] in
      let result = service.call("inspect")
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        if self.docking {
          self.attach(result)
          return
        }
        self.checking = false
        self.reportConnection(result.state)
        if result.state == "SHOW" {
          self.hiddenForSlideshow = true
          self.panel.orderOut(nil)
          return
        }
        if self.hiddenForSlideshow {
          self.hiddenForSlideshow = false
          if !self.attached {
            self.attach(result)
            return
          }
          self.panel.orderFront(nil)
        }
        if result.state == "MISSING" || result.state == "EMPTY" {
          // PowerPoint can temporarily omit windows during a desktop transition.
          // Keep inspecting the bound key only. Never attach to the front document here.
          if self.attached {
            self.attached = false
            self.status("未定位文稿", "请在工作台的文稿菜单中选择另一个窗口。", false)
          }
          return
        }
        if result.state == "WINDOW", !self.attached {
          self.attached = true
          self.status("文稿已恢复", "点击可重新并排。", false)
        }
        if result.state == "WINDOW", self.attached, self.lastBounds != result.bounds {
          self.lastDockFrame = nil
          self.lastBounds = result.bounds
          self.status("文稿窗口已移动", "点此重新将工作台停靠在它右侧。", false)
        }
      }
    }
  }
  func stop() {
    guard !stopped else { return }
    stopped = true
    timer?.invalidate()
    worker.sync { _ = service.call("release") }
  }
}
