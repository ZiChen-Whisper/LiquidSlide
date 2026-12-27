import Foundation

struct PanelSession: Equatable {
  static let origin = "https://localhost:39831"
  let client: String
  let destination: String?
  static func == (lhs: Self, rhs: Self) -> Bool { lhs.client == rhs.client }

  init?(_ url: URL) {
    guard let c = URLComponents(url: url, resolvingAgainstBaseURL: false),
      c.scheme == "liquidslide", c.host == "panel",
      c.user == nil, c.password == nil, c.port == nil,
      c.fragment == nil,
      c.percentEncodedPath.hasPrefix("/")
    else { return nil }
    let identifier = String(c.percentEncodedPath.dropFirst())
    let query = c.percentEncodedQuery
    if let query {
      guard ["view=about", "view=library", "view=preferences"].contains(query) else { return nil }
      destination = String(query.dropFirst(5))
    } else { destination = nil }
    guard url.absoluteString == "liquidslide://panel/" + identifier + (query.map { "?" + $0 } ?? ""),
      let uuid = UUID(uuidString: identifier),
      uuid.uuidString.lowercased() == identifier.lowercased(),
      uuid.uuid.6 >> 4 == 4, uuid.uuid.8 >> 6 == 2
    else { return nil }
    client = identifier
  }

  var page: URL { URL(string: Self.origin + "/companion.html#" + client)! }

  func allows(_ url: URL?, response: Bool = false) -> Bool {
    guard let url, let c = URLComponents(url: url, resolvingAgainstBaseURL: false),
      c.scheme == "https", c.host == "localhost", c.port == 39831,
      c.user == nil, c.password == nil, c.query == nil,
      c.percentEncodedPath == "/companion.html"
    else { return false }
    return c.percentEncodedFragment == client || (response && c.fragment == nil)
  }
}

final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

struct PanelStatus: Decodable {
  let active: Bool
  let windowKey: String?
  let bounds: [Int]?
  var ribbonWindow: CGRect? {
    guard let b = bounds, b.count == 4, b[2] > b[0], b[3] > b[1] else { return nil }
    return CGRect(x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1])
  }
}

func panelStatus(_ session: PanelSession, ribbonWindow: Bool) async throws -> PanelStatus {
  let data = try await panelRequest("status", ["client":session.client, "ribbonWindow":ribbonWindow])
  return try JSONDecoder().decode(PanelStatus.self, from: data)
}

struct PanelRejection: Error, Decodable {
  let error: String
}

func panelRequest(_ operation: String, _ parameters: [String: Any]) async throws -> Data {
  let url = URL(string: PanelSession.origin + "/api/panel/" + operation)!
  var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
  request.httpMethod = "POST"
  request.setValue(PanelSession.origin, forHTTPHeaderField: "Origin")
  request.setValue("1", forHTTPHeaderField: "X-LiquidSlide")
  request.setValue("application/json", forHTTPHeaderField: "Content-Type")
  request.httpBody = try JSONSerialization.data(withJSONObject: parameters)
  let connection = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
  defer { connection.finishTasksAndInvalidate() }
  let (data, response) = try await connection.data(for: request)
  guard (response as? HTTPURLResponse)?.statusCode == 200 else {
    if let rejection = try? JSONDecoder().decode(PanelRejection.self, from: data) { throw rejection }
    throw URLError(.badServerResponse)
  }
  return data
}
