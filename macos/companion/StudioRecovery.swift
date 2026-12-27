import SwiftUI

/// In memory only. A new Office runtime, a changed material or a new shape must
/// never inherit another target's draft.
@MainActor final class StudioDrafts {
  struct Target: Hashable { let deck, slide, shape: String }
  struct Draft {
    let settings: [String: Any]
    let baseline: NSDictionary
    let preset: String?
  }
  private var current: Target?
  private var client = ""
  private var records: [Target: Draft] = [:]

  func observe(_ model: StudioModel) {
    let state = model.state
    guard !model.batchRunning, let shape = state["selectedShape"] as? [String: Any],
          let deck = shape["presentationId"] as? String,
          let slide = shape["slideId"] as? String, let id = shape["id"] as? String,
          let settings = state["settings"] as? [String: Any] else {
      current = nil
      return
    }
    let target = Target(deck: deck, slide: slide, shape: id)
    let baseline = state["baseline"] as? NSDictionary ?? [:]
    let changed = current != target || model.sessionClient != client
    if changed, state["busy"] as? Bool == true { return }
    current = target
    client = model.sessionClient
    if changed, let saved = records[target], saved.baseline == baseline {
      var args: [String: Any] = ["settings":saved.settings, "pending":true, "target":shape]
      args["activePresetId"] = saved.preset
      model.send("restoreDraft", args)
      return
    }
    if state["pending"] as? Bool == true {
      if records.count >= 120, records[target] == nil, let first = records.keys.first { records[first] = nil }
      records[target] = Draft(settings:settings, baseline:baseline, preset:state["activePresetId"] as? String)
    } else { records[target] = nil }
  }
}

extension StudioModel {
  func tryRecovery() {
    guard !recovering, let key = documentKey, key.hasPrefix("/"), switchingTo == nil,
          !showDocuments, !batchRunning, !preventLibraryClose, !libraryWritePending,
          state["busy"] as? Bool == false, Date().timeIntervalSince(lastRecovery) > 5 else { return }
    recovering = true
    lastRecovery = Date()
    Task { [weak self] in
      guard let self else { return }
      defer { self.recovering = false }
      _ = try? await panelRequest("recover", ["client":self.sessionClient, "windowKey":key])
    }
  }
}
