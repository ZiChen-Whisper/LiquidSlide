import SwiftUI

/// Only fixed counters and elapsed milliseconds are retained. Never record names, paths or errors.
@MainActor enum StudioMetrics {
  static let stages = ["cold","warm","ready","preview","apply","ribbon"]
  static let start = Date()
  static var launched = false
  static func values(_ stage: String) -> [Int] {
    UserDefaults.standard.array(forKey:"liquidslide.timing." + stage) as? [Int] ?? []
  }
  static func add(_ stage:String, _ elapsed:Double) {
    guard stages.contains(stage), elapsed.isFinite, elapsed >= 0, elapsed < 600000 else { return }
    let samples = values(stage).suffix(99) + [Int(elapsed.rounded())]
    UserDefaults.standard.set(Array(samples), forKey:"liquidslide.timing." + stage)
  }
  static func columns(_ stage:String) -> [String] {
    let sorted = values(stage).sorted()
    guard !sorted.isEmpty else { return ["0","—","—"] }
    let n = sorted.count
    return [String(n),String((sorted[(n-1)/2]+sorted[n/2])/2),String(sorted[Int(ceil(Double(n)*0.95))-1])]
  }
}

struct StudioDiagnostics: View {
  @ObservedObject var model:StudioModel
  @StudioState private var windows: Int?
  @StudioState private var copied = false
  private let chinese = ["冷启动","再次打开","可操作","预览生成","工作台写入","功能区写入"]
  private var status: String {
    if model.movedDocument != nil { return "RENAMED" }
    if model.switchingTo != nil { return "CONNECTING" }
    switch model.issue {
    case nil: return model.documentKey == nil ? "NO_WINDOW" : "CONNECTED"
    case .service: return "SERVICE_OFFLINE"
    case .unreadable: return "READ_FAILED"
    case .denied: return "AUTOMATION_DENIED"
    case .missing: return "WINDOW_MISSING"
    }
  }
  private var version: String {
    let info = Bundle.main.infoDictionary
    return (info?["CFBundleShortVersionString"] as? String ?? "") + " (" + (info?["CFBundleVersion"] as? String ?? "") + ")"
  }
  private var summary: String {
    (["LiquidSlide " + version, "service=" + (windows == nil ? "unavailable":"ready"),"state=" + status,
      "windows=" + (windows.map(String.init) ?? "?"),"last=" + model.lastStage, "ms  n  median  p95"]
      + StudioMetrics.stages.map { $0 + " " + StudioMetrics.columns($0).joined(separator:" ") }).joined(separator:"\n")
  }
  var body: some View {
    VStack(alignment:.leading,spacing:10) {
      Text("LiquidSlide " + version).font(.callout)
      HStack {
        Circle().fill(status == "CONNECTED" ? Color.green : Color.orange).frame(width:7,height:7)
        Text(status == "CONNECTED" ? (model.english ? "Connected" : "已连接") : status)
        Spacer()
        Text((windows.map(String.init) ?? "—") + (model.english ? " windows":" 个窗口"))
      }.font(.callout)
      Divider()
      Grid(alignment:.trailing,horizontalSpacing:14,verticalSpacing:8) {
        GridRow {
          Text(model.english ? "Stage (ms)" : "耗时（毫秒）").gridColumnAlignment(.leading)
          Text(model.english ? "Runs" : "次数")
          Text(model.english ? "Median" : "中位数")
          Text("P95")
        }.font(.caption).foregroundStyle(.secondary)
        ForEach(StudioMetrics.stages.indices,id:\.self) { index in
          let stage = StudioMetrics.stages[index]
          let values = StudioMetrics.columns(stage)
          GridRow {
            Text(model.english ? stage.capitalized : chinese[index])
            ForEach(0..<3,id:\.self) { column in Text(values[column]).monospacedDigit() }
          }.font(.callout)
        }
      }
      Text(model.english ? "Last 100 samples per stage. No files, paths or slide content." : "各阶段保留最近 100 次耗时。摘要不含文稿、路径或图形内容。")
        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
      Button(copied ? (model.english ? "Copied" : "已复制") : (model.english ? "Copy diagnostics" : "复制诊断摘要")) {
        NSPasteboard.general.clearContents(); copied = NSPasteboard.general.setString(summary, forType:.string)
      }.buttonStyle(.glass).buttonBorderShape(.capsule)
    }
    .studioMotion(on: status)
    .studioMotion(on: windows)
    .studioMotion(on: copied)
    .task {
      struct List:Decodable { let windows:[String] }
      if let data = try? await panelRequest("documents",["client":model.sessionClient]) {
        windows = try? JSONDecoder().decode(List.self,from:data).windows.count
      }
    }
  }
}

@MainActor final class RibbonFeedback {
  private var hide: Task<Void,Never>?
  private var token = ""
  private let hud = NSPanel(contentRect:.zero,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
  func receive(_ url:URL, english:Bool) {
    let parts = url.pathComponents
    guard parts.count == 4, UUID(uuidString:parts[1]) != nil, let duration = Int(parts[3]),
          ["applying","applied","failed"].contains(parts[2]) else { return }
    let pending = parts[2] == "applying", ok = parts[2] == "applied"
    if pending { token = parts[1] } else if token != parts[1] && !token.isEmpty { return }
    if ok { StudioMetrics.add("ribbon",Double(duration)) }
    let text = pending ? (english ? "Applying material…" : "正在应用材质…") :
      ok ? (english ? "Material applied" : "已应用到图形") : (english ? "Could not apply. Check the selection." : "应用失败，请检查选区")
    guard let frame = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame else { return }
    let content = NSHostingView(rootView:HStack(spacing:7) {
      if pending { ProgressView().controlSize(.small) }
      else { StudioGlyph(ok ? "check" : "circle-alert",size:16).foregroundStyle(ok ? Color.studioTint : .red) }
      Text(text).font(.callout.weight(.medium))
    }.padding(.horizontal,15).padding(.vertical,9).glassEffect(.regular,in:Capsule()).fixedSize().padding(6))
    hud.animationBehavior = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? .none : .utilityWindow
    hud.backgroundColor = .clear
    hud.isOpaque = false
    hud.hidesOnDeactivate = false
    hud.level = .floating
    hud.ignoresMouseEvents = true
    hud.contentView = content
    let size = content.fittingSize
    let destination = NSRect(x:frame.midX - size.width/2, y:frame.maxY-size.height-14,width:size.width,height:size.height)
    hud.moveStudioWindow(to: destination)
    hud.orderFrontRegardless()
    hide?.cancel()
    hide = Task { [weak self] in
      do { try await Task.sleep(for:.seconds(pending ? 15 : ok ? 1.6 : 4)) } catch { return }
      self?.hud.orderOut(nil); self?.token = ""
    }
  }
}
