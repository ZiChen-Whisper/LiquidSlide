import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI

// Mount the blur beside the clip view. A filter inside the SwiftUI header
// would only sample its own transparent subtree, not the scrolling document.
struct StudioScrollBlur: NSViewRepresentable {
  let height: CGFloat
  var strength: CGFloat = 1
  var edge: VerticalEdge = .top
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
  @Environment(\.colorSchemeContrast) private var contrast

  final class FilterView: NSView {
    let fade = CAGradientLayer()

    override init(frame: NSRect) {
      super.init(frame: frame)
      wantsLayer = true
      let blur = CIFilter.gaussianBlur()
      blur.radius = 14
      backgroundFilters = [blur]
      layer?.masksToBounds = true
      fade.colors = [NSColor.white.cgColor, NSColor.white.cgColor, NSColor.clear.cgColor]
      fade.startPoint = CGPoint(x: 0.5, y: 1)
      fade.endPoint = CGPoint(x: 0.5, y: 0)
      layer?.mask = fade
      setAccessibilityElement(false)
    }

    required init?(coder: NSCoder) { nil }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
  }

  final class Anchor: NSView {
    let filter = FilterView(frame: .zero)
    var height: CGFloat = 0
    var edge: VerticalEdge = .top
    private var resizeObserver: NSObjectProtocol?

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      sync()
    }

    override func layout() {
      super.layout()
      sync()
    }

    func sync() {
      guard window != nil, height > 0, let scroll = enclosingScrollView else { detach(); return }
      if filter.superview !== scroll {
        detach()
        scroll.addSubview(filter, positioned: .above, relativeTo: scroll.contentView)
        scroll.contentView.postsFrameChangedNotifications = true
        resizeObserver = NotificationCenter.default.addObserver(
          forName: NSView.frameDidChangeNotification, object: scroll.contentView, queue: .main
        ) { [weak self] _ in MainActor.assumeIsolated { self?.sync() } }
      }
      let clip = scroll.contentView.frame
      let band = min(clip.height, height + 14)
      let y = (edge == .top) == scroll.isFlipped ? clip.minY : clip.maxY - band
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      filter.frame = NSRect(x: clip.minX, y: y, width: clip.width, height: band)
      filter.fade.startPoint.y = edge == .top ? 1 : 0
      filter.fade.endPoint.y = edge == .top ? 0 : 1
      filter.fade.frame = filter.bounds
      CATransaction.commit()
    }

    func detach() {
      if let resizeObserver { NotificationCenter.default.removeObserver(resizeObserver) }
      resizeObserver = nil
      filter.removeFromSuperview()
    }
  }

  func makeNSView(context: Context) -> Anchor { Anchor(frame: .zero) }
  func updateNSView(_ view: Anchor, context: Context) {
    view.height = reduceTransparency || strength <= 0 ? 0 : height
    view.filter.alphaValue = strength
    view.edge = edge
    view.filter.fade.locations = [0, contrast == .increased ? 0.76 : 0.54, 1]
    view.sync()
  }
  static func dismantleNSView(_ view: Anchor, coordinator: ()) { view.detach() }
}

// Honor Reduce Transparency on the fixed controls, independently of the scroll layer.
struct StudioScrollHeader: ViewModifier {
  var titlebarHeight: CGFloat = 0
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
  func body(content: Content) -> some View {
    content.background {
      if reduceTransparency {
        Color(nsColor: .windowBackgroundColor).padding(.top, -titlebarHeight)
      }
    }
  }
}
