// Run from the repository root with swift macos/generate-ribbon-icons.swift.
import AppKit

let base = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let glyphs = [
  "open": "panel-right-open", "shadow": "square-shadow", "outline": "square-dashed-off",
  "pins": "gallery-vertical-end", "favorite": "bookmark", "preferences": "settings-2", "about": "info"
]

func render(_ name: String, circular: Bool = false, imageForSize: (Int) -> NSImage) throws {
  for pixels in [16, 32, 80] {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    context.imageInterpolation = .high
    var box = NSRect(x: 0, y: 0, width: pixels, height: pixels)
    if circular {
      box = box.insetBy(dx: box.width * 0.075, dy: box.height * 0.075)
      NSBezierPath(ovalIn: box).addClip()
    } else {
      // Allow extra ink at 16 px so compact ribbon glyphs survive downsampling.
      let padding = CGFloat(pixels) * (pixels == 16 ? 0.045 : 0.115)
      box = box.insetBy(dx: padding, dy: padding)
    }
    imageForSize(pixels).draw(in: box)
    context.flushGraphics()
    NSGraphicsContext.restoreGraphicsState()
    try bitmap.representation(using: .png, properties: [:])!.write(
      to: base.appendingPathComponent("macos/icons/\(name)-\(pixels).png"))
  }
}

for (name, glyph) in glyphs {
  let source = try String(contentsOf: base.appendingPathComponent("macos/ribbon-glyphs/\(glyph).svg"), encoding: .utf8)
  for (suffix, ink) in [("", "#000000"), ("-dark", "#ffffff")] {
    let svg = source.replacingOccurrences(of: "currentColor", with: ink)
    try render(name + suffix) { pixels in
      let outline = pixels == 16 ? svg : svg.replacingOccurrences(of: "stroke-width=\"2\"", with: "stroke-width=\"1.65\"")
      guard let image = NSImage(data: Data(outline.utf8)) else { fatalError(glyph) }
      return image
    }
  }
}
for name in ["clear", "white", "black", "frost"] {
  let swatch = NSImage(contentsOf: base.appendingPathComponent("macos/ribbon-swatches/\(name).webp"))!
  try render(name, circular: true) { _ in swatch }
}
