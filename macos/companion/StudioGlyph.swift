import SwiftUI

/// Template artwork inherits the native control's foreground, including disabled states.
struct StudioGlyph: View {
  let name: String
  let size: CGFloat
  let filled: Bool
  @MainActor private static var images: [String: NSImage] = [:]

  nonisolated init(_ name: String, size: CGFloat = 15, filled: Bool = false) {
    self.name = name
    self.size = size
    self.filled = filled
  }

  var artwork: NSImage {
    let key = filled ? name + "-filled" : name
    if let cached = Self.images[key] { return cached }
    guard let url = Bundle.main.url(forResource: name, withExtension: "svg", subdirectory: "Glyphs"),
          var svg = try? String(contentsOf: url, encoding: .utf8) else { return NSImage() }
    svg = svg.replacingOccurrences(of: "currentColor", with: "#000")
      .replacingOccurrences(of: "stroke-width=\"2\"", with: "stroke-width=\"1.65\"")
    if filled { svg = svg.replacingOccurrences(of: "fill=\"none\"", with: "fill=\"#000\"") }
    guard let image = NSImage(data: Data(svg.utf8)) else { return NSImage() }
    image.isTemplate = true
    Self.images[key] = image
    return image
  }

  var body: some View {
    Image(nsImage: artwork).renderingMode(.template).resizable().scaledToFit()
      .frame(width: size, height: size).accessibilityHidden(true)
  }
}

extension Label where Title == Text, Icon == StudioGlyph {
  init(_ title: String, glyph: String) {
    self.init { Text(title) } icon: { StudioGlyph(glyph) }
  }
}
