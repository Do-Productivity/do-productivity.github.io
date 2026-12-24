//
//  What the configurable widgets (1.7) read, and how they choose from it.
//
//  Everything comes from the one payload the app writes into the App Group
//  (WidgetBridge.set): the lists with their colours, five weeks of the
//  calendar in brief, the calendars by name. No network, ever. The one
//  thing a widget writes is a tick (TickQueue), which the app applies.
//

import Foundation
import SwiftUI
import WidgetKit

extension WL {
    /// Right to left for Arabic, whatever the phone's own language is: the
    /// widget's words are the app's language, and so is their direction.
    static var layoutDirection: LayoutDirection { code == "ar" ? .rightToLeft : .leftToRight }
}

// ── the rest of the payload ───────────────────────────────────────────────

/// One day of the coming five weeks, in brief: how many things, and for up
/// to ten of them where they came from and their colour.
struct AheadDay: Codable, Hashable {
    struct Source: Codable, Hashable {
        let l: String?     // a list's id
        let c: String?     // a calendar's name
        let t: String?     // the colour: a name or "#rrggbb"
    }
    let at: Double
    let n: Int
    let s: [Source]
    var date: Date { Date(timeIntervalSince1970: at / 1000) }
}

/// A calendar the widget may offer: its name, and its colour.
struct CalSource: Codable, Hashable {
    let n: String
    let c: String?
}

private struct FlexExtra: Codable {
    let ahead: [AheadDay]?
    let calendars: [CalSource]?
    /// 1.8: the day weeks start on in the app, 0 Sunday or 1 Monday
    let weekStart: Int?
}

/// 1.8: a calendar whose weeks start where the app's do (Sunday or Monday),
/// or where the iPhone's region says before the app has written it.
enum WeekStart {
    static func calendar() -> Calendar {
        var cal = Calendar.current
        if let raw = UserDefaults(suiteName: TodoStore.group)?.string(forKey: "widgetData"),
           let extra = try? JSONDecoder().decode(FlexExtra.self, from: Data(raw.utf8)),
           let ws = extra.weekStart, ws == 0 || ws == 1 {
            cal.firstWeekday = ws + 1
        }
        return cal
    }
}

// ── ticks made on a widget ────────────────────────────────────────────────
//
//  Noted here, shown ticked straight away, made real by the app the next
//  time it opens (src/iphone/widget-links.js), through the same code as a
//  tick in the app. A second tap before then takes the tick back. The app
//  only applies a tick to a task that is still open and unchanged since the
//  tap, so a late tick can never undo something done elsewhere.

enum TickQueue {
    static let key = "widgetTicks"

    struct Tick: Codable, Hashable {
        let l: String
        let t: String
        let at: Int64
    }

    static func all() -> [Tick] {
        guard let raw = UserDefaults(suiteName: TodoStore.group)?.string(forKey: key),
              let list = try? JSONDecoder().decode([Tick].self, from: Data(raw.utf8)) else { return [] }
        return list
    }

    /// "list|task" for every tick still waiting.
    static func keys() -> Set<String> { Set(all().map { $0.l + "|" + $0.t }) }

    static func toggle(list: String, task: String) {
        guard let defaults = UserDefaults(suiteName: TodoStore.group) else { return }
        var ticks = all()
        if let i = ticks.firstIndex(where: { $0.l == list && $0.t == task }) {
            ticks.remove(at: i)
        } else {
            ticks.append(Tick(l: list, t: task, at: Int64(Date().timeIntervalSince1970 * 1000)))
        }
        // a phone left for weeks without opening the app keeps the newest few hundred
        if ticks.count > 300 { ticks = Array(ticks.suffix(300)) }
        if let data = try? JSONEncoder().encode(ticks), let text = String(data: data, encoding: .utf8) {
            defaults.set(text, forKey: key)
        }
    }
}

// ── links back into the app ───────────────────────────────────────────────

enum FlexLink {
    private static func make(_ path: String, _ q: [(String, String)] = []) -> URL {
        var c = URLComponents()
        c.scheme = "doproductivity"
        c.host = "widget"
        c.path = "/" + path
        if !q.isEmpty { c.queryItems = q.map { URLQueryItem(name: $0.0, value: $0.1) } }
        return c.url ?? URL(string: "doproductivity://widget/today")!
    }
    static func task(_ list: String, _ id: String) -> URL { make("task", [("l", list), ("t", id)]) }
    static func add(_ list: String) -> URL { make("add", [("l", list)]) }
    static func list(_ list: String) -> URL { make("list", [("l", list)]) }
    static var calendar: URL { make("calendar") }
    /// 1.9: the calendar opened on one day, from the week widget's strip
    static func day(_ d: Date) -> URL {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
        return make("calendar", [("d", String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0))])
    }
    static var today: URL { make("today") }
}

// ── everything a configurable widget has to draw from ─────────────────────

struct FlexData {
    var lists: [TodoList]
    var events: [CalItem]
    var days: [CalDay]
    var at: Date?
    var ahead: [AheadDay]
    var calendars: [CalSource]
    var ticks: Set<String>
    /// The app has written something at all.
    var loaded: Bool

    static func load() -> FlexData {
        let todo = TodoStore.fromGroup()
        let cal = CalStore.load()
        var extra: FlexExtra? = nil
        if let defaults = UserDefaults(suiteName: TodoStore.group),
           let raw = defaults.string(forKey: "widgetData") {
            extra = try? JSONDecoder().decode(FlexExtra.self, from: Data(raw.utf8))
        }
        return FlexData(lists: todo?.lists ?? [], events: cal.events, days: cal.days, at: cal.at,
                        ahead: extra?.ahead ?? [], calendars: extra?.calendars ?? [],
                        ticks: TickQueue.keys(), loaded: todo != nil)
    }

    static let empty = FlexData(lists: [], events: [], days: [], at: nil, ahead: [], calendars: [],
                                ticks: [], loaded: false)

    func list(_ id: String?) -> TodoList? { lists.first { $0.id == id } }

    /// The lists picked; none picked (or "All lists") is every one.
    func chosen(_ ids: [String]) -> [TodoList] {
        if ids.isEmpty || ids.contains(FlexAll.id) { return lists }
        return ids.compactMap { id in lists.first { $0.id == id } }
    }
}

/// The one choice that stands for every list, or every calendar.
enum FlexAll { static let id = "*" }

// ── what the person chose ─────────────────────────────────────────────────

struct ListsChoice: Hashable {
    var lists: [String] = []
    var show: TaskFilter = .open
    var order: TaskOrder = .soonest
    var showDone: Bool = false
    var showTime: Bool = true
}

struct CalChoice: Hashable {
    var view: CalView = .upNext
    var show: CalShow = .both
    var calendars: [String] = []
    var lists: [String] = []
}

struct ComboChoice: Hashable {
    var lists: [String] = []
    var show: TaskFilter = .open
    var calendars: [String] = []
    var showTime: Bool = true
}

// ── tasks: choosing and ordering ──────────────────────────────────────────

struct FlexRow: Hashable {
    let item: TodoItem
    let listId: String
    let tint: Color
    /// Ticked on the widget, not yet by the app.
    let ticked: Bool
    /// Ticked off today, shown because "Show completed" is on.
    let done: Bool
    /// The circle can tick it: a list task with an id. Scheduled tasks are
    /// ticked step by step in the app, so theirs is a dash.
    var tickable: Bool { item.id != nil && !done && listId != "runs" }

    func hash(into h: inout Hasher) { h.combine(listId); h.combine(item); h.combine(ticked); h.combine(done) }
    static func == (a: FlexRow, b: FlexRow) -> Bool {
        a.listId == b.listId && a.item == b.item && a.ticked == b.ticked && a.done == b.done
    }
}

struct FlexBlock {
    let list: TodoList
    let tint: Color
    let rows: [FlexRow]
    /// Everything in it that matches, shown or not.
    let total: Int
}

struct TaskPick {
    let lists: [TodoList]
    /// Soonest first or A to Z: one run. By list: blocks.
    let rows: [FlexRow]
    let blocks: [FlexBlock]
    let byList: Bool
    /// Open and matching, not ticked on the widget. Counted from the whole
    /// list where the filter is "everything open", so a long list says 40.
    let open: Int
    let late: Int
    let today: Int

    init(_ data: FlexData, lists ids: [String], show: TaskFilter, order: TaskOrder,
         showDone: Bool, now: Date) {
        let cal = Calendar.current
        let lists = data.chosen(ids)
        self.lists = lists
        let dayEnd = cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: now)) ?? now

        func due(_ i: TodoItem) -> Date? { i.due.map { Date(timeIntervalSince1970: $0 / 1000) } }
        func lateAt(_ i: TodoItem) -> Bool {
            guard let d = due(i) else { return false }
            // a task for the whole day is late from the next morning
            if i.allDay == true { return cal.startOfDay(for: d) < cal.startOfDay(for: now) }
            return d < now
        }
        func keep(_ i: TodoItem) -> Bool {
            switch show {
            case .open: return true
            case .today: return due(i).map { cal.isDate($0, inSameDayAs: now) } ?? false
            case .lateAndToday: return due(i).map { $0 < dayEnd } ?? false
            case .upcoming: return due(i).map { $0 >= now || (i.allDay == true && cal.isDate($0, inSameDayAs: now)) } ?? false
            case .noDate: return i.due == nil
            }
        }

        var late = 0, today = 0, open = 0
        var blocks: [FlexBlock] = []
        for l in lists {
            let tint = TodoLook.tint(l)
            var rows: [FlexRow] = []
            var openHere = 0
            for i in l.items where keep(i) {
                let ticked = i.id.map { data.ticks.contains(l.id + "|" + $0) } ?? false
                rows.append(FlexRow(item: i, listId: l.id, tint: tint, ticked: ticked, done: false))
                if !ticked {
                    openHere += 1
                    if lateAt(i) { late += 1 }
                    else if let d = due(i), cal.isDate(d, inSameDayAs: now) { today += 1 }
                }
            }
            // The app sends a list's first two dozen tasks; for "everything
            // open" its own count is the true one.
            let ticksHere = rows.filter { $0.ticked }.count
            let total = show == .open ? max(openHere, l.count - ticksHere) : openHere
            open += total
            if showDone {
                for i in l.done ?? [] where show == .open || keep(i) {
                    rows.append(FlexRow(item: i, listId: l.id, tint: tint, ticked: false, done: true))
                }
            }
            blocks.append(FlexBlock(list: l, tint: tint, rows: TaskPick.sort(rows, order), total: total))
        }
        self.late = late
        self.today = today
        self.open = open
        self.byList = order == .byList && lists.count > 1
        self.blocks = blocks.filter { !$0.rows.isEmpty }
        self.rows = TaskPick.sort(blocks.flatMap { $0.rows }, order)
    }

    /// Open first, then done; inside each, the order chosen. A tick made on
    /// the widget leaves the task where it was, so it does not jump away
    /// from under the finger that ticked it.
    static func sort(_ rows: [FlexRow], _ order: TaskOrder) -> [FlexRow] {
        rows.enumerated().sorted { a, b in
            let x = a.element, y = b.element
            if x.done != y.done { return !x.done }
            switch order {
            case .az:
                let c = x.item.text.localizedCaseInsensitiveCompare(y.item.text)
                if c != .orderedSame { return c == .orderedAscending }
            case .soonest, .byList:
                let p = x.item.due, q = y.item.due
                if (p != nil) != (q != nil) { return p != nil }
                if let p = p, let q = q, p != q { return p < q }
            }
            return a.offset < b.offset
        }.map { $0.element }
    }

    /// What the widget is called: the list's name when there is one, two
    /// names for two, "To do" for more or for every list.
    func title(_ ids: [String]) -> String {
        if ids.isEmpty || ids.contains(FlexAll.id) { return WL.t("To do") }
        if lists.count == 1, let l = lists.first { return l.title }
        if lists.count == 2 { return lists[0].title + " · " + lists[1].title }
        return WL.t("To do")
    }
}

// ── the calendar: choosing ────────────────────────────────────────────────

enum CalPick {
    /// Whether one thing on the calendar is among what was chosen. A task
    /// (it has a list, or is marked one) is chosen by its list, an event by
    /// its calendar.
    static func keep(_ it: CalItem, show: CalShow, calendars: [String], lists: [String]) -> Bool {
        let isTask = it.list != nil || it.kind == "task"
        if isTask {
            guard show != .events else { return false }
            if lists.isEmpty || lists.contains(FlexAll.id) { return true }
            return it.list.map { lists.contains($0) } ?? false
        }
        guard show != .tasks else { return false }
        if calendars.isEmpty || calendars.contains(FlexAll.id) { return true }
        return it.cal.map { calendars.contains($0) } ?? false
    }

    /// The calendar half of the data with only what was chosen in it, each
    /// event in its own calendar's colour. The old widgets' views draw it
    /// exactly as they draw everything.
    static func entry(_ data: FlexData, show: CalShow, calendars: [String], lists: [String], now: Date) -> CalEntry {
        func pick(_ items: [CalItem]) -> [CalItem] {
            items.filter { keep($0, show: show, calendars: calendars, lists: lists) }.map { it in
                var c = it
                if let col = it.col, col.hasPrefix("#") { c.tint = col }
                return c
            }
        }
        let everything = show == .both && (calendars.isEmpty || calendars.contains(FlexAll.id))
            && (lists.isEmpty || lists.contains(FlexAll.id))
        let days = data.days.map { d -> CalDay in
            let items = pick(d.items)
            // what the app counted but did not send can only be kept when nothing is left out
            let extra = everything ? max(0, d.count - d.items.count) : 0
            return CalDay(at: d.at, count: items.count + extra, items: items)
        }
        return CalEntry(date: now, events: pick(data.events), days: days, at: data.at)
    }

    /// The coming days in brief, counted and coloured by what was chosen.
    static func ahead(_ data: FlexData, show: CalShow, calendars: [String], lists: [String]) -> [Date: [String]] {
        var out: [Date: [String]] = [:]
        let cal = Calendar.current
        for d in data.ahead {
            let tints = d.s.filter { s in
                let it = CalItem(text: "", start: d.at, end: d.at, kind: s.l != nil ? "task" : "event",
                                 tint: s.t, list: s.l, cal: s.c ?? "")
                return keep(it, show: show, calendars: calendars, lists: lists)
            }.map { $0.t ?? "violet" }
            out[cal.startOfDay(for: d.date)] = tints
        }
        return out
    }
}
