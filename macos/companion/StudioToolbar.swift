import AppKit
import SwiftUI

/// Both items live in the window's title bar, so AppKit reserves the window controls and drag region.
@MainActor
final class StudioToolbar: NSObject, NSToolbarDelegate {
  private let brand = NSToolbarItem.Identifier("LiquidSlide.brand")
  private let actions = NSToolbarItem.Identifier("LiquidSlide.actions")
  private let model: StudioModel
  private let redock: () -> Void

  init(window: NSWindow, model: StudioModel, redock: @escaping () -> Void) {
    self.model = model
    self.redock = redock
    super.init()
    let toolbar = NSToolbar(identifier: "LiquidSlide.studio")
    toolbar.delegate = self
    toolbar.displayMode = .iconOnly
    window.titleVisibility = .hidden
    window.toolbarStyle = .unifiedCompact
    window.titlebarSeparatorStyle = .none
    window.titlebarAppearsTransparent = true
    window.toolbar = toolbar
  }

  func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
    [brand, .flexibleSpace, actions]
  }
  func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
    toolbarDefaultItemIdentifiers(toolbar)
  }
  func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier identifier: NSToolbarItem.Identifier,
               willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
    let item = NSToolbarItem(itemIdentifier: identifier)
    if identifier == brand {
      item.label = "LiquidSlide"
      item.view = NSHostingView(rootView: BrandMenu(model: model).environment(\.appearsActive, true))
    } else if identifier == actions {
      item.label = "LiquidSlide"
      item.view = NSHostingView(rootView: WindowActions(model: model, redock: redock).environment(\.appearsActive, true))
    } else { return nil }
    item.autovalidates = false
    item.isBordered = false
    return item
  }
}

private struct BrandMenu: View {
  @ObservedObject var model: StudioModel
  var body: some View {
    HStack(spacing: 2) {
      ZStack {
        if model.showTitlePreview {
          Button {
            model.returnToPreview += 1
          } label: {
            if let image = model.preview {
              Image(nsImage: image).resizable().scaledToFill().frame(width: 26, height: 26)
                .clipShape(Circle())
            } else { StudioGlyph("scan").frame(width: 26, height: 26) }
          }
          .buttonStyle(.plain).contentShape(Circle()).frame(width: 29, height: 29)
          .accessibilityLabel(model.english ? "Return to material preview" : "返回材质预览")
          .help(model.english ? "Return to material preview" : "返回材质预览")
        } else {
          Image(nsImage: NSApp.applicationIconImage).resizable().scaledToFit()
            .frame(width: 29, height: 29).accessibilityHidden(true)
        }
      }
      .frame(width: 29, height: 29)
      .studioMotion(on: model.showTitlePreview)
      Menu {
        Group {
          Button(model.english ? "Refresh glass…" : "批量刷新玻璃…") { model.present?(.batch) }
          Divider()
          Button(model.english ? "Import presets…" : "导入预设…") { model.choosePresets() }
          Button(model.english ? "Export presets…" : "导出预设…") { model.exportPresets() }
            .disabled((model.state["presets"] as? [[String:Any]] ?? []).isEmpty)
          if model.canUndoImport {
            Button(model.english ? "Undo import" : "撤销上次导入") { model.undoTransfer() }
          }
        }.disabled(model.connectionNotice != nil || model.state["busy"] as? Bool != false || model.batchRunning)
        Divider()
        Button(model.english ? "Performance & Diagnostics…" : "性能与诊断…") { model.tool = .diagnostics }
      } label: {
        Text("LiquidSlide").font(.system(size: 15, weight: .semibold)).tracking(-0.4)

      }
      .menuIndicator(.visible).menuStyle(.borderlessButton).fixedSize()
      .disabled(model.present == nil)
      .help(model.english ? "LiquidSlide tools" : "LiquidSlide 工具")
    }.fixedSize()
  }
}

private struct WindowActions: View {
  @ObservedObject var model: StudioModel
  let redock: () -> Void
  var body: some View {
    HStack(spacing: 4) {
      Button(action: redock) {
        ZStack {
          StudioGlyph("panel-right-open").opacity(model.docking ? 0 : 1)
          if model.docking { ProgressView().controlSize(.mini) }
        }.frame(width: 16, height: 16).studioMotion(on: model.docking)
      }
      .accessibilityLabel(model.english ? "Dock beside PowerPoint" : "与 PowerPoint 并排")
      .help(model.english ? "Dock beside PowerPoint" : model.dockHelp)
      .disabled(!model.canDock || model.docking || model.switchingTo != nil || model.offline)
      Button { model.present?(.preferences) } label: { StudioGlyph("settings-2") }
        .accessibilityLabel(model.english ? "Settings" : "设置")
        .help(model.english ? "Settings · General, Preview and About" : "设置 · 通用、预览与关于")
        .disabled(model.present == nil)
    }.buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.regular).fixedSize().padding(.trailing, 4)
  }
}
