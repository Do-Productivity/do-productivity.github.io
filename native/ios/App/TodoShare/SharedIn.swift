import Foundation

/// Tasks on their way from another app into Do. (1.7).
///
/// The share card cannot write to a list: the lists live inside the app's own
/// page. So it leaves the finished task here, in the App Group, and the page
/// puts it in its list when Do. is next on screen, then takes it away from
/// here. In both targets, so there is one place that knows the shape.
enum SharedIn {
    static let group = "group.io.github.do-productivity.do.shared"
    static let key = "sharedIn"
    static let notice = "io.github.do-productivity.do.sharedIn"

    private static var defaults: UserDefaults? { UserDefaults(suiteName: group) }

    static func text() -> String { defaults?.string(forKey: key) ?? "[]" }

    private static func all() -> [[String: Any]] {
        (try? JSONSerialization.jsonObject(with: Data(text().utf8))) as? [[String: Any]] ?? []
    }

    @discardableResult
    private static func write(_ items: [[String: Any]]) -> Bool {
        guard let defaults = defaults,
              let data = try? JSONSerialization.data(withJSONObject: items),
              let text = String(data: data, encoding: .utf8) else { return false }
        defaults.set(text, forKey: key)
        return defaults.synchronize()
    }

    /// Answers whether it was really kept, so the card never says "Added"
    /// about a task that went nowhere.
    static func add(_ item: [String: Any]) -> Bool {
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil,
              write(all() + [item]) else { return false }
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName(notice as CFString), nil, nil, true)
        return true
    }

    static func remove(_ ids: Set<String>) {
        guard !ids.isEmpty else { return }
        write(all().filter { !ids.contains($0["id"] as? String ?? "") })
    }
}
