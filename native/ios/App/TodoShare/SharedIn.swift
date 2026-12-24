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
        // 1.9 (23 Dec 2026): synchronize() can answer false in a share card
        // even when the task was kept, and the card then said "It could not
        // be kept" about a task that was in the list. What counts is whether
        // it reads back.
        defaults.synchronize()
        return defaults.string(forKey: key) == text
    }

    /// Answers whether it was really kept, so the card never says "Added"
    /// about a task that went nowhere.
    static func add(_ item: [String: Any]) -> Bool { addAll([item]) }

    /// Several at once (1.9: each line of a shared list its own task or
    /// note), so either all of them are kept or none.
    static func addAll(_ items: [[String: Any]]) -> Bool {
        guard !items.isEmpty,
              FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil,
              write(all() + items) else { return false }
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName(notice as CFString), nil, nil, true)
        return true
    }

    static func remove(_ ids: Set<String>) {
        guard !ids.isEmpty else { return }
        let (gone, kept) = all().reduce(into: ([[String: Any]](), [[String: Any]]())) { r, item in
            if ids.contains(item["id"] as? String ?? "") { r.0.append(item) } else { r.1.append(item) }
        }
        write(kept)
        // a picture that is safely on its note is not kept twice
        for item in gone { for name in item["pics"] as? [String] ?? [] { forget(name) } }
    }

    // MARK: Pictures shared into Notes (1.8)
    //
    // Too big for the queue itself: each one is a small JPEG in the App
    // Group's own folder, named in its queue item, until the page has it.

    private static var pictures: URL? {
        guard let box = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return nil }
        let dir = box.appendingPathComponent("SharedPictures", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    /// Only a plain name the card made: never a path out of the folder.
    private static func file(_ name: String) -> URL? {
        guard !name.isEmpty, !name.contains("/"), !name.hasPrefix(".") else { return nil }
        return pictures?.appendingPathComponent(name)
    }

    static func keep(_ jpeg: Data, as name: String) -> Bool {
        guard let url = file(name) else { return false }
        return (try? jpeg.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    }

    static func picture(_ name: String) -> Data? {
        guard let url = file(name) else { return nil }
        return try? Data(contentsOf: url)
    }

    static func forget(_ name: String) {
        if let url = file(name) { try? FileManager.default.removeItem(at: url) }
    }
}
