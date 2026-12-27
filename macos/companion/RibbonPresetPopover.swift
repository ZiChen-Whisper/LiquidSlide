import AppKit
import ApplicationServices
import SwiftUI

// RibbonX owns the PowerPoint button. Anchor the AppKit popover in screen coordinates.
@MainActor
final class RibbonPresetPopover: NSObject, NSPopoverDelegate {
  private let anchor: NSPanel
  private let popover = NSPopover()
  private var outsideClick: Any?
  private var localClick: Any?
  // An outside mouse-down can precede the callback for that very same button.
  // Match that gesture so the delayed callback does not reopen the popover.
  struct Gesture: Equatable {
    let clicks = CGEventSource.counterForEventType(.combinedSessionState, eventType: .leftMouseDown)
    let keys = CGEventSource.counterForEventType(.combinedSessionState, eventType: .keyDown)
  }
  private var dismissedGesture: Gesture?
  private let model: StudioModel
  var didClose: (() -> Void)?
  var isShown: Bool { popover.isShown }

  init(model: StudioModel) {
    self.model = model
    anchor = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
                     backing: .buffered, defer: false)
    super.init()
    anchor.isReleasedWhenClosed = false
    anchor.isOpaque = false
    anchor.backgroundColor = .clear
    anchor.hasShadow = false
    anchor.hidesOnDeactivate = false
    anchor.ignoresMouseEvents = true
    anchor.level = .floating
    anchor.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
    anchor.contentView = NSView()
    // PowerPoint receives the trigger click before its RibbonX callback. Let the
    // callback own that click so automatic dismissal cannot immediately reopen it.
    popover.behavior = .applicationDefined
    popover.delegate = self
  }

  func show(at button: NSRect, gesture: Gesture = Gesture()) {
    let alreadyDismissed = dismissedGesture == gesture
    dismissedGesture = nil
    if alreadyDismissed && !isShown { return }
    if isShown {
      dismiss()
      return
    }
    guard let view = anchor.contentView else { return }
    let close = { [weak self] in self?.dismiss(); return }
    let host = NSHostingController(rootView: RibbonPresetContent(model: model, close: close))
    host.sizingOptions = [.preferredContentSize]
    popover.contentViewController = host
    anchor.setFrame(NSRect(x: button.midX - 1, y: button.minY - 1, width: 2, height: 2), display: false)
    NSApp.activate()
    anchor.orderFrontRegardless()
    popover.animates = !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    popover.show(relativeTo: view.bounds, of: view, preferredEdge: .minY)
    popover.contentViewController?.view.window?.makeKey()
    let clicks: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown]
    outsideClick = NSEvent.addGlobalMonitorForEvents(matching: clicks) { [weak self] event in
      guard let self else { return }
      if event.type == .leftMouseDown && self.popoverShouldClose(self.popover) {
        self.dismissedGesture = Gesture()
      }
      self.dismiss()
    }
    localClick = NSEvent.addLocalMonitorForEvents(matching: clicks) { [weak self] event in
      if let self, let clicked = event.window,
         clicked !== self.popover.contentViewController?.view.window,
         clicked.styleMask.contains(.titled), !(clicked is NSColorPanel) {
        self.dismiss()
      }
      return event
    }
  }

  func dismiss() {
    if isShown && popoverShouldClose(popover) { popover.performClose(nil) }
  }

  private func stopObservingClicks() {
    if let outsideClick { NSEvent.removeMonitor(outsideClick); self.outsideClick = nil }
    if let localClick { NSEvent.removeMonitor(localClick); self.localClick = nil }
  }

  func popoverShouldClose(_ popover: NSPopover) -> Bool {
    !model.preventLibraryClose && !model.libraryWritePending
  }

  func popoverDidClose(_ notification: Notification) {
    stopObservingClicks()
    anchor.orderOut(nil)
    popover.contentViewController = nil
    didClose?()
  }

  func invalidate() {
    didClose = nil
    stopObservingClicks()
    popover.close()
    anchor.orderOut(nil)
  }

  enum Placement {
    case button(NSRect)
    case document(NSRect)

    func buttonFrame(english: Bool) -> NSRect {
      switch self {
      case .button(let frame): return frame
      case .document(let frame):
        // The shipped RibbonX tab places seven large controls in three groups before
        // shortcuts. Office lays them out from the leading edge in logical points.
        // Measurements include the three group gaps and localized label widths.
        let centerX: CGFloat = english ? 401 : 359
        let x = frame.minX + min(centerX, max(1, frame.width - 20))
        let bottom = frame.maxY - min(140, frame.height)
        return NSRect(x: x - 1, y: bottom, width: 2, height: 1)
      }
    }
  }

  static func appKitRect(_ rect: CGRect) -> NSRect {
    NSRect(x: rect.minX, y: (NSScreen.screens.first?.frame.maxY ?? 0) - rect.maxY,
           width: rect.width, height: rect.height)
  }

  static func ribbonAnchor() -> Placement? {
    guard let ppt = NSRunningApplication.runningApplications(withBundleIdentifier: "com.microsoft.Powerpoint").first
    else { return nil }
    if AXIsProcessTrusted(), let rect = accessibleAnchor(pid: ppt.processIdentifier) { return rect }
    // Window bounds remain usable when the ribbon does not expose its controls.
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
      as? [[String: Any]] ?? []
    for window in windows where window[kCGWindowOwnerPID as String] as? Int32 == ppt.processIdentifier
      && window[kCGWindowLayer as String] as? Int == 0 {
      if let bounds = window[kCGWindowBounds as String] as? [String: Any],
         let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary), rect.width >= 220, rect.height >= 150 {
        return .document(appKitRect(rect))
      }
    }
    return nil
  }

  private static func accessibleAnchor(pid: pid_t) -> Placement? {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.1)
    func value(_ node: AXUIElement, _ key: String) -> CFTypeRef? {
      var result: CFTypeRef?
      guard AXUIElementCopyAttributeValue(node, key as CFString, &result) == .success else { return nil }
      return result
    }
    func frame(_ node: AXUIElement) -> NSRect? {
      guard let pos = value(node, kAXPositionAttribute), CFGetTypeID(pos) == AXValueGetTypeID(),
            let size = value(node, kAXSizeAttribute), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
      var pt = CGPoint.zero, sz = CGSize.zero
      guard AXValueGetValue(pos as! AXValue, .cgPoint, &pt), AXValueGetValue(size as! AXValue, .cgSize, &sz),
            sz.width > 0, sz.height > 0 else { return nil }
      return appKitRect(CGRect(origin: pt, size: sz))
    }
    guard let focused = value(app, kAXFocusedWindowAttribute), CFGetTypeID(focused) == AXUIElementGetTypeID()
    else { return nil }
    let window = focused as! AXUIElement
    let children = value(window, kAXChildrenAttribute) as? [AXUIElement] ?? []
    var queue = children.filter { value($0, kAXRoleAttribute) as? String == kAXTabGroupRole }, index = 0
    while index < min(queue.count, 100) {
      let node = queue[index]
      index += 1
      if value(node, kAXRoleAttribute) as? String == kAXButtonRole,
         [kAXTitleAttribute, kAXDescriptionAttribute].contains(where: { key in
           guard let label = value(node, key) as? String else { return false }
           return ["快捷预设", "Preset shortcuts"].contains(label)
         }), let rect = frame(node) { return .button(rect) }
      queue += value(node, kAXChildrenAttribute) as? [AXUIElement] ?? []
    }
    return frame(window).map(Placement.document)
  }
}

private struct RibbonPresetContent: View {
  @ObservedObject var model: StudioModel
  let close: () -> Void
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if model.state["settings"] == nil {
        ProgressView().controlSize(.small).frame(width: StudioLibraryView.compactWidth, height: 48)
      } else {
        StudioLibraryView(model: model, close: close)
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(model.english ? "Preset shortcuts" : "快捷预设")
    .environment(\.appearsActive, true)
  }
}
