import AppKit
import Combine
import SwiftUI

enum StudioDestination: String, CaseIterable {
  case library, batch, preferences, about

  func title(english: Bool) -> String {
    switch self {
    case .library: english ? "My presets" : "我的预设"
    case .batch: english ? "Refresh glass" : "批量刷新玻璃"
    case .preferences: english ? "Settings" : "设置"
    case .about: english ? "About LiquidSlide" : "关于 LiquidSlide"
    }
  }

  var size: NSSize {
    switch self {
    case .library: NSSize(width: 368, height: 488)
    case .batch: NSSize(width: 366, height: 213)
    case .preferences, .about: NSSize(width: 456, height: 282)
    }
  }
}

@MainActor
final class StudioPanels: NSObject, NSWindowDelegate {
  private weak var parent: NSWindow?
  private let model: StudioModel
  private var panels: [StudioDestination: NSPanel] = [:]
  var didCloseLast: (() -> Void)?
  private let shortcuts: RibbonPresetPopover
  var hasWindows: Bool { !panels.isEmpty || shortcuts.isShown }
  private var preferencesObserver: AnyCancellable?
  private var english = false
  private var appearance: NSAppearance?

  init(parent: NSWindow, model: StudioModel) {
    self.parent = parent
    self.model = model
    shortcuts = RibbonPresetPopover(model: model)
    super.init()
    shortcuts.didClose = { [weak self] in
      guard let self else { return }
      self.model.ribbonLibraryOpen = false
      if !self.hasWindows { self.didCloseLast?() }
    }
    preferencesObserver = model.$state
      .map { state in
        let prefs = state["preferences"] as? [String: String]
        return (prefs?["language"] == "en", prefs?["theme"] ?? "auto")
      }
      .removeDuplicates(by: ==)
      .sink { [weak self] english, theme in
        guard let self else { return }
        self.english = english
        switch theme {
        case "light": self.appearance = NSAppearance(named: .aqua)
        case "dark": self.appearance = NSAppearance(named: .darkAqua)
        default: self.appearance = nil
        }
        self.parent?.appearance = self.appearance
        for (kind, panel) in self.panels {
          panel.title = kind.title(english: english)
          panel.appearance = self.appearance
          if kind == .preferences, let toolbar = panel.toolbar {
            for item in toolbar.items {
              if let page = StudioSettingsPane(rawValue: item.itemIdentifier.rawValue) {
                item.label = page.title(english)
              }
            }
          }
        }
      }
  }

  func showShortcuts(at button: NSRect, gesture: RibbonPresetPopover.Gesture) {
    shortcuts.show(at: button, gesture: gesture)
    model.ribbonLibraryOpen = shortcuts.isShown
  }

  func show(_ destination: StudioDestination) {
    guard let parent else { return }
    let kind: StudioDestination = destination == .about ? .preferences : destination
    let page: StudioSettingsPane = destination == .about ? .about : .general
    if let existing = panels[kind] {
      if kind == .preferences { select(page, in: existing) }
      bringForward(existing)
      return
    }
    let style: NSWindow.StyleMask = [.titled, .closable]
    let panel = NSPanel(contentRect: NSRect(origin: .zero, size: kind.size), styleMask: style,
                        backing: .buffered, defer: false)
    panel.isReleasedWhenClosed = false
    panel.hidesOnDeactivate = false
    panel.animationBehavior = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? .none : .utilityWindow
    panel.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
    panel.title = kind.title(english: english)
    panel.appearance = appearance
    panel.delegate = self
    let close = { [weak panel] in panel?.performClose(nil); return }
    let content: AnyView
    switch kind {
    case .library:
      let placement = RibbonPresetPopover.ribbonAnchor() ?? .document(parent.screen?.visibleFrame ?? parent.frame)
      showShortcuts(at: placement.buttonFrame(english: english), gesture: .init())
      return
    case .batch:
      model.batch = [:]
      content = AnyView(StudioToolsView(model: model, tool: .batch, dismissPanel: close))
    case .preferences, .about:
      model.settingsPane = page
      let toolbar = NSToolbar(identifier: "LiquidSlide.settings")
      toolbar.allowsUserCustomization = false
      toolbar.displayMode = .iconAndLabel
      toolbar.delegate = self
      panel.toolbarStyle = .preference
      panel.toolbar = toolbar
      toolbar.selectedItemIdentifier = page.identifier
      content = AnyView(StudioPreferencesView(model: model, close: close))
    }
    let host = NSHostingView(rootView: content.environment(\.appearsActive, true))
    // The parent inspector has its own content size. This hosting view belongs
    // solely to the auxiliary window, including when detail views change.
    host.sizingOptions = []
    panel.contentView = host
    panel.setContentSize(kind == .preferences ? page.size : kind.size)
    let screen = NSScreen.screens.first { NSMouseInRect(NSEvent.mouseLocation, $0.frame, false) }
      ?? parent.screen ?? NSScreen.main
    var frame = panel.frame
    if let visible = screen?.visibleFrame {
      let offset = CGFloat(panels.count) * 20
      frame.origin = NSPoint(x: visible.midX - frame.width / 2 + offset, y: visible.midY - frame.height / 2 - offset)
      frame = Self.fit(frame, within: visible)
    }
    panel.setFrame(frame, display: false)
    panels[kind] = panel
    bringForward(panel)
  }

  private func select(_ page: StudioSettingsPane, in window: NSWindow) {
    guard model.settingsPane != page else { return }
    model.settingsPane = page
    window.toolbar?.selectedItemIdentifier = page.identifier
    var frame = window.frameRect(forContentRect: NSRect(origin: .zero, size: page.size))
    frame.origin = NSPoint(x: window.frame.minX, y: window.frame.maxY - frame.height)
    if let visible = window.screen?.visibleFrame { frame = Self.fit(frame, within: visible) }
    window.moveStudioWindow(to: frame, duration: 0.22)
  }

  @objc private func showPane(_ sender: NSToolbarItem) {
    if let page = StudioSettingsPane(rawValue: sender.itemIdentifier.rawValue), let panel = panels[.preferences] {
      select(page, in: panel)
    }
  }

  private func bringForward(_ panel: NSPanel) {
    shortcuts.dismiss()
    if NSApp.isHidden { NSApp.unhideWithoutActivation() }
    if panel.isMiniaturized { panel.deminiaturize(nil) }
    panel.makeKeyAndOrderFront(nil)
    NSApp.activate()
    panel.orderFrontRegardless()
  }

  private static func fit(_ rect: NSRect, within screen: NSRect) -> NSRect {
    let size = NSSize(width: min(rect.width, screen.width), height: min(rect.height, screen.height))
    return NSRect(x: min(max(rect.minX, screen.minX), screen.maxX - size.width),
                  y: min(max(rect.minY, screen.minY), screen.maxY - size.height),
                  width: size.width, height: size.height)
  }

  func windowShouldClose(_ sender: NSWindow) -> Bool {
    if sender === panels[.batch], model.batchRunning || model.batch["phase"] as? String == "reading" { return false }
    return canCloseLibrary(in: sender)
  }

  func canCloseLibrary(in sender: NSWindow) -> Bool {
    guard !shortcuts.isShown, sender === parent else { return true }
    if model.libraryWritePending { return false }
    guard model.preventLibraryClose else { return true }
    if sender.attachedSheet == nil {
      let alert = NSAlert()
      alert.messageText = english ? "Discard changes to this preset?" : "放弃对此预设的更改？"
      alert.informativeText = english ? "The last saved version of this preset will be kept." : "预设会保留上次保存的版本。"
      alert.addButton(withTitle: english ? "Keep editing" : "继续编辑").bezelStyle = .glass
      let discard = alert.addButton(withTitle: english ? "Discard Changes" : "放弃更改")
      discard.bezelStyle = .glass
      discard.hasDestructiveAction = true
      for button in alert.buttons { button.borderShape = .capsule }
      alert.beginSheetModal(for: sender) { [weak self, weak sender] result in
        guard let self, let sender, self.parent === sender,
              result == .alertSecondButtonReturn else { return }
        sender.close()
      }
    }
    return false
  }

  func windowWillClose(_ notification: Notification) {
    guard let window = notification.object as? NSPanel,
          let kind = panels.first(where: { $0.value === window })?.key else { return }
    panels.removeValue(forKey: kind)
    window.contentView = nil
    if kind == .batch { model.batch = [:] }
    if !hasWindows { didCloseLast?() }
  }

  func closeAll() {
    shortcuts.invalidate()
    // A reconnect, document switch or teardown invalidates the old model.
    for panel in Array(panels.values) {
      if let confirmation = panel.attachedSheet { panel.endSheet(confirmation) }
      panel.close()
    }
  }
}

enum StudioSettingsPane: String, CaseIterable {
  case general, preview, about
  var identifier: NSToolbarItem.Identifier { .init(rawValue) }
  var size: NSSize { NSSize(width: 456, height: self == .about ? 408 : self == .preview ? 261 : 174) }
  var icon: String {
    switch self { case .general: "settings-2"; case .preview: "scan"; case .about: "info" }
  }
  func title(_ english: Bool) -> String {
    switch self {
    case .general: english ? "General" : "通用"
    case .preview: english ? "Preview" : "预览"
    case .about: english ? "About" : "关于"
    }
  }
}

extension StudioPanels: NSToolbarDelegate {
  func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
    StudioSettingsPane.allCases.map(\.identifier)
  }
  func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
    toolbarDefaultItemIdentifiers(toolbar)
  }
  func toolbarSelectableItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
    toolbarDefaultItemIdentifiers(toolbar)
  }
  func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier,
               willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
    guard let page = StudioSettingsPane(rawValue: id.rawValue) else { return nil }
    let item = NSToolbarItem(itemIdentifier: id)
    item.label = page.title(english)
    // A preference toolbar scales its image box to 32 pt. Keep the native
    // target and label baseline, adding optical padding inside that box.
    let source = StudioGlyph(page.icon).artwork
    let icon = NSImage(size: NSSize(width: 32, height: 32), flipped: false) { _ in
      source.draw(in: NSRect(x: 4, y: 5, width: 24, height: 24))
      return true
    }
    icon.isTemplate = true
    item.image = icon
    item.target = self
    item.action = #selector(showPane(_:))
    return item
  }
}
