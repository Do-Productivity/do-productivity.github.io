//
//  What a person picks when they edit one of the configurable widgets (1.7),
//  and the tick on a widget's circle.
//
//  The lists and calendars on offer are read from what the app last wrote
//  into the App Group, so a custom list, a shared list or a calendar added
//  in the app shows up here once the app has been opened.
//
//  The words here are looked up in TodoWidget/<language>.lproj/
//  Localizable.strings, which build-lang.py writes from lang/native.json:
//  iOS draws the editor itself, in the iPhone's language.
//

import AppIntents
import SwiftUI
import UIKit
import WidgetKit

// ── a coloured dot for the editor's rows ──────────────────────────────────

enum FlexDot {
    static func image(_ colour: Color) -> DisplayRepresentation.Image? {
        let ui = UIColor(colour).resolvedColor(with: UITraitCollection(userInterfaceStyle: .light))
        let size = CGSize(width: 40, height: 40)
        let png = UIGraphicsImageRenderer(size: size).pngData { _ in
            ui.setFill()
            UIBezierPath(ovalIn: CGRect(x: 6, y: 6, width: 28, height: 28)).fill()
        }
        return DisplayRepresentation.Image(data: png, isTemplate: false)
    }
}

// ── lists ─────────────────────────────────────────────────────────────────

struct ListEntity: AppEntity, Identifiable, Hashable {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "List"
    static var defaultQuery = ListQuery()

    let id: String
    let title: String
    let tint: String?
    let shared: Bool
    let sched: Bool

    var displayRepresentation: DisplayRepresentation {
        if id == FlexAll.id {
            return DisplayRepresentation(title: "All lists", image: .init(systemName: "square.stack"))
        }
        let colour = TodoLook.tint(TodoList(id: id, title: title, tint: tint, count: 0, items: []))
        let sub: LocalizedStringResource? = shared ? "Shared" : (sched ? "Scheduled tasks" : nil)
        return DisplayRepresentation(title: "\(title)", subtitle: sub, image: FlexDot.image(colour))
    }

    static let all = ListEntity(id: FlexAll.id, title: "All lists", tint: nil, shared: false, sched: false)

    init(id: String, title: String, tint: String?, shared: Bool, sched: Bool) {
        self.id = id; self.title = title; self.tint = tint; self.shared = shared; self.sched = sched
    }
    init(_ l: TodoList) {
        self.init(id: l.id, title: l.title, tint: l.tint, shared: l.shared == true, sched: l.sched == true)
    }
}

struct ListQuery: EntityQuery {
    private func known() -> [ListEntity] {
        [ListEntity.all] + (TodoStore.fromGroup()?.lists ?? []).map(ListEntity.init)
    }
    func entities(for identifiers: [String]) async throws -> [ListEntity] {
        let all = known()
        return identifiers.compactMap { id in all.first { $0.id == id } }
    }
    func suggestedEntities() async throws -> [ListEntity] { known() }
    func defaultResult() async -> ListEntity? { ListEntity.all }
}

// ── calendars ─────────────────────────────────────────────────────────────

struct CalendarEntity: AppEntity, Identifiable, Hashable {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Calendar"
    static var defaultQuery = CalendarQuery()

    let id: String          // its name, the way the app files events under it
    let colour: String?

    var displayRepresentation: DisplayRepresentation {
        if id == FlexAll.id {
            return DisplayRepresentation(title: "All calendars", image: .init(systemName: "calendar"))
        }
        return DisplayRepresentation(title: "\(id)", image: FlexDot.image(CalStore.tint(colour ?? "violet")))
    }

    static let all = CalendarEntity(id: FlexAll.id, colour: nil)
}

struct CalendarQuery: EntityQuery {
    private func known() -> [CalendarEntity] {
        [CalendarEntity.all] + FlexData.load().calendars.map { CalendarEntity(id: $0.n, colour: $0.c) }
    }
    func entities(for identifiers: [String]) async throws -> [CalendarEntity] {
        let all = known()
        // a calendar not seen lately is still kept, so a quiet week does not undo the choice
        return identifiers.map { id in all.first { $0.id == id } ?? CalendarEntity(id: id, colour: nil) }
    }
    func suggestedEntities() async throws -> [CalendarEntity] { known() }
    func defaultResult() async -> CalendarEntity? { CalendarEntity.all }
}

// ── the choices ───────────────────────────────────────────────────────────

enum TaskFilter: String, AppEnum {
    case open, today, lateAndToday, upcoming, noDate
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Show"
    static var caseDisplayRepresentations: [TaskFilter: DisplayRepresentation] = [
        .open: "All open tasks",
        .today: "Due today",
        .lateAndToday: "Overdue and today",
        .upcoming: "Coming up",
        .noDate: "No date",
    ]
}

enum TaskOrder: String, AppEnum {
    case soonest, byList, az
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Order"
    static var caseDisplayRepresentations: [TaskOrder: DisplayRepresentation] = [
        .soonest: "Soonest first",
        .byList: "By list",
        .az: "A to Z",
    ]
}

enum CalView: String, AppEnum {
    case upNext, today, nextDays, week, month
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "View"
    static var caseDisplayRepresentations: [CalView: DisplayRepresentation] = [
        .upNext: "Up next",
        .today: "Today",
        .nextDays: "Next 7 days",
        .week: "The week at a glance",
        .month: "The month",
    ]
}

enum CalShow: String, AppEnum {
    case both, events, tasks
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Show"
    static var caseDisplayRepresentations: [CalShow: DisplayRepresentation] = [
        .both: "Events and tasks",
        .events: "Events only",
        .tasks: "Tasks only",
    ]
}

private func ids<E: AppEntity>(_ list: [E]?) -> [String] where E.ID == String {
    (list ?? []).map { $0.id }
}

// ── the three configurable widgets' settings ──────────────────────────────

struct ListsIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Lists"
    static var description = IntentDescription("Choose the lists, what to show and in what order.")

    @Parameter(title: "Lists")
    var lists: [ListEntity]?

    @Parameter(title: "Show", default: .open)
    var show: TaskFilter

    @Parameter(title: "Order", default: .soonest)
    var order: TaskOrder

    @Parameter(title: "Show completed", default: false)
    var showDone: Bool

    @Parameter(title: "Show times", default: true)
    var showTime: Bool

    init() {}

    var choice: ListsChoice {
        ListsChoice(lists: ids(lists), show: show, order: order, showDone: showDone, showTime: showTime)
    }
}

struct CalendarIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Calendar"
    static var description = IntentDescription("Choose the view, the calendars and the lists.")

    @Parameter(title: "View", default: .upNext)
    var view: CalView

    @Parameter(title: "Show", default: .both)
    var show: CalShow

    @Parameter(title: "Calendars")
    var calendars: [CalendarEntity]?

    @Parameter(title: "Lists")
    var lists: [ListEntity]?

    init() {}

    static var parameterSummary: some ParameterSummary {
        When(\.$show, .equalTo, CalShow.tasks) {
            Summary("\(\.$view)") {
                \.$show
                \.$lists
            }
        } otherwise: {
            When(\.$show, .equalTo, CalShow.events) {
                Summary("\(\.$view)") {
                    \.$show
                    \.$calendars
                }
            } otherwise: {
                Summary("\(\.$view)") {
                    \.$show
                    \.$calendars
                    \.$lists
                }
            }
        }
    }

    var choice: CalChoice {
        CalChoice(view: view, show: show, calendars: ids(calendars), lists: ids(lists))
    }
}

struct ComboIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Lists and calendar"
    static var description = IntentDescription("What is next on your calendar beside the lists you choose.")

    @Parameter(title: "Lists")
    var lists: [ListEntity]?

    @Parameter(title: "Show", default: .open)
    var show: TaskFilter

    @Parameter(title: "Calendars")
    var calendars: [CalendarEntity]?

    @Parameter(title: "Show times", default: true)
    var showTime: Bool

    init() {}

    var choice: ComboChoice {
        ComboChoice(lists: ids(lists), show: show, calendars: ids(calendars), showTime: showTime)
    }
}

// ── a tick on a widget ────────────────────────────────────────────────────

struct TickTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Tick off a task"
    static var isDiscoverable: Bool = false

    @Parameter(title: "List")
    var list: String

    @Parameter(title: "Task")
    var task: String

    init() {}
    init(list: String, task: String) {
        self.list = list
        self.task = task
    }

    func perform() async throws -> some IntentResult {
        TickQueue.toggle(list: list, task: task)
        // the same task may be on another widget too
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
