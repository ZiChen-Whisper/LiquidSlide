import AppKit
import WebKit
import SwiftUI

private final class RenderingView: WKWebView {
  override var acceptsFirstResponder: Bool { false }
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
  override func accessibilityChildren() -> [Any]? { [] }
}


@MainActor
final class Controller: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandler {
  private var panel: NSPanel!
  private let feedback = RibbonFeedback()
  private var pending: PanelSession?
  private var active: PanelSession?
  private var browser: WKWebView?
  private var selectionClock: Task<Void, Never>?
  private var studio: StudioModel?
  private var auxiliary: StudioPanels?
  private var titleToolbar: StudioToolbar?
  private var dock: Dock?
  private var handshake: Task<Void, Never>?
  private var destination: StudioDestination?
  private typealias RibbonTrigger = (anchor: RibbonPresetPopover.Placement?, gesture: RibbonPresetPopover.Gesture)
  private var ribbonTrigger: RibbonTrigger?
  private var startupRequests: [(PanelSession, RibbonTrigger?)] = []
  private var pendingCommands = 0
  private var bootstrap: Task<Void,Never>?
  private var standaloneIdle = false
  private var closed = false
  private let drafts = StudioDrafts()

  private func openDestination() {
    guard let destination, let auxiliary else { return }
    if destination == .library, case .document? = ribbonTrigger?.anchor,
       studio?.state["preferences"] == nil {
      // The first state message provides the ribbon language on a cold launch.
      return
    }
    self.destination = nil
    if destination == .library {
      if studio?.preventLibraryClose == true, studio?.ribbonLibraryOpen == false {
        panel.makeKeyAndOrderFront(nil)
        return
      }
      if let ribbonTrigger, let anchor = ribbonTrigger.anchor { auxiliary.showShortcuts(at: anchor.buttonFrame(english: studio?.english == true), gesture: ribbonTrigger.gesture) }
    } else {
      auxiliary.show(destination)
    }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    makeMenus()
    panel = NSPanel(
      contentRect: NSRect(x: 0, y: 0, width: 332, height: 700),
      styleMask: [.titled, .closable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
    panel.title = "LiquidSlide"
    panel.titleVisibility = .hidden
    panel.animationBehavior = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? .none : .utilityWindow
    panel.isReleasedWhenClosed = false
    panel.hidesOnDeactivate = false
    panel.minSize = NSSize(width: 300, height: 430)
    panel.delegate = self
    if let f = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame {
      let height = min(720, f.height - 20)
      panel.setFrame(
        NSRect(x: f.maxX - 342, y: f.midY - height / 2, width: 332, height: height), display: false)
    }
    NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(hostTerminated(_:)),
      name: NSWorkspace.didTerminateApplicationNotification, object: nil)
    for (session, trigger) in startupRequests { connect(session, trigger: trigger) }
    startupRequests.removeAll()
  }

  @objc private func hostTerminated(_ note: Notification) {
    let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
    if app?.bundleIdentifier?.lowercased() == "com.microsoft.powerpoint", !panel.isVisible,
       auxiliary?.hasWindows != true { NSApp.terminate(nil) }
  }

  func applicationOpenUntitledFile(_ sender: NSApplication) -> Bool {
    if panel != nil && pending == nil { NSApp.setActivationPolicy(.regular); instructions() }
    return true
  }

  private func enterStandbyIfIdle() {
    guard standaloneIdle, pendingCommands == 0, !panel.isVisible,
          auxiliary?.hasWindows != true else { return }
    // A ribbon mouse-down dismisses the picker before Office delivers its URL.
    // Stay available for that next command without a Dock icon or visible window.
    NSApp.setActivationPolicy(.accessory)
  }

  func application(_ application: NSApplication, open urls: [URL]) {
    for url in urls where url.host == "feedback" && url.scheme == "liquidslide" {
      feedback.receive(url, english:studio?.english ?? (Locale.preferredLanguages.first?.hasPrefix("en") == true))
    }
    for url in urls where url.host == "activate" && url.scheme == "liquidslide" {
      let nonce = url.lastPathComponent
      guard UUID(uuidString: nonce) != nil, url.absoluteString == "liquidslide://activate/" + nonce else { continue }
      if bootstrap == nil {
        bootstrap = Task { [weak self] in
          await connectUnboundPresentation(nonce)
          self?.bootstrap = nil
        }
      }
    }
    for session in urls.compactMap(PanelSession.init) {
      let trigger: RibbonTrigger? = session.destination == "library" ? (RibbonPresetPopover.ribbonAnchor(), .init()) : nil
      pending = session
      if panel == nil { startupRequests.append((session, trigger)) }
      else { connect(session, trigger: trigger) }
    }
  }

  private func connect(_ session: PanelSession, trigger: RibbonTrigger? = nil) {
    standaloneIdle = false
    let requested = StudioMetrics.launched || Date().timeIntervalSince(StudioMetrics.start) > 10
      ? Date() : StudioMetrics.start
    let previous = handshake
    handshake = Task { [weak self] in
      await previous?.value
      guard !Task.isCancelled else { return }
      do {
        let status = try await panelStatus(session, ribbonWindow: trigger != nil && trigger?.anchor == nil)
        guard let self, !Task.isCancelled, !self.closed else { return }
        guard status.active else {
          if self.active != nil && self.active != session {
            self.pending = self.active
            return
          }
          self.detach()
          self.message("面板会话已结束", "请在目标演示文稿的 LiquidSlide 功能区点击「打开工作台」。", retry: false)
          return
        }
        if self.active != session {
          self.detach()
          self.panel.orderOut(nil)
        }
        self.active = session
        self.standaloneIdle = false
        if let trigger {
          let button = trigger.anchor ?? .document(
            status.ribbonWindow.map(RibbonPresetPopover.appKitRect) ?? NSScreen.screens.first?.visibleFrame ?? .zero)
          self.ribbonTrigger = (button, trigger.gesture)
        }
        if session.destination == nil { NSApp.setActivationPolicy(.regular) }
        self.destination = session.destination.flatMap(StudioDestination.init(rawValue:))
        if self.browser == nil { self.load(session) }
        if session.destination == nil {
          StudioMetrics.add(StudioMetrics.launched ? "warm" : "cold", Date().timeIntervalSince(requested)*1000)
          StudioMetrics.launched = true
          self.studio?.readyStart = requested
          if self.studio?.state["settings"] != nil { self.studio?.markReady() }
        }
        self.studio?.didConnect(status.windowKey)
        if self.destination != nil {
          self.openDestination()
        } else {
          if self.dock == nil {
            self.dock = Dock(panel: self.panel, session: session) { [weak self] title, detail, pending in
              self?.studio?.showDockStatus(title, detail, pending: pending)
            }
            self.dock?.connectionChanged = { [weak self] issue in
              guard let model = self?.studio, model.switchingTo == nil else { return }
              if issue == .service, self?.panel.occlusionState.contains(.visible) == true { model.tryRecovery() }
              guard model.issue != issue else { return }
              model.issue = issue
              if issue == nil { model.send("refresh") }
            }
          }
          self.dock?.start()
          if self.panel.isVisible { self.panel.makeKeyAndOrderFront(nil); NSApp.activate() }
        }
      } catch {
        guard let self, !Task.isCancelled, !self.closed else { return }
        if self.active != nil && self.active != session {
          self.pending = self.active
          return
        }
        self.message("无法连接本地服务", "请确认 LiquidSlide 已安装，然后重新连接。", retry: true)
      }
    }
  }

  private func load(_ session: PanelSession) {
    clearBrowser()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.userContentController.add(self, name: "liquidStudio")
    config.userContentController.addUserScript(WKUserScript(source: "window.liquidStudioDrivesSelection = true",
      injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let view = RenderingView(frame: .zero, configuration: config)
    view.setAccessibilityElement(false)
    let model = StudioModel()
    model.sessionClient = session.client
    studio = model
    let auxiliary = StudioPanels(parent: panel, model: model)
    self.auxiliary = auxiliary
    auxiliary.didCloseLast = { [weak self] in
      guard let self, !self.panel.isVisible else { return }
      self.standaloneIdle = true
      DispatchQueue.main.async { self.enterStandbyIfIdle() }
    }
    model.present = { [weak auxiliary] in auxiliary?.show($0) }
    model.canDock = true
    installToolbar(model)
    model.dispatch = { [weak self, weak view, weak model] name, arguments in
      guard let self, let view, self.browser === view, self.active == session else { return }
      self.pendingCommands += 1
      view.callAsyncJavaScript(
        "return await window.liquidStudioCommand(name, args)",
        arguments: ["name": name, "args": arguments], in: nil, in: .page
      ) { result in
        self.pendingCommands -= 1
        defer { self.enterStandbyIfIdle() }
        guard self.browser === view else { return }
        if case .failure(let error) = result { model?.receive(["type": "error", "message": error.localizedDescription]) }
      }
    }
    view.navigationDelegate = self
    view.allowsBackForwardNavigationGestures = false
    browser = view
    // The render engine needs a laid-out viewport for WebGPU snapshots. Only the
    // SwiftUI inspector participates in window input and accessibility.
    let container = NSView(frame: panel.contentLayoutRect)
    // Editing the adjacent slide gives PowerPoint keyboard focus. Keep the inspector legible.
    let editor = NSHostingView(rootView: StudioView(model: model).environment(\.appearsActive, true))
    editor.sizingOptions = []
    for child in [view as NSView, editor] {
      child.frame = container.bounds
      child.autoresizingMask = [.width, .height]
      container.addSubview(child)
    }
    container.setAccessibilityChildren([editor])
    panel.contentView = container
    panel.makeFirstResponder(editor)
    // WebKit can suspend page timers beneath the visible SwiftUI inspector or a popover.
    selectionClock = Task { [weak self, weak view] in
      while !Task.isCancelled {
        let occluded = self?.panel.occlusionState.contains(.visible) != true && self?.auxiliary?.hasWindows != true
        try? await Task.sleep(for: .milliseconds(occluded ? 4800 : 800))
        guard !Task.isCancelled, let self, let view, self.browser === view else { return }
        guard self.panel.isVisible || self.auxiliary?.hasWindows == true else { continue }
        _ = try? await view.callAsyncJavaScript("return await window.liquidStudioPoll?.()",
          arguments: [:], in: nil, contentWorld: .page)
      }
    }
    view.load(URLRequest(url: session.page, cachePolicy: .reloadIgnoringLocalCacheData))
  }

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let browser, message.webView === browser, message.frameInfo.isMainFrame,
      active?.allows(browser.url, response: true) == true,
      let event = message.body as? [String: Any]
    else { return }
    if event["type"] as? String == "error", studio?.state["settings"] == nil,
       let detail = event["message"] as? String {
      self.message("工作台未能载入", detail, retry: true)
    } else {
      studio?.receive(event)
      if let studio, event["type"] as? String == "state" { drafts.observe(studio) }
      openDestination()
    }
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    let allowed =
      webView === browser && action.targetFrame?.isMainFrame == true
      && active?.allows(action.request.url) == true
    decisionHandler(allowed ? .allow : .cancel)
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    guard webView === browser, response.isForMainFrame,
      active?.allows(response.response.url, response: true) == true
    else {
      decisionHandler(.cancel)
      return
    }
    let code = (response.response as? HTTPURLResponse)?.statusCode ?? 0
    let valid =
      (200..<300).contains(code) && response.canShowMIMEType
      && response.response.mimeType == "text/html"
    decisionHandler(valid ? .allow : .cancel)
    if !valid { pageFailure(webView) }
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    if (error as NSError).code != NSURLErrorCancelled { pageFailure(webView) }
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    if (error as NSError).code != NSURLErrorCancelled { pageFailure(webView) }
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { pageFailure(webView) }

  private func pageFailure(_ view: WKWebView) {
    guard browser === view else { return }
    message("工作台未能载入", "请检查 LiquidSlide 本地服务，然后重新连接。", retry: true)
  }

  @objc private func showSettings() { auxiliary?.show(.preferences) }

  @objc private func redock() { dock?.start() }

  @objc private func refreshPreview() {
    guard let studio else { retry(); return }
    guard studio.switchingTo == nil else { return }
    if studio.offline { studio.showDocuments = true } else { studio.send("refresh") }
  }

  @objc private func retry() {
    guard let session = pending ?? active else {
      instructions()
      return
    }
    clearBrowser()
    connect(session)
  }

  private func clearBrowser() {
    selectionClock?.cancel()
    selectionClock = nil
    auxiliary?.didCloseLast = nil
    auxiliary?.closeAll()
    auxiliary = nil
    studio?.present = nil
    studio?.dispatch = nil
    studio = nil
    browser?.configuration.userContentController.removeScriptMessageHandler(forName: "liquidStudio")
    browser?.navigationDelegate = nil
    browser?.stopLoading()
    browser?.removeFromSuperview()
    browser = nil
  }

  private func detach() {
    clearBrowser()
    dock?.stop()
    dock = nil
    destination = nil
    active = nil
  }
  private func installToolbar(_ model: StudioModel) {
    titleToolbar = StudioToolbar(window: panel, model: model,
      redock: { [weak self] in self?.redock() })
  }
  private func instructions() {
    message("从 PowerPoint 打开", "在目标演示文稿的 LiquidSlide 功能区点击「打开工作台」。", retry: false)
  }

  private func message(_ title: String, _ detail: String, retry canRetry: Bool) {
    clearBrowser()
    if let pending, let name = pending.destination, let kind = StudioDestination(rawValue: name), !panel.isVisible {
      let alert = NSAlert()
      alert.messageText = kind.title(english: false)
      alert.informativeText = detail
      if canRetry { alert.addButton(withTitle: "重新连接") }
      alert.addButton(withTitle: "关闭")
      NSApp.activate()
      let result = alert.runModal()
      if canRetry && result == .alertFirstButtonReturn { retry() }
      else { NSApp.terminate(nil) }
      return
    }
    let disconnected = StudioModel()
    disconnected.issue = .service
    installToolbar(disconnected)
    let content = StudioConnectionView(model: disconnected, title: title, detail: detail, canRetry: canRetry) { [weak self] in
      self?.retry()
    }
    let view = NSHostingView(rootView: content.environment(\.appearsActive, true))
    view.sizingOptions = []
    panel.contentView = view
    if !panel.isVisible && dock == nil { panel.makeKeyAndOrderFront(nil) }
  }

  private func makeMenus() {
    let menu = NSMenu()
    func submenu(_ title: String) -> NSMenu {
      let item = NSMenuItem()
      let sub = NSMenu(title: title)
      item.submenu = sub
      menu.addItem(item)
      return sub
    }
    let app = submenu("LiquidSlide")
    app.addItem(withTitle: "设置…", action: #selector(showSettings), keyEquivalent: ",").target = self
    app.addItem(.separator())
    app.addItem(
      withTitle: "退出 LiquidSlide", action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q")
    let edit = submenu("编辑")
    for (title, action, key) in [
      ("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("拷贝", "copy:", "c"),
      ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a"),
    ] {
      edit.addItem(withTitle: title, action: NSSelectorFromString(action), keyEquivalent: key)
    }
    let window = submenu("窗口")
    window.addItem(withTitle: "刷新预览", action: #selector(refreshPreview), keyEquivalent: "r").target = self
    window.addItem(
      withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    NSApp.mainMenu = menu
  }

  func windowShouldClose(_ sender: NSWindow) -> Bool {
    if studio?.batchRunning == true || studio?.saveWritePending == true { return false }
    return auxiliary?.canCloseLibrary(in: sender) ?? true
  }

  func windowWillClose(_ notification: Notification) {
    guard notification.object as? NSWindow === panel else { return }
    dock?.stop()
    dock = nil
    if auxiliary?.hasWindows == true { return }
    closed = true
    handshake?.cancel()
    detach()
    NSApp.terminate(nil)
  }
  func applicationWillTerminate(_ notification: Notification) {
    closed = true
    handshake?.cancel()
    detach()
  }
}

MainActor.assumeIsolated {
  _ = StudioMetrics.start
  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)
  let controller = Controller()
  app.delegate = controller
  withExtendedLifetime(controller) { app.run() }
}
