import AppKit
import ApplicationServices

// Work only inside the front document's ribbon. Never click at a screen coordinate.
private func attribute(_ element: AXUIElement, _ key: String) -> AnyObject? {
  var value: CFTypeRef?
  return AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success ? value : nil
}

private func find(_ root: AXUIElement, role: String, names: [String], depth: Int = 0) -> AXUIElement? {
  let title = attribute(root, kAXTitleAttribute) as? String ?? ""
  let description = attribute(root, kAXDescriptionAttribute) as? String ?? ""
  if attribute(root, kAXRoleAttribute) as? String == role && (names.contains(title) || names.contains(description)) { return root }
  guard depth < 17 else { return nil }
  for child in attribute(root, kAXChildrenAttribute) as? [AXUIElement] ?? [] {
    if let match = find(child, role: role, names: names, depth: depth + 1) { return match }
  }
  return nil
}

@MainActor
func activateOfficeRuntime(caption: String) async -> Bool {
  guard AXIsProcessTrusted(),
        let ppt = NSRunningApplication.runningApplications(withBundleIdentifier: "com.microsoft.Powerpoint").first else { return false }
  let root = AXUIElementCreateApplication(ppt.processIdentifier)
  func ribbon() -> AXUIElement? {
    guard let window = (attribute(root, kAXWindowsAttribute) as? [AXUIElement])?.first,
          attribute(window, kAXTitleAttribute) as? String == caption else { return nil }
    return find(window, role: "AXTabGroup", names: ["功能区","Ribbon"])
  }

  func press(_ element: AXUIElement?) -> Bool {
    guard let element else { return false }
    return AXUIElementPerformAction(element, kAXPressAction as CFString) == .success
  }
  guard let bar = ribbon() else { return false }
  let home = find(bar, role: "AXRadioButton", names: ["Home","开始","常用"])
  let liquid = find(bar, role: "AXRadioButton", names: ["LiquidSlide"])
  let restoreTab = liquid.flatMap { attribute($0, kAXValueAttribute) as? NSNumber }?.boolValue == true
  let connectLabels = ["连接 LiquidSlide","Connect LiquidSlide"]
  if find(bar, role: "AXButton", names: connectLabels) == nil && !press(home) { return false }
  for _ in 0..<16 {
    guard let current = ribbon() else { return false }
    if press(find(current, role: "AXButton", names: connectLabels)) {
      if restoreTab, let current = ribbon() {
        _ = press(find(current, role: "AXRadioButton", names: ["LiquidSlide"]))
      }
      return true
    }
    try? await Task.sleep(for: .milliseconds(80))
  }
  return false
}

private struct ActivationRequest: Decodable {
  let caption: String?
  let language: String?
}

@MainActor
func connectUnboundPresentation(_ nonce: String) async {
  func current() async -> ActivationRequest? {
    guard let data = try? await panelRequest("activation", ["nonce":nonce]) else { return nil }
    return try? JSONDecoder().decode(ActivationRequest.self, from: data)
  }
  guard let request = await current(), let caption = request.caption else { return }
  let english = request.language == "en"
  if !AXIsProcessTrusted() {
    let prompt = NSAlert()
    prompt.messageText = english ? "Connect this presentation" : "连接这份演示文稿"
    prompt.informativeText = english
      ? "Allow LiquidSlide in Accessibility to connect the PowerPoint ribbon automatically. You can also connect this file from Home → Connect LiquidSlide."
      : "允许 LiquidSlide 使用辅助功能后，点功能区就能自动连接新文稿。也可以在这份文稿的「开始」里点一次「连接 LiquidSlide」。"
    prompt.addButton(withTitle: english ? "Enable automatic connection" : "启用自动连接")
    prompt.addButton(withTitle: english ? "Connect manually" : "手动连接")
    NSApp.activate()
    guard prompt.runModal() == .alertFirstButtonReturn else {
      NSRunningApplication.runningApplications(withBundleIdentifier: "com.microsoft.Powerpoint").first?.activate()
      return
    }
    _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt":true] as CFDictionary)
    for _ in 0..<50 {
      if AXIsProcessTrusted() { break }
      do { try await Task.sleep(for: .seconds(1)) } catch { return }
    }
  }
  guard AXIsProcessTrusted(), await current()?.caption == caption else { return }
  if !(await activateOfficeRuntime(caption: caption)), await current()?.caption == caption {
    showManualConnection(caption, english)
  }
}

@MainActor
private func showManualConnection(_ caption: String, _ english: Bool) {
  let prompt = NSAlert()
  prompt.messageText = english ? "Connect “" + caption + "”" : "连接「" + caption + "」"
  prompt.informativeText = english ? "Choose Home → Connect LiquidSlide. Your command will continue." :
    "请在 PowerPoint 的「开始」中点击「连接 LiquidSlide」，连接后会继续刚才的操作。"
  prompt.addButton(withTitle: english ? "Back to PowerPoint" : "返回 PowerPoint")
  NSApp.activate()
  prompt.runModal()
  NSRunningApplication.runningApplications(withBundleIdentifier: "com.microsoft.Powerpoint").first?.activate()
}
