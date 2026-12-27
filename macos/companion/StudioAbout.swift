import AppKit
import SwiftUI

private let projectPage = URL(string: "https://github.com/ZiChen-Whisper/LiquidSlide")!

private struct AboutResource: Identifiable {
  let title: String
  let caption: String
  let icon: String
  let url: URL
  var id: URL { url }
}

private struct ReleaseEntry: Identifiable {
  let version: String?
  let title: String
  let changes: [String]
  var id: String { version ?? "earlier" }

  init?(_ record: [String: Any]) {
    guard let title = record["title"] as? String, let changes = record["changes"] as? [String],
          !changes.isEmpty else { return nil }
    self.version = record["version"] as? String
    self.title = title
    self.changes = changes
  }
}

private enum UpdateState: Equatable {
  case idle, checking, current, unpublished, found(String), failed
}

struct StudioAboutView: View {
  @ObservedObject var model: StudioModel
  let close: () -> Void
  @StudioState private var updateState = UpdateState.idle
  @StudioState private var checkTask: Task<Void, Never>?
  private var version: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
  }
  private var architecture: String {
    #if arch(arm64)
    return "Apple silicon"
    #else
    return "Intel"
    #endif
  }
  private var english: Bool { (model.state["preferences"] as? [String: Any])?["language"] as? String == "en" }
  private func l(_ zh: String, _ en: String) -> String { english ? en : zh }
  private var resources: [AboutResource] {
    [
      AboutResource(title: l("官方网站", "Website"), caption: l("官方网站", "Website"), icon: "globe",
                    url: URL(string: "https://liquidslide.zichenzou.chatgpt.site/")!),
      AboutResource(title: l("官方文档", "Documentation"), caption: l("官方文档", "Docs"), icon: "book-open",
                    url: URL(string: "https://my.feishu.cn/wiki/TcfsweHDViQZCIkNJ9qcKEtWnpf?from=from_copylink")!),
      AboutResource(title: l("GitHub 项目仓库", "GitHub repository"), caption: l("GitHub", "GitHub"), icon: "code-xml",
                    url: projectPage),
      AboutResource(title: l("作者主页", "Author"), caption: l("作者主页", "Author"), icon: "circle-user-round",
                    url: URL(string: "https://github.com/ZiChen-Whisper")!),
      AboutResource(title: l("问题反馈与联系", "Feedback and contact"), caption: l("问题反馈", "Feedback"), icon: "message-circle",
                    url: projectPage.appendingPathComponent("issues"))
    ]
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        VStack(alignment: .leading, spacing: 6) {
          HStack(spacing: 8) {
            Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 44, height: 44).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
              Text("LiquidSlide").font(.headline)
              Text(l("版本 ", "Version ") + version).font(.caption).foregroundStyle(.secondary)
            }.fixedSize(horizontal: true, vertical: false)
            Spacer(minLength: 2)
            ViewThatFits(in: .horizontal) {
              updateButton(iconOnly: false).fixedSize()
              updateButton(iconOnly: true)
            }
          }
          switch updateState {
          case .unpublished:
            Text(l("暂无公开发布的 Mac 版本。", "No public Mac release is available yet.")).font(.caption).foregroundStyle(.secondary)
          case .current:
            Text(l("当前已是最新版本。", "You have the latest version.")).font(.caption).foregroundStyle(.secondary)
          case .found(let latest):
            Link(l("下载新版本 ", "Download version ") + latest, destination: projectPage.appendingPathComponent("releases/tag/v" + latest))
          case .failed:
            Link(l("检查失败，前往 GitHub 查看发行版", "Couldn’t check. View GitHub Releases"), destination: projectPage.appendingPathComponent("releases"))
          default: EmptyView()
          }
        }
        Text(l("为 PowerPoint 图形生成液态玻璃材质。", "Liquid glass materials for PowerPoint shapes."))
        section(l("资源与支持", "Resources and support")) {
          resourceGrid
        }
        let notes = (model.state["releaseNotes"] as? [[String: Any]] ?? []).compactMap(ReleaseEntry.init)
        if !notes.isEmpty {
          section(l("版本更新内容", "Release notes")) {
            VStack(alignment: .leading, spacing: 10) {
              ForEach(notes) { note in
                if note.id != notes.first?.id { Divider() }
                releaseEntry(note)
              }
            }.padding(.top, 3)
          }
        }
        Divider()
        section(l("运行环境与开源致谢", "Runtime and credits")) {
          Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 7) {
            credit(l("运行环境", "Runtime"), "Microsoft PowerPoint · macOS · " + architecture)
            credit(l("作者与许可", "Author & license"), "ZiChen-Whisper · MIT")
            credit(l("组件", "Components"), "SwiftUI · WebKit · React · React DOM · Office.js")
            credit(l("玻璃渲染", "Rendering"), "Liquid DOM · Andrew Prifer · MIT")
            credit(l("辅助开发", "Assistance"), "GPT-6 Astra")
          }.padding(.vertical, 4)
          Text(l("完整许可证随安装包分发。", "Full licenses are included with the installer."))
            .font(.caption).foregroundStyle(.secondary)
        }
      }.frame(maxWidth: .infinity, alignment: .leading).padding(18)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .studioMotion(on: updateState)
    .onExitCommand { close() }
    .onDisappear { checkTask?.cancel() }
  }

  private func releaseEntry(_ note: ReleaseEntry) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        if let number = note.version {
          Text(number).font(.callout.monospacedDigit().weight(.semibold))
            .foregroundStyle(number == version ? Color.accentColor : .secondary).fixedSize()
        }
        Text(note.title).font(.callout.weight(.semibold))
      }
      .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
      ForEach(note.changes, id: \.self) { change in
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Text("•").foregroundStyle(.secondary).accessibilityHidden(true)
          Text(change).fixedSize(horizontal: false, vertical: true)
        }.font(.callout)
      }
    }
  }

  private func credit(_ label: String, _ value: String) -> some View {
    GridRow {
      Text(label).foregroundStyle(.secondary)
      Text(value).fixedSize(horizontal: false, vertical: true)
    }.font(.callout).accessibilityElement(children: .combine)
  }

  private var resourceGrid: some View {
    let links = resources
    let gap: CGFloat = 8
    let height: CGFloat = 32
    return GeometryReader { geometry in
      let width = min(108, max(0, (geometry.size.width - gap * 2) / 3))
      VStack(spacing: gap) {
        HStack(spacing: gap) {
          ForEach(links.prefix(3)) { resource in resourceLink(resource, width: width, height: height) }
        }
        HStack(spacing: gap) {
          ForEach(links.dropFirst(3)) { resource in resourceLink(resource, width: width, height: height) }
        }
      }.frame(maxWidth: .infinity)
    }
    .frame(height: height * 2 + gap)
  }

  private func resourceLink(_ resource: AboutResource, width: CGFloat, height: CGFloat) -> some View {
    Link(destination: resource.url) {
      HStack(spacing: 4) {
        StudioGlyph(resource.icon, size: 13)
          .frame(width: 14).foregroundStyle(Color.accentColor).accessibilityHidden(true)
        Text(resource.caption).font(.system(size: 12, weight: .medium)).foregroundStyle(.primary)
          .lineLimit(1).minimumScaleFactor(0.9)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .buttonStyle(.glass).buttonBorderShape(.capsule).controlSize(.small)
    .buttonSizing(.flexible).frame(width: width, height: height)
    .accessibilityLabel(resource.title).help(resource.title)
  }

  private func updateButton(iconOnly: Bool) -> some View {
    let checking = updateState == .checking
    let title = checking ? l("正在检查", "Checking…") : l("检查更新", "Check for updates")
    return Button {
      guard updateState != .checking else { return }
      updateState = .checking
      checkTask = Task { await check() }
    } label: {
      HStack(spacing: 4) {
        if checking { ProgressView().controlSize(.mini) }
        else { StudioGlyph("rotate-cw") }
        if !iconOnly { Text(title) }
      }
    }
    .buttonStyle(.glass).buttonBorderShape(iconOnly ? .circle : .capsule).controlSize(.small)
    .disabled(checking).accessibilityLabel(title).help(title)
  }

  private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(title).font(.headline).accessibilityAddTraits(.isHeader)
      content()
    }
  }

  @MainActor private func check() async {
    struct Latest: Decodable { let version: String? }
    var request = URLRequest(url: URL(string: PanelSession.origin + "/api/update")!,
                             cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 14)
    request.httpMethod = "POST"
    request.setValue(PanelSession.origin, forHTTPHeaderField: "Origin")
    request.setValue("1", forHTTPHeaderField: "X-LiquidSlide")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = Data("{}".utf8)
    let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
    defer { session.finishTasksAndInvalidate() }
    do {
      let (data, response) = try await session.data(for: request)
      guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
      guard let latest = try JSONDecoder().decode(Latest.self, from: data).version else {
        if !Task.isCancelled { updateState = .unpublished }
        return
      }
      let remote = latest.split(separator: ".").compactMap { Int($0) }
      let installed = version.split(separator: ".").compactMap { Int($0) }
      let length = max(remote.count, installed.count)
      let isNewer = (0..<length).compactMap { i -> Int? in
        let difference = (i < remote.count ? remote[i] : 0) - (i < installed.count ? installed[i] : 0)
        return difference == 0 ? nil : difference
      }.first ?? 0
      if !Task.isCancelled { updateState = isNewer > 0 ? .found(latest) : .current }
    } catch {
      if !Task.isCancelled { updateState = .failed }
    }
  }
}
