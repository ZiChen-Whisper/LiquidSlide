import AppKit

@main
enum StudioValues {
  static func main() {
    for style in [StudioMotion.feedback, .zoom, .disclosure, .navigation] {
      precondition(style.animation(reduced: true) == nil)
      precondition(style.animation(reduced: false) != nil)
    }
    precondition(comparisonGap(diameter: 28, displacement: 0) == 28)
    precondition(comparisonGap(diameter: 28, displacement: -18) == 0)
    precondition(comparisonGap(diameter: 30, displacement: 9) == 24)
    for width: CGFloat in [268, 300, 660] {
      func height(_ available: CGFloat) -> CGFloat {
        PreviewTransform.height(width: width, ratio: 1.52, available: available)
      }
      precondition(height(430) == 125)
      for available in 430...850 {
        let delta = height(CGFloat(available) + 1) - height(CGFloat(available))
        precondition((0...1).contains(delta))
      }
    }
    let box = CGSize(width: 300, height: 200)
    let image = CGSize(width: 900, height: 500)
    let view = PreviewTransform()
    precondition(view.scaled(to: 100).zoom == 5)
    precondition(view.scaled(to: 0).zoom == 1)
    let zoomed = PreviewTransform(zoom: 1.5)
    for step in [5, 10, 25] {
      for direction in [-1, 1] {
        let target = zoomed.keyboardZoom(direction: direction, step: step)
        precondition(abs(target * 100 - CGFloat(150 + direction * step)) < 0.0001)
      }
    }
    precondition(PreviewTransform(zoom: 1.03).keyboardZoom(direction: -1, step: 10) == 1)
    precondition(PreviewTransform(zoom: 4.9).keyboardZoom(direction: 1, step: 25) == 5)
    let nearEdge = view.scaled(to: 2, around: CGSize(width: 99, height: -35))
    precondition(nearEdge.offset == CGSize(width: -99, height: 35))
    precondition(nearEdge.scaled(to: 1).clamped(image: image, box: box) == view)
    let panned = PreviewTransform(zoom: 2, offset: CGSize(width: 1000, height: -1000))
    precondition(panned.clamped(image: image, box: box).offset == CGSize(width: 210, height: -100))
    for viewport in [box, CGSize(width: 268, height: 125), CGSize(width: 660, height: 250)] {
      for source in [image, CGSize(width: 150, height: 370), CGSize(width: 480, height: 315)] {
        let cover = max(viewport.width / source.width, viewport.height / source.height)
        for factor in [0.3, 1, 1.5, 5, 6] {
          let result = panned.scaled(to: factor).clamped(image: source, box: viewport)
          precondition(source.width * cover * result.zoom >= viewport.width + abs(result.offset.width) * 2 - 0.001)
          precondition(source.height * cover * result.zoom >= viewport.height + abs(result.offset.height) * 2 - 0.001)
        }
      }
    }
    for rgb in ["146,208,80", "rgb(146, 208, 80)", "RGB（146，208，80）", "(146 208 80)", "146\t208\t80", " 146, 208, 80\n"] {
      precondition(StudioRGB(rgb: rgb)?.hex == "#92D050")
    }
    for invalid in ["rgb(256, 12, 0)", "1,2", "1,,,3", "1,2,3,4", "(-1 2 3)", "12.5,2,3", "1, 2, 3)", "rgb(1, 2, 3"] {
      precondition(StudioRGB(rgb: invalid) == nil)
    }
    precondition(StudioRGB(hex: "＃92D050")?.triplet == "146, 208, 80")
    precondition(StudioRGB(hex: " #abC ")?.hex == "#AABBCC")
    precondition(StudioRGB(hex: "Ff6300") == StudioRGB(components: ["255", "99", "0"]))
    precondition(StudioRGB(hex: "XXXXXX") == nil && StudioRGB(hex: "#ffff") == nil)
    precondition(StudioRGB(components: ["16","-1","8"]) == nil && StudioRGB(components: ["256","0","1"]) == nil)
    precondition(StudioRGB(components: ["0","0","0"])?.hex == "#000000")
    precondition(limitedPresetText(String(repeating: "a", count: 39) + "💡", to: 40).utf16.count == 39)
    print("Motion preferences, comparison handle, preview bounds, anchor, reset, RGB, HEX and preset text passed.")
  }
}
