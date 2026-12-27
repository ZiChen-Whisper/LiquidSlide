import SwiftUI

// PowerPoint ribbon text limits count UTF-16 units. Trim at a visible
// character boundary so a pasted name cannot end in half an emoji.
func limitedPresetText(_ text: String, to limit: Int) -> String {
  guard text.utf16.count > limit else { return text }
  var count = 0
  return String(text.prefix { character in
    count += String(character).utf16.count
    return count <= limit
  })
}

struct StudioSavePresetView: View {
  @ObservedObject var model: StudioModel
  let close: () -> Void

  @StudioState private var settings: [String: Any] = [:]
  @StudioState private var name = ""
  @StudioState private var notes = ""
  @StudioState private var error = ""
  private enum Field { case name, notes }
  @FocusState private var field: Field?
  private var saving: Bool { model.saveWritePending }
  private func l(_ zh: String, _ en: String) -> String { model.english ? en : zh }
  private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
  private var unavailable: Bool {
    trimmed.isEmpty || settings.isEmpty || saving || model.offline || model.state["busy"] as? Bool != false
  }
  private var receipt: [String: Any] { model.state["lastMutation"] as? [String: Any] ?? [:] }

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Text(l("预设名称", "Preset name")).font(.headline)
      TextField(l("输入预设名称", "Preset name"), text: $name)
        .focused($field, equals: .name).studioInput(focused: field == .name)
        .accessibilityLabel(l("预设名称", "Preset name"))
        .disabled(saving)
        .onChange(of: name) { _, next in
          name = limitedPresetText(next, to: 40)
          error = ""
        }
        .onSubmit { submit() }
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Text(l("描述", "Description")).font(.headline)
        Text(l("选填", "Optional")).foregroundStyle(.secondary).font(.caption)
      }
      TextField(l("添加描述", "Add a description"), text: $notes, axis: .vertical)
        .accessibilityLabel(l("描述", "Description"))
        .lineLimit(2...4).focused($field, equals: .notes).studioInput(focused: field == .notes)
        .disabled(saving)
        .onChange(of: notes) { _, value in notes = limitedPresetText(value, to: 240) }
      if !error.isEmpty {
        Label(error, glyph: "circle-alert").font(.caption).foregroundStyle(.red)
          .fixedSize(horizontal: false, vertical: true)
      }
      HStack {
        if saving { ProgressView().controlSize(.small) }
        else if field == .name && name.utf16.count >= 32 {
          Text("\(name.utf16.count)/40").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
        } else if field == .notes && notes.utf16.count >= 220 {
          Text("\(notes.utf16.count)/240").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
        }
        Spacer()
        Button(l("取消", "Cancel"), action: close)
          .buttonStyle(.glass).buttonBorderShape(.capsule).keyboardShortcut(.cancelAction).disabled(saving)
        Button(l("保存", "Save"), action: submit)
          .buttonStyle(StudioPrimaryButtonStyle()).keyboardShortcut(.defaultAction).disabled(unavailable)
      }
    }
    .padding(14).frame(width: 264).fixedSize(horizontal: false, vertical: true)
    .studioMotion(on: saving)
    .studioMotion(on: error)
    .modifier(StudioPopoverSurface())
    .onAppear {
      settings = model.state["settings"] as? [String: Any] ?? [:]
      field = .name
    }
    .onDisappear { model.saveWritePending = false }
    .onChange(of: receipt["seq"] as? Int ?? 0) { _, _ in
      guard saving, receipt["command"] as? String == "savePreset" else { return }
      model.saveWritePending = false
      if receipt["ok"] as? Bool == true { close() }
      else {
        error = receipt["message"] as? String ?? l("保存失败，请重试。", "Couldn’t save. Try again.")
        field = .name
      }
    }
  }

  private func submit() {
    guard !unavailable else { return }
    model.saveWritePending = true
    error = ""
    model.send("savePreset", ["name": trimmed, "description": notes, "settings": settings])
  }
}
