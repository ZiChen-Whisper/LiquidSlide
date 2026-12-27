import AppKit
import SwiftUI

/// Match the sRGB integers used by presentation editors and CSS.
struct StudioRGB: Equatable {
  let red, green, blue: Int
  var channels: [Int] { [red, green, blue] }
  var hex: String { String(format: "#%02X%02X%02X", red, green, blue) }
  var color: Color { Color(.sRGB, red: Double(red)/255, green: Double(green)/255, blue: Double(blue)/255) }

  init(_ value: Int) {
    red = value >> 16 & 255
    green = value >> 8 & 255
    blue = value & 255
  }
  init(_ value: NSColor) {
    let color = value.usingColorSpace(.sRGB) ?? .white
    func byte(_ n: CGFloat) -> Int { Int((min(1, max(0, n)) * 255).rounded()) }
    red = byte(color.redComponent)
    green = byte(color.greenComponent)
    blue = byte(color.blueComponent)
  }
  init?(hex: String) {
    var digits = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if digits.first == "#" || digits.first == "＃" { digits.removeFirst(); digits = digits.trimmingCharacters(in: .whitespaces) }
    guard digits.count == 3 || digits.count == 6, digits.allSatisfy({ $0.isHexDigit && $0.isASCII }) else { return nil }
    if digits.count == 3 { digits = digits.map { "\($0)\($0)" }.joined() }
    guard let value = Int(digits, radix: 16) else { return nil }
    self.init(value)
  }
  var triplet: String { channels.map(String.init).joined(separator: ", ") }

  init?(rgb: String) {
    var text = rgb.lowercased().replacingOccurrences(of: "，", with: ",")
      .replacingOccurrences(of: "（", with: "(").replacingOccurrences(of: "）", with: ")")
      .trimmingCharacters(in: .whitespacesAndNewlines)
    if text.hasPrefix("rgb") { text = String(text.dropFirst(3)).trimmingCharacters(in: .whitespaces) }
    if text.hasPrefix("(") && text.hasSuffix(")") { text = String(text.dropFirst().dropLast()) }
    let parts = text.contains(",") ? text.components(separatedBy: ",") : text.split(whereSeparator: \.isWhitespace).map(String.init)
    let numbers = parts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
    guard numbers.allSatisfy({ !$0.isEmpty && $0.allSatisfy { $0.isASCII && $0.isNumber } }) else { return nil }
    self.init(components: numbers)
  }

  init?(components: [String]) {
    let bytes = components.compactMap { Int($0.trimmingCharacters(in: .whitespaces)) }
    guard components.count == 3, bytes.count == 3, bytes.allSatisfy({ (0...255).contains($0) }) else { return nil }
    red = bytes[0]; green = bytes[1]; blue = bytes[2]
  }
}

struct StudioColorControl: View {
  let title: String
  let english: Bool
  @Binding var selection: Color
  var enableTint: (() -> Void)? = nil
  @StudioState private var picking = false

  var body: some View {
    Button { picking.toggle() } label: {
      HStack(spacing: 7) {
        Text(title).font(.system(size: 12, weight: .medium))
        Spacer()
        Text(StudioRGB(NSColor(selection)).hex).font(.system(.caption, design: .monospaced)).foregroundStyle(.secondary)
        Capsule().fill(selection).overlay { Capsule().strokeBorder(.primary.opacity(0.22)) }
          .frame(width: 55, height: 22)
      }.contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(title)
    .popover(isPresented: $picking, attachmentAnchor: .rect(.bounds)) {
      VStack(spacing: 0) {
        StudioColorPalette(title: title, english: english, selection: $selection) { picking = false }
        if let enableTint { TintHint(english: english, enable: enableTint).padding([.horizontal, .bottom], 12) }
      }.frame(width: 284).fixedSize(horizontal: false, vertical: true)
        .studioMotion(on: enableTint != nil)
        .modifier(StudioPopoverSurface())
    }
  }
}

private struct StudioColorPalette: View {
  let title: String
  let english: Bool
  @Binding var selection: Color
  let close: () -> Void
  @StudioState private var hex: String
  @StudioState private var rgbText: String
  @StudioState private var current: StudioRGB
  @StudioState private var invalid = false
  @StudioState private var sampler: NSColorSampler?
  @FocusState private var field: Int?
  private func l(_ zh: String, _ en: String) -> String { english ? en : zh }

  init(title: String, english: Bool, selection: Binding<Color>, close: @escaping () -> Void) {
    self.title = title
    self.english = english
    _selection = selection
    self.close = close
    let rgb = StudioRGB(NSColor(selection.wrappedValue))
    _current = State(initialValue: rgb)
    _hex = State(initialValue: rgb.hex)
    _rgbText = State(initialValue: rgb.triplet)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 7) {
        Circle().fill(current.color).overlay { Circle().strokeBorder(.primary.opacity(0.2)) }.frame(width: 19, height: 19)
        Text(title).font(.headline)
        Spacer()
        Button(action: sample) {
          Label(l("取色器", "Eyedropper"), systemImage: "eyedropper")
        }.buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
          .disabled(sampler != nil).help(l("从屏幕取色，按 Esc 取消", "Pick a screen color. Escape cancels."))
        Button { if commit() { close() } } label: { StudioGlyph("check", size: 13) }
          .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.small)
          .accessibilityLabel(l("完成", "Done"))
      }
      spectrum
      Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 8) {
        GridRow {
          Text("HEX").foregroundStyle(.secondary)
          TextField("#RRGGBB", text: $hex)
            .focused($field, equals: 0).studioInput(focused: field == 0)
            .accessibilityLabel(l("十六进制颜色", "Hex color"))
            .onChange(of: hex) { _, value in
              guard field == 0 else { return }
              invalid = false
              if let color = StudioRGB(hex: value) { publish(color, preserve: 0) }
            }
        }
        GridRow {
          Text("RGB").foregroundStyle(.secondary)
          TextField("0, 0, 0", text: $rgbText)
            .focused($field, equals: 1).studioInput(focused: field == 1)
            .accessibilityLabel("RGB")
            .onChange(of: rgbText) { _, value in
              guard field == 1 else { return }
              invalid = false
              if let color = StudioRGB(rgb: value) { publish(color, preserve: 1) }
            }
        }
      }.font(.system(.callout, design: .monospaced))
        .onSubmit { if commit() { field = nil } }
      if invalid {
        Text(l("请输入 3 或 6 位 HEX，RGB 各项范围为 0–255。", "Use 3 or 6 hex digits and RGB values from 0 to 255."))
          .font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
      }
    }.padding(13)
      .studioMotion(on: invalid)
      .studioMotion(on: sampler != nil)
      .onChange(of: field) { old, _ in
        guard let old else { return }
        _ = commit(index: old)
      }
      .onExitCommand { if sampler == nil { close() } }
      .interactiveDismissDisabled(sampler != nil)
  }

  private var spectrum: some View {
    GeometryReader { box in
      ZStack {
        LinearGradient(colors: (0...12).map { Color(hue: Double($0)/12, saturation: 1, brightness: 1) },
                       startPoint: .leading, endPoint: .trailing)
        LinearGradient(colors: [.white, .clear, .black], startPoint: .top, endPoint: .bottom)
      }
      .clipShape(.rect(cornerRadius: 9))
      .overlay {
        let color = NSColor(current.color).usingColorSpace(.sRGB) ?? .white
        let x = color.hueComponent * box.size.width
        let y = (color.brightnessComponent < 1 ? 1 - color.brightnessComponent / 2 : color.saturationComponent / 2) * box.size.height
        Circle().fill(current.color).frame(width: 13, height: 13)
          .overlay(Circle().stroke(.white, lineWidth: 2)).shadow(color: .black.opacity(0.55), radius: 2)
          .position(x: min(box.size.width-6, max(6, x)), y: min(box.size.height-6, max(6, y)))
          .allowsHitTesting(false)
      }
      .contentShape(Rectangle())
      .gesture(DragGesture(minimumDistance: 0).onChanged { drag in
        let x = min(1, max(0, drag.location.x / box.size.width))
        let y = min(1, max(0, drag.location.y / box.size.height))
        let rgb = NSColor(Color(hue: x, saturation: min(1, y*2), brightness: min(1, (1-y)*2)))
        choose(StudioRGB(rgb))
      })
    }.frame(height: 132).accessibilityHidden(true)
  }

  private func sample() {
    field = nil
    let picker = NSColorSampler()
    sampler = picker
    picker.show { color in
      sampler = nil
      if let color { choose(StudioRGB(color)) }
    }
  }
  private func publish(_ rgb: StudioRGB, preserve: Int? = nil) {
    if rgb != current { current = rgb; selection = rgb.color }
    if preserve != 0 { hex = rgb.hex }
    if preserve != 1 { rgbText = rgb.triplet }
    invalid = false
  }
  private func choose(_ rgb: StudioRGB) {
    field = nil
    publish(rgb)
  }
  private func commit(index: Int? = nil) -> Bool {
    let active = index ?? field
    guard let active else { return !invalid }
    guard let color = active == 0 ? StudioRGB(hex: hex) : StudioRGB(rgb: rgbText) else {
      invalid = true
      return false
    }
    publish(color)
    return true
  }
}
