import AppKit
import SwiftUI

/// The two rendered frames share a viewport. Changing it never requests another slide export.
struct PreviewTransform: Equatable {
  static let limits: ClosedRange<CGFloat> = 1...5
  // Both editors use the same continuous size cap during a live window resize.
  static func height(width: CGFloat, ratio: CGFloat, available: CGFloat) -> CGFloat {
    let cap = min(250, max(125, available - 370))
    return min(cap, width / min(3, max(1.3, ratio)))
  }

  var zoom: CGFloat = 1
  var offset: CGSize = .zero

  func clamped(image: CGSize, box: CGSize) -> PreviewTransform {
    let sx = box.width / max(1, image.width), sy = box.height / max(1, image.height)
    let scale = max(sx, sy) * zoom
    let dx = max(0, (image.width * scale - box.width) / 2)
    let dy = max(0, (image.height * scale - box.height) / 2)
    return PreviewTransform(zoom: zoom, offset: CGSize(
      width: max(-dx, min(dx, offset.width)), height: max(-dy, min(dy, offset.height))))
  }

  func keyboardZoom(direction: Int, step: Int) -> CGFloat {
    let target = zoom + CGFloat(direction * step) / 100
    return min(Self.limits.upperBound, max(Self.limits.lowerBound, target))
  }

  func scaled(to value: CGFloat, around anchor: CGSize = .zero) -> PreviewTransform {
    let scale = min(Self.limits.upperBound, max(Self.limits.lowerBound, value))
    guard scale > 1 else { return PreviewTransform() }
    let ratio = scale / zoom
    return PreviewTransform(zoom: scale, offset: CGSize(
      width: anchor.width + (offset.width - anchor.width) * ratio,
      height: anchor.height + (offset.height - anchor.height) * ratio))
  }
}

func comparisonGap(diameter: CGFloat, displacement: CGFloat) -> CGFloat {
  sqrt(max(0, diameter * diameter - 4 * displacement * displacement))
}

struct StudioPreviewState {
  var transform = PreviewTransform()
  var split: CGFloat = 0.5
  var comparing = false
}

struct StudioInspection: ViewModifier {
  @ObservedObject var model: StudioModel
  @Binding var viewportState: StudioPreviewState
  @AppStorage("preview.zoomStep") private var zoomStep = 10
  @AppStorage("preview.labels") private var showLabels = true
  @Environment(\.isEnabled) private var enabled
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.accessibilityReduceTransparency) private var opaque
  @Environment(\.colorSchemeContrast) private var contrast
  @StudioState private var slider = false
  @StudioState private var hovering = false
  @GestureState private var dragging = false
  @StudioState private var space = UUID()
  @GestureState private var drag = CGSize.zero
  @GestureState private var pinch: MagnifyGesture.Value?
  private var transform: PreviewTransform {
    get { viewportState.transform }
    nonmutating set { viewportState.transform = newValue }
  }
  private func l(_ zh: String, _ en: String) -> String { model.english ? en : zh }
  private var tip: String {
    l("点击展开缩放条。鼠标悬停在预览上时，按 ⌘+ 放大，按 ⌘− 缩小，按 ⌘0 恢复到 100%。也可双指捏合，放大后拖动画面。",
      "Show the zoom slider. Hover and press ⌘+ to zoom in, ⌘− to zoom out or ⌘0 to reset. Pinch to zoom and drag to pan.")
  }
  func body(content: Content) -> some View {
    content.opacity(model.preview == nil ? 1 : 0)
      .overlay {
        GeometryReader { bounds in
          if let preview = model.preview {
            viewport(preview, box: bounds.size)
          }
        }
      }
      .studioMotion(on: model.preview != nil)
      .onChange(of: enabled) { _, active in if !active { slider = false; hovering = false } }
      .onChange(of: viewportState.comparing) { _, _ in hovering = false }
  }

  private func viewport(_ preview: NSImage, box: CGSize) -> some View {
    func bound(_ value: PreviewTransform) -> PreviewTransform {
      value.clamped(image: preview.size, box: box)
    }
    func magnified(_ value: MagnifyGesture.Value) -> PreviewTransform {
      let anchor = CGSize(width: (value.startAnchor.x - 0.5) * box.width,
                          height: (value.startAnchor.y - 0.5) * box.height)
      return bound(transform.scaled(to: transform.zoom * value.magnification, around: anchor))
    }
    func panned(_ shift: CGSize) -> PreviewTransform {
      var result = transform
      result.offset.width += shift.width
      result.offset.height += shift.height
      return bound(result)
    }
    let view = pinch.map(magnified) ?? panned(drag)
    let split = viewportState.split
    let before = model.state["pending"] as? Bool == true ? model.baselinePreview : nil
    let setter: (CGFloat) -> Void = { transform = bound(transform.scaled(to: $0)) }
    let zoomMotion = StudioMotion.zoom.animation(reduced: reduceMotion)
    let reset = { withAnimation(zoomMotion) { transform = PreviewTransform() } }
    return ZStack {
      ZStack {
        frame(preview, view, box)
          .id(model.previewPresetID)
          .transition(.opacity)
          .animation(model.previewPresetID == nil ? nil : StudioMotion.feedback.animation(reduced: reduceMotion),
                     value: model.previewPresetID)
        if let before, viewportState.comparing {
          frame(before, view, box)
            .mask(alignment: .leading) { Rectangle().frame(width: box.width * split) }
        }
      }
      .frame(width: box.width, height: box.height)
      .contentShape(Rectangle())
      .gesture(DragGesture(minimumDistance: 2)
        .updating($drag) { value, current, _ in current = value.translation }
        .onEnded { transform = panned($0.translation) }, isEnabled: transform.zoom > 1)
      .simultaneousGesture(MagnifyGesture()
        .updating($pinch) { value, current, _ in current = value }
        .onEnded { transform = magnified($0) })
      .onTapGesture(count: 2, perform: reset)
      .onTapGesture { slider = false }
      .background {
        if enabled {
          PreviewKeys { change in
            if change == 0 { reset() }
            else { withAnimation(zoomMotion) { setter(transform.keyboardZoom(direction: change, step: zoomStep)) } }
          }
        }
      }
      if before != nil && viewportState.comparing {
        divider(box).transition(.opacity)
      }
      VStack {
        if before != nil && viewportState.comparing && showLabels {
          HStack {
            legend(l("调整前", "Before")).opacity(split > 0.24 ? 1 : 0)
            Spacer()
            legend(l("调整后", "After")).opacity(split < 0.76 ? 1 : 0)
          }.allowsHitTesting(false)
            .studioMotion(on: split > 0.24)
            .studioMotion(on: split < 0.76)
        }
        Spacer(minLength: 0)
        HStack(spacing: 5) {
          if !slider {
            if before != nil {
              compareControls.transition(.opacity.combined(with: .scale(scale: 0.87)))
            }
            Spacer(minLength: 0)
          }
          zoomControls(view.zoom, set: setter, reset: reset)
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .studioMotion(.disclosure, on: slider)
      }.padding(8)
    }
    .studioMotion(on: before != nil)
    .studioMotion(on: showLabels)
    .studioMotion(.zoom, on: viewportState.comparing)
    .frame(width: box.width, height: box.height)
    .coordinateSpace(name: space)
    .clipped()
    .onChange(of: box) { _, _ in if enabled { transform = bound(transform) } }
  }

  private func frame(_ image: NSImage, _ view: PreviewTransform, _ box: CGSize) -> some View {
    Image(nsImage: image).resizable().interpolation(.high)
      .scaledToFill()
      .frame(width: box.width, height: box.height)
      .scaleEffect(view.zoom).offset(view.offset)
      .background(Color(nsColor: .windowBackgroundColor))
      .clipped().allowsHitTesting(false).accessibilityHidden(true)
  }

  private func legend(_ title: String) -> some View {
    Text(title).font(.caption.weight(.medium)).foregroundStyle(.white)
      .padding(.horizontal, 7).frame(height: 20).background(.black.opacity(0.54), in: Capsule())
  }

  private var compareControls: some View {
    let comparing = viewportState.comparing
    return Button {
      viewportState.comparing.toggle()
      if viewportState.comparing { viewportState.split = 0.5 }
    } label: {
      StudioGlyph("compare", size: 16).frame(width: 20, height: 20)
    }
    .buttonStyle(.glass(comparing ? .regular.tint(.indigo.opacity(0.65)) : .regular))
    .buttonBorderShape(.circle).buttonSizing(.flexible).frame(width: 28, height: 28)
    .accessibilityLabel(comparing ? l("退出左右对比", "Exit split comparison") : l("左右对比", "Split comparison"))
    .accessibilityAddTraits(comparing ? .isSelected : [])
    .help(comparing ? l("退出对比，显示调整后的效果", "Exit comparison and show the result") :
            l("左右对比 · 拖动分界线查看调整前后", "Compare before and after by dragging the divider"))
  }

  private func divider(_ box: CGSize) -> some View {
    let active = hovering || dragging
    let split = viewportState.split
    let gripX = min(max(18, box.width * split), max(18, box.width - 18))
    let diameter: CGFloat = reduceMotion ? 28 : dragging ? 30 : hovering ? 33 : 28
    let distance = box.width * split - gripX
    // Stop the rule at the edge of the glass, including when the handle is
    // clamped near a corner. A line behind clear glass bisects the chevrons.
    let gap = comparisonGap(diameter: diameter, displacement: distance)
    return ZStack {
      VStack(spacing: 0) {
        Rectangle()
        Color.clear.frame(height: gap)
        Rectangle()
      }
      .foregroundStyle(.white.opacity(active ? 1 : 0.82))
      .frame(width: active ? 2 : 1)
      .shadow(color: .black.opacity(0.5), radius: 1)
      .offset(x: distance)
      StudioGlyph("compare-grip", size: active && !reduceMotion ? 19 : 17)
        .foregroundStyle(.white)
        .shadow(color: .black.opacity(0.75), radius: 1.2, y: 0.5)
        .frame(width: diameter, height: diameter)
        .background {
          if opaque || contrast == .increased {
            Circle().fill(Color(white: 0.2))
          } else {
            Color.clear.glassEffect(.clear.interactive(!reduceMotion), in: Circle())
          }
        }
        .overlay(Circle().strokeBorder(.white.opacity(active ? 0.92 : 0.4), lineWidth: active ? 1.2 : 0.65))
        .shadow(color: .black.opacity(active ? 0.24 : 0.14), radius: active ? 4 : 2, y: 1)
    }
    .studioMotion(on: hovering)
    .studioMotion(on: dragging)
    .frame(width: 36, height: box.height)
    .contentShape(Rectangle()).pointerStyle(.columnResize)
    .background(ComparisonTracking(hovering: $hovering))
    .gesture(DragGesture(minimumDistance: 0, coordinateSpace: .named(space))
      .updating($dragging) { _, state, _ in state = true }
      .onChanged { value in
        viewportState.split = max(0, min(1, value.location.x / max(1, box.width)))
      })
    .accessibilityRepresentation {
      Slider(value: $viewportState.split, in: 0...1, step: 0.05) { Text(l("对比分界线", "Comparison divider")) }
        .accessibilityValue("\(Int((split * 100).rounded()))%")
    }
    .position(x: gripX, y: box.height / 2)
  }

  private func zoomControls(_ zoom: CGFloat, set: @escaping (CGFloat) -> Void, reset: @escaping () -> Void) -> some View {
    let percent = "\(Int((zoom * 100).rounded()))%"
    let title = l("预览缩放", "Preview zoom")
    let number = Text(percent)
      .font(.system(size: 12, weight: .semibold).monospacedDigit())
      .foregroundStyle(.white)
      .shadow(color: .black.opacity(0.72), radius: 1.3, y: 0.5)
    // Keep one glass surface attached to the trailing edge as its contents change.
    return ZStack(alignment: .trailing) {
      if slider {
        HStack(spacing: 6) {
          Button(action: reset) {
            StudioGlyph("rotate-ccw", size: 13).frame(width: 24, height: 28).contentShape(Rectangle())
          }
          .disabled(zoom <= 1).opacity(zoom <= 1 ? 0.56 : 1)
          .accessibilityLabel(l("恢复 100%", "Reset to 100%")).help(l("恢复 100%", "Reset to 100%"))
          Slider(value: Binding(get: { transform.zoom }, set: { set(($0 * 100).rounded() / 100) }),
                 in: PreviewTransform.limits)
            .controlSize(.small).tint(.white).environment(\.colorScheme, .dark)
            .accessibilityLabel(title).accessibilityValue(percent)
          number.frame(width: 39, alignment: .trailing).accessibilityHidden(true)
          Button { slider = false } label: {
            StudioGlyph("check", size: 15).frame(width: 24, height: 28).contentShape(Rectangle())
          }
          .accessibilityLabel(l("完成缩放", "Done zooming")).help(l("完成缩放", "Done zooming"))
        }
        .padding(.horizontal, 7)
        .onExitCommand { slider = false }
        .transition(.scale(scale: 0.90, anchor: .trailing).combined(with: .opacity))
      } else {
        Button { slider = true } label: {
          number.frame(width: 58, height: 30).contentShape(Capsule())
        }
        .help(tip).accessibilityLabel(title).accessibilityValue(percent)
        .transition(.opacity)
      }
    }
    .frame(height: 30)
    .foregroundStyle(.white).buttonStyle(.plain)
    .shadow(color: .black.opacity(0.46), radius: 1, y: 0.5)
    .background {
      if opaque || contrast == .increased {
        Capsule().fill(Color(white: 0.2))
      } else {
        Color.clear.glassEffect(.clear.interactive(!slider && !reduceMotion), in: Capsule())
      }
    }
    .overlay(Capsule().strokeBorder(.white.opacity(0.38), lineWidth: 0.6).allowsHitTesting(false))
    .shadow(color: .black.opacity(0.18), radius: 2, y: 1)
  }
}

// Track the full drag target, including the transparent strip around the hairline.
// The tracking view must not intercept the SwiftUI drag or the zoom controls.
private struct ComparisonTracking: NSViewRepresentable {
  @Binding var hovering: Bool
  final class Strip: NSView {
    var change: ((Bool) -> Void)?
    private var area: NSTrackingArea?
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func updateTrackingAreas() {
      super.updateTrackingAreas()
      if let area { removeTrackingArea(area) }
      let next = NSTrackingArea(rect: .zero, options: [.activeInKeyWindow, .inVisibleRect, .mouseEnteredAndExited, .mouseMoved],
                                owner: self, userInfo: nil)
      addTrackingArea(next)
      area = next
    }
    override func mouseEntered(with event: NSEvent) { change?(true) }
    override func mouseMoved(with event: NSEvent) { change?(true) }
    override func mouseExited(with event: NSEvent) { change?(false) }
  }
  func makeNSView(context: Context) -> Strip { Strip() }
  func updateNSView(_ view: Strip, context: Context) {
    view.change = { inside in if hovering != inside { hovering = inside } }
  }
  static func dismantleNSView(_ view: Strip, coordinator: ()) { view.change = nil }
}

/// Scope shortcuts to the visible preview under the pointer, including when a slider has focus.
private struct PreviewKeys: NSViewRepresentable {
  let change: (Int) -> Void
  final class Target: NSView {
    var monitor: Any?
    var action: ((Int) -> Void)?
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil }
      guard window != nil else { return }
      monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
        guard let self, let window, window.isKeyWindow, event.window === window,
              event.modifierFlags.intersection([.command, .control, .option]) == .command,
              !isHiddenOrHasHiddenAncestor, visibleRect.contains(convert(window.mouseLocationOutsideOfEventStream, from: nil))
        else { return event }
        switch event.charactersIgnoringModifiers {
        case "+", "=": action?(1)
        case "-", "−": action?(-1)
        case "0": action?(0)
        default: return event
        }
        return nil
      }
    }
  }
  func makeNSView(context: Context) -> Target { Target(frame: .zero) }
  func updateNSView(_ view: Target, context: Context) { view.action = change }
  static func dismantleNSView(_ view: Target, coordinator: ()) {
    if let monitor = view.monitor { NSEvent.removeMonitor(monitor); view.monitor = nil }
    view.action = nil
  }
}
