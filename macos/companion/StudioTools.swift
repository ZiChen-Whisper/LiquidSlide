import SwiftUI
import UniformTypeIdentifiers

enum StudioTool: String, Identifiable {
  case batch, transfer, diagnostics
  var id: String { rawValue }
}

extension StudioModel {
  private func transferFailure(_ message: String) {
    transfer = ["phase":"error","message":message]
    tool = .transfer
  }
  func choosePresets() {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [.json]
    panel.allowsMultipleSelection = false
    guard panel.runModal() == .OK, let url = panel.url else { return }
    do {
      let handle = try FileHandle(forReadingFrom: url)
      defer { try? handle.close() }
      let limit = 2 * 1024 * 1024
      guard let bytes = try handle.read(upToCount: limit + 1), bytes.count <= limit,
            let file = try JSONSerialization.jsonObject(with: bytes) as? [String:Any],
            file["format"] as? String == "LiquidSlide/1" else { throw CocoaError(.fileReadCorruptFile) }
      transfer = ["phase":"reading"]
      tool = .transfer
      send("previewImport", ["file":file])
    } catch { transferFailure(english ? "Choose a LiquidSlide preset file up to 2 MB." : "请选择不超过 2 MB 的 LiquidSlide 预设文件。") }
  }

  func undoTransfer() {
    transfer = ["phase":"reading"]; tool = .transfer
    send("undoImport")
  }

  func exportPresets() {
    let rows = (state["presets"] as? [[String:Any]] ?? []).map { row in
      row.filter { ["name","description","settings"].contains($0.key) }
    }
    guard !rows.isEmpty else { return }
    let panel = NSSavePanel()
    panel.nameFieldStringValue = "LiquidSlide.json"
    panel.allowedContentTypes = [.json]
    guard panel.runModal() == .OK, let url = panel.url else { return }
    do {
      let data = try JSONSerialization.data(withJSONObject:["format":"LiquidSlide/1","presets":rows], options:[.prettyPrinted,.sortedKeys])
      guard rows.count <= 500, data.count <= 2097152 else {
        transferFailure(english ? "Export supports up to 500 presets and 2 MB." : "一次最多导出 500 个预设，文件上限为 2 MB。")
        return
      }
      try data.write(to:url,options:.atomic)
      transfer = ["phase":"exported","count":rows.count]; tool = .transfer
    } catch { transferFailure(english ? "Could not save presets." : "无法写入预设文件，请换一个位置。") }
  }
}

struct StudioToolsView: View {
  @ObservedObject var model: StudioModel
  let tool: StudioTool
  var dismissPanel: (() -> Void)? = nil
  @StudioState private var all = false
  @StudioState private var mode = "skip"
  @StudioState private var stopping = false
  private var data: [String:Any] { tool == .batch ? model.batch : model.transfer }
  private var phase: String { data["phase"] as? String ?? "" }
  private var working: Bool { tool != .diagnostics && ["reading","running"].contains(phase) }
  private var ready: Bool { model.connectionNotice == nil && model.state["busy"] as? Bool == false }
  private func l(_ zh:String, _ en:String) -> String { model.english ? en : zh }
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      if tool == .batch {
        ScrollView {
          batch.frame(maxWidth: .infinity, alignment: .topLeading)
        }.scrollBounceBehavior(.basedOnSize)
      } else {
        Text(tool == .transfer ? l("个人预设","My presets") : l("性能与诊断","Performance & diagnostics"))
          .font(.title3.weight(.semibold))
        if tool == .diagnostics { StudioDiagnostics(model:model) }
        else if phase == "error" {
          Text(data["message"] as? String ?? l("操作失败","Operation failed")).foregroundStyle(.red).font(.callout)
        } else if phase == "reading" { ProgressView().controlSize(.small) }
        else { transfer }
      }
      HStack {
        Spacer()
        if tool == .batch && (model.batchRunning || phase == "reading") {
          Button(stopping ? l("正在停止…","Stopping…") : phase == "reading" ? l("停止扫描","Stop scan") : l("停止刷新","Stop")) {
            stopping = true; model.send("cancelGlass")
          }.disabled(stopping)
        } else {
          Button(l("关闭","Close")) {
            if let dismissPanel { dismissPanel() } else { model.tool = nil }
          }.disabled(working).keyboardShortcut(.cancelAction)
          if tool == .batch && phase != "finished" {
            let total = data["total"] as? Int ?? 0
            let apply = phase == "ready" && total > 0
            Button(apply ? l("刷新 \(total) 个图形","Refresh \(total) shapes") : l("扫描图形","Scan shapes")) {
              stopping = false
              model.batchRunning = true
              if apply {
                model.batch = ["phase":"running","total":total]
                model.send("refreshGlass")
              } else {
                model.batch = ["phase":"reading"]
                model.send("scanGlass",["all":all])
              }
            }.modifier(StudioPrimaryAction())
              .disabled(!ready || working || model.state["pending"] as? Bool == true)
          }
        }
      }.buttonStyle(.glass).buttonBorderShape(.capsule)
    }
    .padding(18).frame(width: tool == .batch ? 366 : 328,alignment:.leading)
    .fixedSize(horizontal:false,vertical:tool != .batch)
    .studioMotion(on: phase)
    .studioMotion(on: stopping)
    .studioMotion(on: mode)
    .interactiveDismissDisabled(working)
  }

  private var batch: some View {
    VStack(alignment: .leading, spacing: 10) {
      batchContent
    }
  }

  @ViewBuilder private var batchContent: some View {
    let total = data["total"] as? Int ?? 0
    let done = data["completed"] as? Int ?? 0
    if phase == "running" || phase == "finished" {
      ProgressView(value:Double(done),total:Double(max(1,total))).studioMotion(on: done)
      Text(l("已更新 \(done) / \(total) 个图形","Updated \(done) of \(total) shapes"))
        .contentTransition(.numericText()).studioMotion(on: done)
      if let name = data["failed"] as? String {
        Text(l("已在「\(name)」停止，请核对选区和文稿。","Stopped at “\(name)”. Check the selection.")).foregroundStyle(.red)
      }
      if data["cancelled"] as? Bool == true { Text(l("已停止，保留完成的更改。","Stopped. Completed changes were kept.")) }
      if data["restored"] as? Bool == false { Text(l("选区已改变，请检查当前图形。","Selection changed. Check the active shape.")) }
    } else {
      VStack(alignment: .leading, spacing: 12) {
        Text(l("移动图形或更换背景后，按每个图形原有的玻璃参数重新计算折射。", "After moving shapes or changing the background, recalculate refraction with each shape’s saved settings."))
          .font(.callout).fixedSize(horizontal: false, vertical: true)
        Picker(l("范围","Scope"),selection:$all) {
          Text(l("当前页","Current slide")).tag(false)
          Text(l("整份文稿","Presentation")).tag(true)
        }.pickerStyle(.segmented).labelsHidden().disabled(working).buttonSizing(.flexible)
          .onChange(of: all) { _,_ in model.batch = [:] }
        if let notice = model.connectionNotice {
          Text(notice).font(.callout).foregroundStyle(.secondary)
        } else if model.state["pending"] as? Bool == true {
          Text(l("请先应用或还原当前图形的参数。","Apply or revert the current edits first.")).font(.callout)
        } else if phase == "reading" {
          HStack {
            ProgressView().controlSize(.small)
            Text(data["compatibility"] as? Bool == true
              ? l("正在逐个检查图形，结束后恢复选区。", "Checking shapes individually. Selection will be restored.")
              : l("正在查找玻璃图形…","Finding glass shapes…"))
          }.font(.callout)
        } else if phase == "error" {
          Text(data["message"] as? String ?? l("扫描失败","Scan failed")).foregroundStyle(.red).font(.callout)
        } else if phase == "ready" && total > 0 {
          Text(l("找到 \(total) 个玻璃图形","Found \(total) glass shapes")).font(.headline)
          Text(l("刷新会切换选区，停止后保留已完成的更改。","Selection changes during refresh. Stopping keeps completed changes."))
            .font(.caption).foregroundStyle(.secondary)
        } else {
          Text(phase == "ready" ? l("没有找到保存了玻璃参数的独立图形。","No standalone glass shapes found.") :
            l("只扫描已有玻璃效果的独立图形。确认数量后才会写入文稿。","Scan standalone glass shapes only. No changes until you confirm the count."))
            .font(.callout).foregroundStyle(.secondary)
        }
      }
    }
  }

  @ViewBuilder private var transfer: some View {
    let rows = data["rows"] as? [[String:Any]] ?? []
    let count = data["count"] as? Int ?? 0
    if phase == "ready" {
      let conflicts = rows.filter { $0["conflict"] as? Bool == true }
      Text(l("共 \(rows.count) 个预设，\(conflicts.count) 个同名","\(rows.count) presets, \(conflicts.count) name conflicts"))
      if !conflicts.isEmpty {
        Picker(l("同名时","Conflicts"),selection:$mode) {
          Text(l("跳过","Skip")).tag("skip")
          Text(l("另存","Copy")).tag("copy")
          Text(l("替换","Replace")).tag("replace")
        }.pickerStyle(.segmented).labelsHidden()
      }
      ScrollView {
        VStack(alignment:.leading,spacing:9) {
          ForEach(rows.indices,id:\.self) { i in
            let row = rows[i]
            let conflict = row["conflict"] as? Bool == true
            let copy = conflict && (mode == "copy" || (mode == "replace" && row["replaceable"] as? Bool != true))
            HStack {
              Text(row[copy ? "copy":"name"] as? String ?? "").lineLimit(1)
              Spacer()
              Text(!conflict ? l("新增","Add") : mode == "skip" ? l("跳过","Skip") : copy ? l("另存","Copy") : l("替换","Replace"))
                .font(.caption).foregroundStyle(.secondary)
            }
            if row["replaceable"] as? Bool == true, let lines = row["differences"] as? [String] {
              if lines.isEmpty { Text(l("参数相同","Identical settings")).font(.caption).foregroundStyle(.secondary) }
              ForEach(lines, id:\.self) { line in
                Text(line).font(.caption).monospacedDigit().foregroundStyle(.secondary)
                  .fixedSize(horizontal:false, vertical:true)
              }
            }
          }
        }
      }.frame(height:min(180, CGFloat(rows.reduce(0) { h,row in
        h + 31 + 24 * max(1,(row["differences"] as? [String])?.count ?? 0)
      }))).scrollBounceBehavior(.basedOnSize)
      Button(l("确认导入","Import")) { model.transfer = ["phase":"reading"]; model.send("importPresets",["mode":mode]) }
        .modifier(StudioPrimaryAction()).disabled(!ready || (mode == "skip" && conflicts.count == rows.count))
    } else if phase == "undone" { Text(l("已撤销上次导入。","Import undone.")) }
    else if phase == "exported" { Text(l("已导出 \(count) 个预设。","Exported \(count) presets.")) }
    else if phase == "finished" {
      Text(l("已导入 \(count) 个预设。","Imported \(count) presets."))
      if model.canUndoImport { Button(l("撤销导入","Undo import")) { model.undoTransfer() }.buttonStyle(.glass).disabled(!ready) }
    }
  }
}
