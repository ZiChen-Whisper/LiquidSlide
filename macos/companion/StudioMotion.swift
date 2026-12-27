import SwiftUI

/// Short responses for controls, longer curves when a region changes size.
/// Bind these to discrete events only. Pointer tracking and rendered frames run directly.
enum StudioMotion {
  case feedback, zoom, disclosure, navigation

  func animation(reduced: Bool) -> Animation? {
    guard !reduced else { return nil }
    switch self {
    case .feedback: return .easeOut(duration: 0.15)
    case .zoom: return .smooth(duration: 0.19)
    case .disclosure: return .smooth(duration: 0.25)
    case .navigation: return .smooth(duration: 0.28)
    }
  }
}

private struct StudioChange<Value: Equatable>: ViewModifier {
  let style: StudioMotion
  let value: Value
  @Environment(\.accessibilityReduceMotion) private var reduced
  func body(content: Content) -> some View {
    content.animation(style.animation(reduced: reduced), value: value)
  }
}

extension View {
  func studioMotion<Value: Equatable>(_ style: StudioMotion = .feedback, on value: Value) -> some View {
    modifier(StudioChange(style: style, value: value))
  }
}

/// Only the viewport height changes. The child keeps its measured size while
/// the scroll view below moves with it, even if the transition is reversed.
struct StudioReveal: Layout {
  var progress: CGFloat
  var animatableData: CGFloat {
    get { progress }
    set { progress = newValue }
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let child = subviews.first else { return .zero }
    let full = child.sizeThatFits(.init(width: proposal.width, height: nil))
    return CGSize(width: full.width, height: full.height * min(1, max(0, progress)))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: .init(width: bounds.width, height: nil))
  }
}

extension NSWindow {
  func moveStudioWindow(to target: NSRect, duration: TimeInterval = 0.17) {
    guard isVisible, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
          screen?.frame.intersects(target) == true else {
      setFrame(target, display: true)
      return
    }
    NSAnimationContext.runAnimationGroup { context in
      context.duration = duration
      context.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
      animator().setFrame(target, display: true)
    }
  }
}
