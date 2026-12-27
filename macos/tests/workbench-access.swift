// Small macOS integration-test driver. Only the LiquidSlide inspector is addressable.
import AppKit
import ApplicationServices

let arguments = Array(CommandLine.arguments.dropFirst())
guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: "org.liquidslide.inspector").first else { exit(1) }
func attribute(_ element: AXUIElement,_ name:String) -> CFTypeRef? {
  var value: CFTypeRef?
  AXUIElementCopyAttributeValue(element, name as CFString, &value)
  return value
}
func inspect(_ element: AXUIElement, depth: Int) {
  guard depth < 24 else { return }
  let role = attribute(element,"AXRole") as? String ?? ""
  let label = attribute(element,"AXDescription") as? String ?? ""
  let value = attribute(element,"AXValue")
  let text = value as? String ?? (value as? NSNumber)?.stringValue ?? ""
  let enabled = attribute(element,"AXEnabled") as? Bool ?? true
  if arguments.isEmpty {
    if role == "AXStaticText" || !label.isEmpty { print(role, label, text, enabled ? "enabled" : "disabled", separator:"|") }
  } else if enabled && label == arguments.first && ["AXSlider","AXButton","AXMenuItem"].contains(role) {
    let action = role == "AXSlider" ? "AXIncrement" : "AXPress"
    exit(AXUIElementPerformAction(element, action as CFString) == .success ? 0 : 3)
  }
  for child in attribute(element,"AXChildren") as? [AXUIElement] ?? [] { inspect(child,depth:depth+1) }
}
let root = AXUIElementCreateApplication(app.processIdentifier)
for window in attribute(root,"AXWindows") as? [AXUIElement] ?? [] { inspect(window,depth:0) }
if !arguments.isEmpty { exit(2) }
