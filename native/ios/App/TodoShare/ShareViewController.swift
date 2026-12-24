import UIKit
import SwiftUI
import JavaScriptCore
import UserNotifications
import UniformTypeIdentifiers
import ImageIO

/// "Share, Do.": a task from words highlighted in another app (1.7).
///
/// The card opens over the app the person is in, shows what Do. understood
/// (the task, the day and time, the list), and nothing is kept until Add is
/// tapped. It uses no network. See SharedIn.swift for where the task goes.
@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private let model = ShareModel()

    override func viewDidLoad() {
        super.viewDidLoad()
        switch UserDefaults(suiteName: SharedIn.group)?.string(forKey: "do.appearance") {
        case "dark": overrideUserInterfaceStyle = .dark
        case "light": overrideUserInterfaceStyle = .light
        default: break
        }
        let finish: (Bool) -> Void = { [weak self] added in
            guard let context = self?.extensionContext else { return }
            if added { context.completeRequest(returningItems: nil) }
            else { context.cancelRequest(withError: CocoaError(.userCancelled)) }
        }
        // Only as tall as the card, so the chat stays in sight above it. Where
        // iOS keeps the sheet full, the paper fills it.
        let tall: (CGFloat) -> Void = { [weak self] height in
            guard let self = self else { return }
            self.preferredContentSize = CGSize(width: 0, height: height)
            guard let sheet = self.sheetPresentationController else { return }
            sheet.animateChanges {
                sheet.detents = [.custom { min(height, $0.maximumDetentValue) }, .large()]
                sheet.prefersGrabberVisible = true
            }
        }
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        let host: UIViewController
        if SharedPictures.has(items) {
            // a photo or a screenshot: a note with its pictures (1.8)
            let pictures = PictureModel()
            pictures.finish = finish
            pictures.tall = tall
            host = UIHostingController(rootView: PictureCard(model: pictures))
            Task { @MainActor in
                pictures.text = SharedWords.line(await SharedWords.read(items))
                pictures.take(await SharedPictures.read(items))
            }
        } else {
            model.finish = finish
            model.tall = tall
            host = UIHostingController(rootView: ShareCard(model: model))
            Task { @MainActor in model.take(await SharedWords.read(items)) }
        }
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
    }
}

/// The words out of whatever the other app handed over.
enum SharedWords {
    static func read(_ items: [NSExtensionItem]) async -> String {
        var words: [String] = [], links: [String] = [], captions: [String] = []
        for item in items {
            if let t = item.attributedContentText?.string { captions.append(t) }
            for p in item.attachments ?? [] {
                if p.hasItemConformingToTypeIdentifier(UTType.url.identifier),
                   !p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier),
                   let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !u.isFileURL {
                    links.append(u.absoluteString)
                } else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                          let got = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) {
                    if let s = got as? String { words.append(s) }
                    else if let s = got as? NSAttributedString { words.append(s.string) }
                    else if let d = got as? Data, let s = String(data: d, encoding: .utf8) { words.append(s) }
                    else if let u = got as? URL, u.isFileURL,
                            let size = try? u.resourceValues(forKeys: [.fileSizeKey]).fileSize, size < 100_000,
                            let s = try? String(contentsOf: u, encoding: .utf8) { words.append(s) }
                }
            }
        }
        // A page shared from a browser: its title, then its address.
        var parts = words.isEmpty ? captions : words
        for l in links where !parts.contains(where: { $0.contains(l) }) { parts.append(l) }
        // 1.9: the lines are kept, so a list from Notes can become one task
        // (or note) for each line; line() makes it one line again
        let all = parts.joined(separator: "\n").replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        return String(all.prefix(6000))
    }

    static func line(_ s: String) -> String {
        String(s.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ").prefix(2000))
    }
}

/// The lines of something shared that is a list (1.9), as Apple Notes hands
/// over a checklist: "◦ open", "✓ ticked". A first line with no mark over
/// lines that have one is the list's heading, and is left out.
enum SharedLines {
    struct Row: Identifiable { let id: Int; let text: String; let done: Bool }

    private static let ticked = ["- [x]", "- [X]", "[x]", "[X]", "✅", "☑️", "☑", "✔️", "✔", "✓"]
    private static let open = ["- [ ]", "[ ]", "◦", "•", "●", "▪", "▫", "‣", "∙", "·", "○", "□", "☐", "–", "—", "-", "*", "+"]

    private static func mark(_ line: String) -> (text: String, marked: Bool, done: Bool) {
        for (marks, done) in [(ticked, true), (open, false)] {
            for m in marks where line.hasPrefix(m) {
                let rest = line.dropFirst(m.count)
                // "-5 degrees" is not a list: a plain mark needs a space after it
                if m.allSatisfy({ $0.isASCII }) && !(rest.first?.isWhitespace ?? true) { continue }
                return (rest.trimmingCharacters(in: .whitespaces), true, done)
            }
        }
        if let r = line.range(of: #"^\d{1,3}[.)]\s+"#, options: .regularExpression) {
            return (String(line[r.upperBound...]).trimmingCharacters(in: .whitespaces), true, false)
        }
        return (line, false, false)
    }

    /// The rows, and the heading that was left out; no rows for fewer than two lines.
    static func read(_ raw: String) -> (rows: [Row], heading: String?) {
        let lines = raw.components(separatedBy: .newlines)
            .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        guard lines.count >= 2 else { return ([], nil) }
        var parsed = lines.map(mark)
        var heading: String?
        if !parsed[0].marked && parsed.dropFirst().contains(where: { $0.marked }) {
            heading = parsed[0].text
            parsed.removeFirst()
        }
        let rows = parsed.filter { !$0.text.isEmpty }.prefix(60).enumerated().map {
            Row(id: $0.offset, text: String(line($0.element.text).prefix(500)), done: $0.element.done)
        }
        return rows.count >= 2 ? (Array(rows), heading) : ([], nil)
    }

    private static func line(_ s: String) -> String { SharedWords.line(s) }
}

/// Pictures shared into Notes (1.8). Each is made small here, a JPEG no
/// longer than 2000 pixels with nothing the camera wrote into it (where,
/// when), and only that small copy is kept, so six photos stay well inside
/// what a share card may use.
enum SharedPictures {
    static let most = 6

    struct Pic {
        let jpeg: Data
        let thumb: UIImage
    }

    static func has(_ items: [NSExtensionItem]) -> Bool {
        items.contains { ($0.attachments ?? []).contains { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) } }
    }

    static func read(_ items: [NSExtensionItem]) async -> [Pic] {
        var out: [Pic] = []
        for item in items {
            for p in item.attachments ?? [] where p.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                if out.count >= most { return out }
                if let pic = await small(p) { out.append(pic) }
            }
        }
        return out
    }

    private static func small(_ p: NSItemProvider) async -> Pic? {
        guard let got = try? await p.loadItem(forTypeIdentifier: UTType.image.identifier) else { return nil }
        var source: CGImageSource?
        if let u = got as? URL { source = CGImageSourceCreateWithURL(u as CFURL, nil) }
        else if let d = got as? Data { source = CGImageSourceCreateWithData(d as CFData, nil) }
        else if let im = got as? UIImage, let d = im.jpegData(compressionQuality: 0.95) {
            source = CGImageSourceCreateWithData(d as CFData, nil)
        }
        guard let s = source, let big = shrink(s, 2000),
              let jpeg = UIImage(cgImage: big).jpegData(compressionQuality: 0.88),
              let thumb = shrink(s, 300) else { return nil }
        return Pic(jpeg: jpeg, thumb: UIImage(cgImage: thumb))
    }

    private static func shrink(_ s: CGImageSource, _ long: Int) -> CGImage? {
        let how: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                    kCGImageSourceCreateThumbnailWithTransform: true,
                                    kCGImageSourceThumbnailMaxPixelSize: long,
                                    kCGImageSourceShouldCacheImmediately: true]
        return CGImageSourceCreateThumbnailAtIndex(s, 0, how as CFDictionary)
    }
}

@MainActor
final class PictureModel: ObservableObject {
    @Published var pics: [SharedPictures.Pic] = []
    @Published var text = ""
    @Published var ready = false
    @Published var added = false
    @Published var problem = ""
    /// Pictures in notes come with a plan. The app leaves whether they do for
    /// this person; before it has said, it decides when it takes them.
    let allowed: Bool
    var finish: (Bool) -> Void = { _ in }
    var tall: (CGFloat) -> Void = { _ in }

    init() {
        let raw = UserDefaults(suiteName: SharedIn.group)?.string(forKey: "widgetData") ?? "{}"
        let data = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: Any] ?? [:]
        allowed = data["pics"] as? Bool ?? true
    }

    func take(_ got: [SharedPictures.Pic]) {
        pics = got
        ready = true
        if got.isEmpty { problem = WL.t("That picture could not be read.") }
    }

    var canAdd: Bool { ready && allowed && !added && !pics.isEmpty }

    func add() {
        guard canAdd else { return }
        let now = (Date().timeIntervalSince1970 * 1000).rounded(.down)
        let tail = String((0..<4).map { _ in "0123456789abcdefghijklmnopqrstuvwxyz".randomElement()! })
        let id = "n" + String(Int64(now), radix: 36) + tail
        var names: [String] = []
        for (i, p) in pics.enumerated() {
            let name = id + "-" + String(i) + ".jpg"
            guard SharedIn.keep(p.jpeg, as: name) else {
                names.forEach(SharedIn.forget)
                problem = WL.t("It could not be kept. Open Do. once, then try again.")
                return
            }
            names.append(name)
        }
        let words = text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        let item: [String: Any] = ["id": id, "kind": "pic", "text": String(words.prefix(2000)), "pics": names, "at": now]
        guard SharedIn.add(item) else {
            names.forEach(SharedIn.forget)
            problem = WL.t("It could not be kept. Open Do. once, then try again.")
            return
        }
        added = true
        UIAccessibility.post(notification: .announcement, argument: WL.t("Added to Notes"))
        Task {
            try? await Task.sleep(nanoseconds: 800_000_000)
            finish(true)
        }
    }
}

/// Do.'s own reader of days and times, the same code as the app's add box
/// (reading.js is made from src/ by build-native.py), run on the phone.
final class DoReader {
    struct Reading {
        var text: String
        var due: Date
        var extra: [String: Any]      // tz, mins, allDay, rep, as the app keeps them
    }
    private let js: JSContext? = {
        guard let url = Bundle.main.url(forResource: "reading", withExtension: "js"),
              let code = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        let c = JSContext()
        c?.evaluateScript(code)
        return c
    }()

    func read(_ text: String) -> Reading? {
        guard let out = js?.objectForKeyedSubscript("doRead")?.call(withArguments: [text])?.toString(),
              let o = (try? JSONSerialization.jsonObject(with: Data(out.utf8))) as? [String: Any],
              let due = o["due"] as? Double, let words = o["text"] as? String else { return nil }
        return Reading(text: words, due: Date(timeIntervalSince1970: due / 1000),
                       extra: o.filter { ["tz", "mins", "allDay", "rep"].contains($0.key) })
    }

    /// The number the app gives this task's reminder, so the app takes this
    /// one over when it plans its own, instead of ringing a second time.
    func reminderId(_ taskId: String) -> String? {
        guard let n = js?.objectForKeyedSubscript("doReminderId")?.call(withArguments: ["t:" + taskId]),
              n.isNumber else { return nil }
        return n.toNumber().stringValue
    }
}

@MainActor
final class ShareModel: ObservableObject {
    struct List: Identifiable, Equatable { let id: String, title: String, locked: Bool }

    @Published var text = "" { didSet { if text != oldValue && ready { reread() } } }
    @Published var due: Date?
    @Published var lists: [List] = []
    @Published var picked = "personal"
    /// 1.9: a list shared from Notes, line by line, and whether each line
    /// is its own task (or note), or all of it one
    @Published var rows: [SharedLines.Row] = []
    @Published var each = true
    var heading: String?
    private var raw = ""
    static let notesId = "@notes"
    @Published var ready = false
    @Published var added = false
    @Published var problem = ""
    var finish: (Bool) -> Void = { _ in }
    /// How tall the card wants to be, for the sheet iOS puts it in.
    var tall: (CGFloat) -> Void = { _ in }

    private let reader = DoReader()
    private let defaults = UserDefaults(suiteName: SharedIn.group)
    private var extra: [String: Any] = [:]
    private var remind = true
    /// The text when it was read last still has its date words in it: they
    /// are taken out on Add, as the app's add box does.
    private var stripped: String?
    /// A day picked, or waved away, by hand: typing no longer moves it.
    private var byHand = false
    /// The words as they came and as they were shown, so waving the day away
    /// puts "tomorrow 4pm" back into a task that has not been edited since.
    private var whole = "", shown = ""

    init() {
        let raw = defaults?.string(forKey: "widgetData") ?? "{}"
        let data = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: Any] ?? [:]
        remind = data["remind"] as? Bool ?? true
        lists = (data["lists"] as? [[String: Any]] ?? []).compactMap { l in
            guard let id = l["id"] as? String, l["sched"] as? Bool != true else { return nil }
            return List(id: id, title: WL.t(l["title"] as? String ?? id), locked: l["locked"] as? Bool ?? false)
        }
        // Do. has not been opened yet: Personal is there from the first day
        if lists.isEmpty { lists = [List(id: "personal", title: WL.t("Personal"), locked: false)] }
        let open = lists.filter { !$0.locked }
        let last = defaults?.string(forKey: "shareLastList")
        picked = last == ShareModel.notesId ? last!
            : (open.first { $0.id == last } ?? open.first { $0.id == "personal" } ?? open.first ?? lists[0]).id
    }

    var multi: Bool { rows.count >= 2 }
    var many: Bool { multi && each }
    var toNotes: Bool { picked == ShareModel.notesId }

    func take(_ got: String) {
        raw = got
        let read = SharedLines.read(got)
        rows = read.rows
        heading = read.heading
        let words = SharedWords.line(got)
        if multi {
            // a day is not read out of a whole list; one can be picked for all of it
            whole = words; shown = words; text = words
        } else if let r = reader.read(words) {
            whole = words
            shown = r.text
            text = r.text
            due = r.due
            extra = r.extra
        } else {
            text = words
        }
        ready = true
    }

    private func reread() {
        problem = ""
        stripped = nil
        guard !byHand else { return }
        // a date written into the box moves the day; without one, what was read stays
        if let r = reader.read(text) {
            due = r.due
            extra = r.extra
            stripped = r.text
        }
    }

    func setDue(_ d: Date?) {
        byHand = true
        due = d
        guard let d = d else {
            extra = [:]
            stripped = nil
            if text == shown { text = whole }
            return
        }
        // a day and time of one's own: on this phone's clock, with a time
        extra["tz"] = nil
        extra["allDay"] = nil
        if var rep = extra["rep"] as? [String: Any], rep["day"] != nil {
            rep["day"] = Calendar.current.component(.day, from: d)
            extra["rep"] = rep
        }
    }

    func setEach(_ on: Bool) {
        guard on != each else { return }
        each = on
        problem = ""
        guard !byHand else { return }
        if on {
            text = whole
            due = nil; extra = [:]; stripped = nil
        } else if let r = reader.read(whole) {
            shown = r.text; text = r.text
            due = r.due; extra = r.extra
        }
    }

    var lockedPick: Bool { !toNotes && (lists.first { $0.id == picked }?.locked ?? false) }
    var canAdd: Bool {
        guard ready && !added && !lockedPick else { return false }
        if many || (multi && toNotes) { return !rows.isEmpty }
        return !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
    var pickedTitle: String { toNotes ? WL.t("Notes") : lists.first { $0.id == picked }?.title ?? "" }
    var repeats: Bool { extra["rep"] != nil }
    var allDay: Bool { extra["allDay"] as? Bool ?? false }

    func add() {
        guard canAdd else { return }
        let words = (stripped ?? text).split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        let now = (Date().timeIntervalSince1970 * 1000).rounded(.down)
        // the same shape of id as a task typed in the app
        let tail = String((0..<4).map { _ in "0123456789abcdefghijklmnopqrstuvwxyz".randomElement()! })
        let id = "n" + String(Int64(now), radix: 36) + tail
        var items: [[String: Any]] = []
        if toNotes {
            // 1.9: into Notes. Points: a note for each line, with its tick. Page: one note, as it was written.
            if many {
                for r in rows {
                    var n: [String: Any] = ["id": id + String(r.id, radix: 36), "kind": "note", "text": r.text, "at": now]
                    if r.done { n["done"] = true }
                    items.append(n)
                }
            } else if multi {
                let lines = raw.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }
                let page = lines.joined(separator: "\n").replacingOccurrences(of: #"\n{3,}"#, with: "\n\n", options: .regularExpression)
                items.append(["id": id, "kind": "note", "text": String(page.trimmingCharacters(in: .whitespacesAndNewlines).prefix(6000)), "pg": true, "at": now])
            } else {
                items.append(["id": id, "kind": "note", "text": SharedWords.line(text), "at": now])
            }
        } else if many {
            // a task for each line, all in the list picked, on the day picked if one was
            for r in rows {
                var t: [String: Any] = ["id": id + String(r.id, radix: 36), "l": picked, "text": r.text, "at": now]
                if r.done { t["done"] = true }
                if let due = due, !r.done {
                    t["due"] = (due.timeIntervalSince1970 * 1000).rounded()
                    t.merge(extra) { mine, _ in mine }
                }
                items.append(t)
            }
        } else {
            var item: [String: Any] = ["id": id, "l": picked, "text": words, "at": now]
            if let due = due {
                item["due"] = (due.timeIntervalSince1970 * 1000).rounded()
                item.merge(extra) { mine, _ in mine }
            }
            items.append(item)
        }
        guard SharedIn.addAll(items) else {
            problem = WL.t("It could not be kept. Open Do. once, then try again.")
            return
        }
        defaults?.set(picked, forKey: "shareLastList")
        added = true
        UIAccessibility.post(notification: .announcement, argument: toNotes ? WL.t("Added to Notes") : WL.f("Added to {list}", ["list": pickedTitle]))
        let one = !toNotes && !many
        Task {
            if one { await ring(id, words) }
            try? await Task.sleep(nanoseconds: 800_000_000)
            finish(true)
        }
    }

    /// The reminder, so a task for later today rings even if Do. is not
    /// opened before then. Only where the person already allows reminders.
    private func ring(_ id: String, _ words: String) async {
        guard remind, let due = due, due.timeIntervalSinceNow > 1, let number = reader.reminderId(id) else { return }
        let center = UNUserNotificationCenter.current()
        guard await center.notificationSettings().authorizationStatus == .authorized else { return }
        let note = UNMutableNotificationContent()
        note.title = words
        let f = DateFormatter()
        f.locale = WL.locale; f.dateStyle = .medium; f.timeStyle = .short
        note.body = WL.f("Due {1}", ["1": f.string(from: due)]) + "  ·  " + pickedTitle
        note.sound = .default
        note.userInfo = ["cap_extra": ["listId": picked, "taskId": "t:" + id]]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: due.timeIntervalSinceNow, repeats: false)
        try? await center.add(UNNotificationRequest(identifier: number, content: note, trigger: trigger))
    }
}

// MARK: - The card

private enum Ink {
    private static func pair(_ light: UInt32, _ dark: UInt32) -> Color {
        func make(_ h: UInt32) -> UIColor {
            UIColor(red: CGFloat((h >> 16) & 0xff) / 255, green: CGFloat((h >> 8) & 0xff) / 255,
                    blue: CGFloat(h & 0xff) / 255, alpha: 1)
        }
        return Color(UIColor { $0.userInterfaceStyle == .dark ? make(dark) : make(light) })
    }
    // the same values as the page's stylesheet
    static let paper = pair(0xf7f3e9, 0x1b1814), card = pair(0xfffdf7, 0x24201b)
    static let ink = pair(0x2b2620, 0xede6d9), soft = pair(0x6b6259, 0xb4aa9b)
    static let rule = pair(0xd9d2c2, 0x3e3830), red = pair(0xc8553d, 0xe2765f)
    static let fill = pair(0xc8553d, 0xc8553d), green = pair(0x4a8a5c, 0x74b585)
}

struct ShareCard: View {
    @ObservedObject var model: ShareModel
    @State private var picking = false
    @FocusState private var typing: Bool

    private func serif(_ size: CGFloat, _ weight: Font.Weight = .regular, _ like: Font.TextStyle = .body) -> Font {
        .custom("Iowan Old Style", size: size, relativeTo: like).weight(weight)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                if multi && (each || toNotes) { rowsView } else { words }
                if multi {
                    label("How")
                    how
                }
                if !toNotes {
                    label("When")
                    when
                }
                label("List")
                lists
                if model.lockedPick || !model.problem.isEmpty {
                    Text(model.problem.isEmpty ? WL.t("Adding to this list needs a plan. Personal is free.") : model.problem)
                        .font(.footnote).foregroundStyle(Ink.red).padding(.top, 10)
                        .accessibilityIdentifier("share-problem")
                }
                addButton
            }
            .padding(.horizontal, 20).padding(.top, 16).padding(.bottom, 12)
            .frame(maxWidth: 520).frame(maxWidth: .infinity)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { model.tall($0) }
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .background(Ink.paper.ignoresSafeArea())
        .environment(\.layoutDirection, WL.code == "ar" ? .rightToLeft : .leftToRight)
        .environment(\.locale, WL.locale)
    }

    private var header: some View {
        ZStack {
            (Text("Do").foregroundColor(Ink.ink) + Text(".").foregroundColor(Ink.red)).font(serif(24, .bold, .title2))
            HStack {
                Button(WL.t("Cancel")) { model.finish(false) }
                    .foregroundStyle(Ink.soft).frame(minHeight: 44)
                Spacer()
            }
        }
    }

    private var words: some View {
        TextField(WL.t("What needs doing?"), text: $model.text, axis: .vertical)
            .focused($typing)
            .lineLimit(1...4)
            .font(serif(19)).foregroundStyle(Ink.ink).tint(Ink.red)
            .submitLabel(.done)
            .onSubmit { typing = false }
            .padding(14)
            .background(Ink.card, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Ink.rule))
            .padding(.top, 8)
            .accessibilityIdentifier("share-text")
    }

    private var multi: Bool { model.multi }
    private var each: Bool { model.each }
    private var toNotes: Bool { model.toNotes }

    /// The lines of a shared list, as they will come in (1.9).
    private var rowsView: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(model.rows.prefix(8)) { r in
                HStack(alignment: .firstTextBaseline, spacing: 9) {
                    Text(!each ? "" : r.done ? "✓" : "◦").foregroundStyle(r.done ? Ink.green : Ink.soft).frame(width: 12)
                    Text(r.text).strikethrough(each && r.done).foregroundStyle(each && r.done ? Ink.soft : Ink.ink)
                        .lineLimit(2)
                }
            }
            if model.rows.count > 8 {
                Text(WL.f("+{n} more", ["n": String(model.rows.count - 8)])).font(.footnote).foregroundStyle(Ink.soft)
            }
        }
        .font(serif(18))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Ink.card, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Ink.rule))
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("share-rows")
    }

    /// Each line its own, or all as one (1.9). In Notes the words are the
    /// notes' own: Points and Page.
    private var how: some View {
        let n = String(model.rows.count)
        let a = toNotes ? WL.t("Points") : WL.f("Each line a task · {n}", ["n": n])
        let b = toNotes ? WL.t("Page") : WL.t("All as one")
        var hint = toNotes
            ? (each ? WL.t("Each line its own note, with its own tick.") : WL.t("One note, as it was written."))
            : (each ? "" : WL.t("One task, with every line in it."))
        if each && !toNotes, let h = model.heading, !h.isEmpty {
            hint = WL.f("“{h}” is the heading, so it is left out.", ["h": h])
        }
        if each && model.rows.contains(where: { $0.done }) {
            hint += (hint.isEmpty ? "" : " ") + WL.t("Ticked lines come in already done.")
        }
        return VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 3) {
                ForEach([(true, a), (false, b)], id: \.0) { on, title in
                    let picked = each == on
                    Button { model.setEach(on) } label: {
                        Text(title).font(.subheadline.weight(picked ? .semibold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
                            .frame(maxWidth: .infinity).padding(.vertical, 10)
                            .foregroundStyle(picked ? Ink.ink : Ink.soft)
                            .background(picked ? Ink.card : Color.clear, in: RoundedRectangle(cornerRadius: 9))
                            .shadow(color: .black.opacity(picked ? 0.12 : 0), radius: 2, y: 1)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(picked ? .isSelected : [])
                    .accessibilityIdentifier(on ? "share-each" : "share-one")
                }
            }
            .padding(3)
            .background(Ink.rule.opacity(0.55), in: RoundedRectangle(cornerRadius: 12))
            if !hint.isEmpty {
                Text(hint).font(.footnote).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func label(_ s: String) -> some View {
        Text(WL.t(s)).textCase(.uppercase)
            .font(.caption.weight(.bold)).tracking(WL.code == "ar" ? 0 : 1.4)
            .foregroundStyle(Ink.soft).padding(.top, 18).padding(.bottom, 8)
    }

    private var said: String {
        guard let due = model.due else { return "" }
        let f = DateFormatter()
        f.locale = WL.locale
        f.doesRelativeDateFormatting = true
        f.dateStyle = .medium
        f.timeStyle = model.allDay ? .none : .short
        return f.string(from: due) + (model.repeats ? " ↻" : "")
    }

    @ViewBuilder private var when: some View {
        VStack(alignment: .leading, spacing: 8) {
            if model.due != nil {
                HStack(spacing: 2) {
                    Button { picking.toggle() } label: { Text(said).padding(.vertical, 11).padding(.leading, 14) }
                        .accessibilityIdentifier("share-when")
                    Button { picking = false; model.setDue(nil) } label: {
                        Image(systemName: "xmark").font(.footnote.weight(.semibold)).padding(.vertical, 12).padding(.horizontal, 12)
                    }
                    .accessibilityLabel(WL.t("No day or time"))
                }
                .foregroundStyle(Ink.red)
                .background(Ink.red.opacity(0.13), in: Capsule())
            } else {
                Button {
                    let hour = Calendar.current.nextDate(after: Date(), matching: DateComponents(minute: 0), matchingPolicy: .nextTime)
                    model.setDue(hour ?? Date().addingTimeInterval(3600))
                    picking = true
                } label: {
                    Text(WL.t("Add a day and time")).padding(.vertical, 11).padding(.horizontal, 14)
                        .overlay(Capsule().stroke(Ink.rule))
                }
                .foregroundStyle(Ink.soft)
                .accessibilityIdentifier("share-add-when")
            }
            if picking, let due = model.due {
                DatePicker(WL.t("When"), selection: Binding(get: { due }, set: { model.setDue($0) }), in: Date()...)
                    .labelsHidden().datePickerStyle(.compact).tint(Ink.fill)
            }
        }
        .buttonStyle(.plain)
    }

    private var lists: some View {
        Wrap(spacing: 8) {
            ForEach(model.lists) { l in
                let on = l.id == model.picked
                Button { model.picked = l.id; model.problem = "" } label: {
                    HStack(spacing: 5) {
                        if l.locked { Image(systemName: "lock.fill").font(.caption2) }
                        Text(l.title).lineLimit(1)
                    }
                    .padding(.vertical, 11).padding(.horizontal, 14)
                    .foregroundStyle(on ? Color.white : l.locked ? Ink.soft : Ink.ink)
                    .background(on ? Ink.fill : Ink.card, in: Capsule())
                    .overlay(Capsule().stroke(on ? Ink.fill : Ink.rule))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("share-list-" + l.id)
            }
            // 1.9: or into Notes
            let on = toNotes
            Button { model.picked = ShareModel.notesId; model.problem = "" } label: {
                Text(WL.t("Notes")).lineLimit(1)
                    .padding(.vertical, 11).padding(.horizontal, 14)
                    .foregroundStyle(on ? Color.white : Ink.ink)
                    .background(on ? Ink.fill : Ink.card, in: Capsule())
                    .overlay(Capsule().stroke(on ? Ink.fill : Ink.rule))
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(on ? .isSelected : [])
            .accessibilityIdentifier("share-list-notes")
        }
    }

    private var addTitle: String {
        if model.added { return toNotes ? WL.t("Added to Notes") : WL.f("Added to {list}", ["list": model.pickedTitle]) }
        if toNotes { return WL.t("Add to Notes") }
        return model.many ? WL.f("Add {n} tasks", ["n": String(model.rows.count)]) : WL.t("Add task")
    }

    private var addButton: some View {
        Button { typing = false; model.add() } label: {
            Text(addTitle)
                .font(.headline).foregroundStyle(.white).lineLimit(1)
                .frame(maxWidth: .infinity).padding(.vertical, 15)
                .background(model.added ? Ink.green : Ink.fill, in: RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .disabled(!model.canAdd)
        .opacity(model.canAdd || model.added ? 1 : 0.45)
        .padding(.top, 20)
        .accessibilityIdentifier("share-add")
    }
}

struct PictureCard: View {
    @ObservedObject var model: PictureModel
    @FocusState private var typing: Bool

    private func serif(_ size: CGFloat, _ weight: Font.Weight = .regular, _ like: Font.TextStyle = .body) -> Font {
        .custom("Iowan Old Style", size: size, relativeTo: like).weight(weight)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                ZStack {
                    (Text("Do").foregroundColor(Ink.ink) + Text(".").foregroundColor(Ink.red)).font(serif(24, .bold, .title2))
                    HStack {
                        Button(WL.t("Cancel")) { model.finish(false) }
                            .foregroundStyle(Ink.soft).frame(minHeight: 44)
                        Spacer()
                    }
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(model.pics.indices, id: \.self) { i in
                            Image(uiImage: model.pics[i].thumb).resizable().scaledToFill()
                                .frame(width: 96, height: 96)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.rule))
                                .accessibilityLabel(WL.t("Picture"))
                        }
                        if !model.ready { ProgressView().frame(width: 96, height: 96) }
                    }
                }
                .padding(.top, 8)
                TextField(WL.t("What is this picture about?"), text: $model.text, axis: .vertical)
                    .focused($typing)
                    .lineLimit(1...4)
                    .font(serif(19)).foregroundStyle(Ink.ink).tint(Ink.red)
                    .submitLabel(.done)
                    .onSubmit { typing = false }
                    .padding(14)
                    .background(Ink.card, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Ink.rule))
                    .padding(.top, 14)
                    .accessibilityIdentifier("share-pic-text")
                if !model.allowed || !model.problem.isEmpty {
                    Text(model.allowed ? model.problem : WL.t("Pictures in notes come with a plan."))
                        .font(.footnote).foregroundStyle(Ink.red).padding(.top, 10)
                        .accessibilityIdentifier("share-problem")
                }
                Text(WL.t(UIDevice.current.userInterfaceIdiom == .pad ? "Kept on this iPad only." : "Kept on this iPhone only."))
                    .font(.footnote).foregroundStyle(Ink.soft).padding(.top, 10)
                Button { typing = false; model.add() } label: {
                    Text(model.added ? WL.t("Added to Notes") : WL.t("Add to Notes"))
                        .font(.headline).foregroundStyle(.white).lineLimit(1)
                        .frame(maxWidth: .infinity).padding(.vertical, 15)
                        .background(model.added ? Ink.green : Ink.fill, in: RoundedRectangle(cornerRadius: 14))
                }
                .buttonStyle(.plain)
                .disabled(!model.canAdd)
                .opacity(model.canAdd || model.added ? 1 : 0.45)
                .padding(.top, 20)
                .accessibilityIdentifier("share-add")
            }
            .padding(.horizontal, 20).padding(.top, 16).padding(.bottom, 12)
            .frame(maxWidth: 520).frame(maxWidth: .infinity)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { model.tall($0) }
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .background(Ink.paper.ignoresSafeArea())
        .environment(\.layoutDirection, WL.code == "ar" ? .rightToLeft : .leftToRight)
        .environment(\.locale, WL.locale)
    }
}

/// Chips that go on to the next line when a line is full.
struct Wrap: Layout {
    var spacing: CGFloat = 8

    private func place(_ width: CGFloat, _ views: Subviews) -> (size: CGSize, at: [CGPoint]) {
        var at: [CGPoint] = [], x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
        for v in views {
            let s = v.sizeThatFits(ProposedViewSize(width: width, height: nil))
            let w = min(s.width, width)
            if x > 0, x + w > width { x = 0; y += row + spacing; row = 0 }
            at.append(CGPoint(x: x, y: y))
            x += w + spacing
            row = max(row, s.height)
            widest = max(widest, x - spacing)
        }
        return (CGSize(width: widest, height: y + row), at)
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 320
        return CGSize(width: width, height: place(width, subviews).size.height)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (v, p) in zip(subviews, place(bounds.width, subviews).at) {
            v.place(at: CGPoint(x: bounds.minX + p.x, y: bounds.minY + p.y), anchor: .topLeading,
                    proposal: ProposedViewSize(width: bounds.width, height: nil))
        }
    }
}
