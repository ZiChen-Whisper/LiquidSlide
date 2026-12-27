import SwiftUI

// Use the SwiftUI property wrapper on CLT installations without Xcode macro plug-ins.
typealias StudioState<Value> = SwiftUI.State<Value>

extension Color {
  static let studioTint: Color = .indigo
}

struct StudioPrimaryAction: ViewModifier {
  @Environment(\.isEnabled) private var isEnabled
  private let purple = Color(.sRGB, red: 0.31, green: 0.28, blue: 0.77)

  func body(content: Content) -> some View {
    content
      .buttonStyle(.glassProminent).buttonBorderShape(.capsule)
      .tint(purple)
      .background(isEnabled ? purple : .clear, in: Capsule())
      .studioMotion(on: isEnabled)
  }
}

struct StudioParameter: Identifiable {
  static let commonKeys = ["blur", "thickness", "specularStrength", "brightness"]
  static func highlightWidths(_ english: Bool) -> [(String,String)] {
    [("hairline", english ? "Hairline" : "设备单像素"), ("0.5","0.5 px"), ("1","1 px"), ("2","2 px"), ("4","4 px"), ("8","8 px")]
  }
  let id, label, detail: String
  let lower, upper, step: Double
  init?(_ row: [String: Any]) {
    guard let key = row["key"] as? String, let label = row["label"] as? String,
          let lower = row["min"] as? Double, let upper = row["max"] as? Double,
          let step = row["step"] as? Double, upper > lower, step > 0 else { return nil }
    id = key; self.label = label; detail = row["description"] as? String ?? ""
    self.lower = lower; self.upper = upper; self.step = step
  }
}

struct StudioMaterialParameter: View {
  let p: StudioParameter
  let value, standard: Double
  var applied: Double? = nil
  let english: Bool
  let change: (Double) -> Void
  var body: some View {
    let angle = p.id == "lightDirection"
    let percent = p.id == "opacity" || p.id == "specularOpacity"
    let scale = angle ? 180 / Double.pi : percent ? 100 : 1
    let directions = english ? ["Right","Lower right","Down","Lower left","Left","Upper left","Up","Upper right"] :
      ["向右","右下","向下","左下","向左","左上","向上","右上"]
    let direction = angle ? directions[(Int((min(.pi,max(-.pi,value)) * 4 / .pi).rounded()) + 8) % 8] : ""

    let label = angle ? p.label + "  " + direction + " (°)" : !percent ? p.label :
      (p.id == "opacity" ? (english ? "Material opacity" : "材质不透明度") :
        (english ? "Highlight opacity" : "高光不透明度")) + " (%)"
    let detail = angle ? (english ? "0° points right. −90° points up." : "0° 向右，−90° 向上。") :
      percent ? (english ? "0% is invisible. 100% is fully visible." : "0% 完全透明，100% 完全显示。") : p.detail
    StudioNumberControl(label: label, detail: detail,
      value: angle || percent ? (value * scale).rounded() : value,
      range: angle ? -180...180 : (p.lower * scale)...(p.upper * scale),
      step: angle ? 1 : p.step * scale, defaultValue: angle ? (standard * scale).rounded() : standard * scale,
      english: english, direction: angle ? value * scale : nil, applied: applied.map { (angle || percent) ? ($0 * scale).rounded() : $0 }) { change($0 / scale) }
  }
}

struct TintHint: View {
  let english: Bool
  let enable: () -> Void
  var body: some View {
    HStack {
      Text(english ? "Tint strength is zero." : "染色强度为零，当前颜色不可见。")
        .font(.caption).foregroundStyle(.secondary)
      Spacer(minLength: 3)
      Button(english ? "Enable tint" : "启用染色", action: enable)
        .buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
    }
  }
}

struct StudioBackButton: View {
  let label: String
  let shortcut: KeyboardShortcut
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      StudioGlyph("chevron-left", size: 21)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .buttonStyle(.glass).buttonBorderShape(.circle).buttonSizing(.flexible)
    .frame(width: 30, height: 30).keyboardShortcut(shortcut)
    .accessibilityLabel(label).help(label)
  }
}

private struct StudioInputSurface: ViewModifier {
  let focused: Bool
  let compact: Bool
  @Environment(\.colorScheme) private var scheme
  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: compact ? 5 : 7)
    content.textFieldStyle(.plain)
      .foregroundStyle(.primary)
      .padding(.horizontal, compact ? 6 : 9)
      .padding(.vertical, compact ? 2 : 6)
      .background {
        if reduceTransparency { shape.fill(Color(nsColor: .windowBackgroundColor)) }
        shape.fill(Color.white.opacity(scheme == .dark ? 0.13 : 0.65))
      }
      .overlay {
        shape.strokeBorder(focused ? Color.accentColor : Color.primary.opacity(contrast == .increased ? 0.5 : 0.18),
                           lineWidth: focused ? 2 : 1).allowsHitTesting(false)
          .studioMotion(on: focused)
      }
  }
}

extension View {
  func studioInput(focused: Bool, compact: Bool = false) -> some View {
    modifier(StudioInputSurface(focused: focused, compact: compact))
  }
}

// The native prominent glass drops its tint whenever the owning app deactivates.
// Give the regular glass a colored base while retaining its native button behavior.
struct StudioPrimaryButtonStyle: PrimitiveButtonStyle {
  @Environment(\.isEnabled) private var enabled
  var color: Color = .accentColor

  func makeBody(configuration: Configuration) -> some View {
    Button(configuration)
      .buttonStyle(.glass)
      .buttonBorderShape(.capsule)
      .foregroundStyle(enabled ? AnyShapeStyle(.white) : AnyShapeStyle(.secondary))
      .background(enabled ? color : .clear, in: Capsule())
      .studioMotion(on: enabled)
  }
}

// The editor receives asynchronous host snapshots. Track only the values that the
// user actually sent, so an intermediate echo cannot move the thumb backwards.
private struct NumberEdits {
  var sent: [Double] = []
  var revision = 0
  var latest: Double? { sent.last }

  mutating func send(_ next: Double, against value: Double) -> Bool {
    guard abs((latest ?? value) - next) > 0.000001 else { return false }
    sent.append(next)
    revision += 1
    return true
  }

  mutating func receive(_ value: Double) {
    guard !sent.isEmpty else { return }
    if let echoed = sent.firstIndex(where: { abs($0 - value) < 0.000001 }) {
      sent.removeFirst(echoed + 1)
    } else {
      // A new selection, preset or external change is immediately authoritative.
      sent.removeAll()
    }
  }
}

struct StudioMenuPicker: View {
  let title: String
  let options: [(String, String)]
  @Binding var selection: String
  var symbol: String? = nil

  var body: some View {
    HStack {
      if let symbol {
        StudioGlyph(symbol).frame(width: 18).foregroundStyle(.secondary).accessibilityHidden(true)
      }
      Text(title)
      Spacer(minLength: 8)
      Menu {
        Picker(title, selection: $selection) {
          ForEach(options, id: \.0) { key, label in Text(label).tag(key) }
        }.pickerStyle(.inline)
      } label: {
        Text(options.first { $0.0 == selection }?.1 ?? selection)
          .contentTransition(.opacity).studioMotion(on: selection)
      }
      .menuStyle(.button).menuIndicator(.visible).buttonStyle(.glass).buttonBorderShape(.capsule)
      .controlSize(.small).fixedSize().accessibilityLabel(title)
      .accessibilityValue(options.first { $0.0 == selection }?.1 ?? selection)
    }
  }
}

// Keep AppKit's tracking, thumb and focus ring. Only the rail needs a
// different finish on the translucent preset popover.
private final class StudioSliderCell: NSSliderCell {
  override func drawBar(inside rect: NSRect, flipped: Bool) {
    let radius = rect.height / 2
    let rail = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)
    let workspace = NSWorkspace.shared
    let highContrast = workspace.accessibilityDisplayShouldIncreaseContrast
    let opaque = workspace.accessibilityDisplayShouldReduceTransparency
    let base: NSColor = opaque ? .systemGray : .black.withAlphaComponent(highContrast ? 0.40 : 0.22)
    base.setFill()
    rail.fill()
    let rim = NSBezierPath(roundedRect: rect.insetBy(dx: 0.5, dy: 0.5),
                           xRadius: max(0, radius - 0.5), yRadius: max(0, radius - 0.5))
    NSColor.white.withAlphaComponent(highContrast ? 0.4 : 0.14).setStroke()
    rim.lineWidth = 1
    rim.stroke()

    let knob = knobRect(flipped: flipped)
    let rtl = controlView?.userInterfaceLayoutDirection == .rightToLeft
    let fill = NSRect(x: rtl ? knob.midX : rect.minX, y: rect.minY,
                      width: rtl ? rect.maxX - knob.midX : knob.midX - rect.minX, height: rect.height)
    NSGraphicsContext.saveGraphicsState()
    rail.addClip()
    NSColor(Color.studioTint).withAlphaComponent(isEnabled ? 1 : 0.45).setFill()
    fill.fill()
    NSGraphicsContext.restoreGraphicsState()
  }
}

private struct StudioSlider: NSViewRepresentable, Animatable {
  var value: Double
  var animatableData: Double {
    get { value }
    set { value = newValue }
  }
  let range: ClosedRange<Double>
  let step: Double
  let label: String
  let detail: String
  let change: (Double) -> Void
  @Environment(\.isEnabled) private var enabled

  final class Control: NSSlider {
    var change: ((Double) -> Void)?
    var step: Double = 1
    @objc func sendValue() {
      let next = doubleValue
      let snapped = minValue + ((next - minValue) / step).rounded() * step
      doubleValue = next >= maxValue ? maxValue : min(maxValue, max(minValue, snapped))
      change?(doubleValue)
    }

    private func nudge(_ direction: Double) -> Bool {
      guard isEnabled else { return false }
      doubleValue = min(maxValue, max(minValue, doubleValue + direction * step))
      change?(doubleValue)
      return true
    }

    override func accessibilityPerformIncrement() -> Bool { nudge(1) }
    override func accessibilityPerformDecrement() -> Bool { nudge(-1) }
    override func keyDown(with event: NSEvent) {
      if event.modifierFlags.intersection([.command, .control, .option, .shift]).isEmpty {
        let forward: Double = userInterfaceLayoutDirection == .rightToLeft ? -1 : 1
        switch event.specialKey {
        case .leftArrow: _ = nudge(-forward); return
        case .rightArrow: _ = nudge(forward); return
        case .upArrow: _ = nudge(1); return
        case .downArrow: _ = nudge(-1); return
        default: break
        }
      }
      super.keyDown(with: event)
    }
  }

  func makeNSView(context: Context) -> Control {
    let slider = Control()
    slider.cell = StudioSliderCell()
    slider.isContinuous = true
    slider.target = slider
    slider.action = #selector(Control.sendValue)
    slider.setContentHuggingPriority(.defaultLow, for: .horizontal)
    return slider
  }

  func updateNSView(_ slider: Control, context: Context) {
    slider.minValue = range.lowerBound
    slider.maxValue = range.upperBound
    slider.doubleValue = value
    slider.step = step
    slider.change = change
    slider.isEnabled = enabled
    slider.setAccessibilityLabel(label)
    slider.setAccessibilityHelp(detail)
  }
}

struct StudioNumberControl: View {
  let label: String
  let detail: String
  let value: Double
  let range: ClosedRange<Double>
  let step: Double
  let defaultValue: Double
  let english: Bool
  var direction: Double? = nil
  var applied: Double? = nil
  let onChange: (Double) -> Void

  @Environment(\.accessibilityReduceMotion) private var reduced
  @StudioState private var edits = NumberEdits()
  @StudioState private var draft: String?
  @StudioState private var invalid = false
  @FocusState private var editingText: Bool

  private func format(_ number: Double) -> String {
    String(format: "%.4f", number)
      .replacingOccurrences(of: #"\.?0+$"#, with: "", options: .regularExpression)
  }

  private var shown: Double { edits.latest ?? value }
  private var fieldWidth: CGFloat {
    let slots = [format(range.lowerBound), format(range.upperBound), format(step), format(shown)]
      .map(\.count).max() ?? 1
    let font = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
    let digit = ("0" as NSString).size(withAttributes: [.font: font]).width
    return max(36, ceil(CGFloat(slots) * digit) + 14)
  }
  private var differsFromApplied: Bool { applied.map { abs(shown - $0) >= 0.00005 } ?? false }
  private var canReset: Bool { abs(shown - defaultValue) > 0.000001 || draft != nil }
  private var rangeHint: String {
    let bounds = format(range.lowerBound) + " – " + format(range.upperBound)
    return english ? "Enter a number in the range " + bounds : "请输入范围内的数值 " + bounds
  }

  private func write(_ next: Double) {
    let bounded = min(range.upperBound, max(range.lowerBound, next))
    if edits.send(bounded, against: value) { onChange(bounded) }
  }

  private func restore(_ number: Double) {
    discardDraft()
    editingText = false
    withAnimation(StudioMotion.zoom.animation(reduced: reduced)) { write(number) }
  }

  private func discardDraft() { draft = nil; invalid = false }

  @discardableResult
  private func commit(keepInvalid: Bool) -> Bool {
    guard let draft else { return true }
    let raw = draft.trimmingCharacters(in: .whitespacesAndNewlines)
      .replacingOccurrences(of: ",", with: ".")
    guard let n = Double(raw), n.isFinite else {
      if keepInvalid { invalid = true } else { discardDraft() }
      return false
    }
    discardDraft()
    write(n)
    return true
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 7) {
        if let direction { StudioGlyph("arrow-up", size: 15).rotationEffect(.degrees(direction + 90)) }
        Text(label).font(.system(size: 12, weight: .medium)).help(detail)
        if let applied, differsFromApplied {
          let delta = (shown > applied ? "+" : "") + format(shown - applied)
          Button(delta) { restore(applied) }
            .buttonStyle(.borderless).font(.caption.monospacedDigit()).foregroundStyle(Color.studioTint)
            .help((english ? "Restore applied value " : "恢复上次应用值 ") + format(applied))
            .accessibilityLabel((english ? "Restore " : "恢复") + label + " " + format(applied))
        }
        Spacer(minLength: 1)
        Button {
          restore(defaultValue)
        } label: {
          StudioGlyph("rotate-ccw", size: 12).frame(width: 16, height: 16)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.small).font(.system(size: 11, weight: .medium)).foregroundStyle(.secondary)
        .help((english ? "Restore default: " : "恢复默认值 ") + format(defaultValue))
        .accessibilityLabel((english ? "Reset " : "重置") + label)
        .disabled(!canReset).opacity(canReset ? 1 : 0).accessibilityHidden(!canReset)
        .studioMotion(on: canReset)
        let text = Binding<String>(get: { draft ?? format(shown) }, set: { draft = $0; invalid = false })
        TextField("", text: text)
          .font(.system(size: 12, design: .monospaced)).multilineTextAlignment(.trailing)
          .focused($editingText).studioInput(focused: editingText, compact: true)
          .frame(width: fieldWidth)
          .overlay {
            if invalid { RoundedRectangle(cornerRadius: 5).strokeBorder(.red, lineWidth: 1).allowsHitTesting(false) }
          }
          .onSubmit { if commit(keepInvalid: true) { editingText = false } }
          .onKeyPress(.escape) {
            guard editingText else { return .ignored }
            discardDraft()
            editingText = false
            return .handled
          }
          .onChange(of: editingText) { _, focused in
            if !focused { commit(keepInvalid: false) }
          }
          .help(rangeHint)
          .accessibilityLabel(label + (english ? " value" : "数值"))
          .accessibilityHint(rangeHint)
      }
      .studioMotion(on: differsFromApplied)
      .studioMotion(on: invalid)
      StudioSlider(value: shown, range: range, step: step, label: label, detail: detail) { next in
        discardDraft()
        editingText = false
        write(next)
      }
      .frame(maxWidth: .infinity)
      // The thumb follows pointer operations immediately. Only interpolate
      // external changes such as selecting a preset or restoring all values.
      .animation(edits.latest == nil ? StudioMotion.zoom.animation(reduced: reduced) : nil, value: value)
    }
    .onChange(of: value) { _, received in edits.receive(received) }
    .task(id: edits.revision) {
      // A denied/coalesced write may produce no changed-value notification.
      // Reconcile the display only, and never replay the write to PowerPoint.
      guard edits.latest != nil else { return }
      do { try await Task.sleep(for: .milliseconds(650)) } catch { return }
      edits.sent.removeAll()
    }
  }
}
