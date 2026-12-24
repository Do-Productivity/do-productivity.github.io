//
//  The configurable widgets (1.7): Lists, Calendar, and Lists + Calendar.
//
//  One of each in the gallery, every size, and the choices in Edit Widget:
//  which lists (any of them: the two built in, the person's own, shared
//  ones, Scheduled tasks), which calendars, what to show and how. The three
//  older list widgets and three calendar widgets stay as they were, for
//  everyone who has already placed them.
//
//  The look is the calendar widgets' own (paper, ink, rust, the serif
//  heading with its rust full stop), so a new widget beside an old one reads
//  as one set. Where a view of the old widgets already says the thing well
//  (Today, the week, the week written out), the Calendar widget hands it
//  the chosen part of the data and lets it draw, so every time on screen
//  still goes through CalStore.span.
//
//  Taps: a task opens that task in the app; the + opens that list's add
//  box; the calendar part opens the Calendar. The circle beside a task
//  ticks it (FlexIntents.swift, TickQueue): drawn ticked at once, made real
//  by the app when it next opens.
//

import AppIntents
import SwiftUI
import WidgetKit

// ── small shared pieces ───────────────────────────────────────────────────

enum FlexLook {
    static func isLock(_ f: WidgetFamily) -> Bool {
        f == .accessoryInline || f == .accessoryCircular || f == .accessoryRectangular
    }

    /// When a task is due, said in as few characters as will do; a task for
    /// the whole day has a day and no time.
    static func due(_ item: TodoItem, at now: Date) -> (text: String, late: Bool)? {
        guard let ms = item.due else { return nil }
        if item.allDay == true {
            let d = Date(timeIntervalSince1970: ms / 1000)
            let cal = Calendar.current
            let late = cal.startOfDay(for: d) < cal.startOfDay(for: now)
            if cal.isDate(d, inSameDayAs: now) { return (WL.t("Today"), false) }
            return (CalStore.format(d, "EEE d"), late)
        }
        return TodoLook.due(ms, at: now)
    }

    static func heading(_ words: String, size: CGFloat) -> some View {
        (Text(words).foregroundColor(ink) + Text(".").foregroundColor(rust))
            .font(serif(size).weight(.bold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
    }

    /// The colour of a thing on the calendar: its calendar's, or its list's.
    static func tint(_ it: CalItem) -> Color { CalStore.tint(it.col ?? it.tint) }
}

extension View {
    /// The paper on the home screen, nothing of our own on the lock screen
    /// (see TodoWidgetView.body for why every family needs one at all).
    @ViewBuilder func flexBackground(_ family: WidgetFamily) -> some View {
        if FlexLook.isLock(family) {
            containerBackground(for: .widget) { Color.clear }
        } else {
            containerBackground(for: .widget) { paper }
        }
    }
}

/// The circle beside a task: hollow in its list's colour (rust once it is
/// late), filled with a tick once ticked, a dashed ring for a scheduled
/// task, which is ticked step by step in the app.
struct TickMark: View {
    let row: FlexRow
    let late: Bool
    var size: CGFloat = 14

    var body: some View {
        ZStack {
            if row.done || row.ticked {
                Circle().fill(row.done ? inkSoft : row.tint)
                Image(systemName: "checkmark")
                    .font(.system(size: size * 0.55, weight: .heavy))
                    .foregroundColor(paper)
            } else if row.listId == "runs" || row.item.id == nil {
                Circle().strokeBorder(row.tint, style: StrokeStyle(lineWidth: 1.3, dash: [2, 2]))
            } else {
                Circle().strokeBorder(late ? rust : row.tint, lineWidth: 1.5)
            }
        }
        .frame(width: size, height: size)
        .widgetAccentable()
    }
}

/// One task on the home screen: the circle (a button that ticks it), the
/// title, and when it is due. The title is a link into the app.
struct FlexTaskRow: View {
    let row: FlexRow
    let now: Date
    var showTime: Bool = true
    var size: CGFloat = 13
    /// 1.9: two lines, so a title is read in full rather than guessed at
    /// from its first two words.
    var lines: Int = 2
    /// In a narrow column (the small size, two columns side by side) the
    /// time goes under the title, which then has the column's whole width.
    var stacked: Bool = false
    /// Links and buttons work everywhere but the small size, where the whole
    /// widget is one tap.
    var interactive: Bool = true

    var body: some View {
        let due = row.done ? nil : FlexLook.due(row.item, at: now)
        let late = !row.ticked && (due?.late ?? false)
        let faded = row.done || row.ticked
        HStack(alignment: .top, spacing: 6) {
            circle(late: late)
                .padding(.top, max(0, (size * 1.2 - 14) / 2))
            title(due: due, late: late, faded: faded)
        }
    }

    @ViewBuilder private func circle(late: Bool) -> some View {
        if row.tickable, let id = row.item.id {
            // Ticked from the small size too: a button is allowed there,
            // only links are not.
            Button(intent: TickTaskIntent(list: row.listId, task: id)) {
                TickMark(row: row, late: late)
                    .padding(3).contentShape(Rectangle()).padding(-3)
            }
            .buttonStyle(.plain)
        } else {
            TickMark(row: row, late: late)
        }
    }

    @ViewBuilder private func name(_ faded: Bool) -> some View {
        Text(row.item.text)
            .font(.system(size: size, weight: .medium))
            .foregroundColor(faded ? inkSoft : ink)
            .strikethrough(faded, color: inkSoft)
            .lineLimit(lines)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private func words(due: (text: String, late: Bool)?, late: Bool, faded: Bool) -> some View {
        if stacked {
            VStack(alignment: .leading, spacing: 0) {
                name(faded)
                if showTime, let due = due {
                    Text(due.text)
                        .font(.system(size: size - 2.5, weight: .semibold))
                        .foregroundColor(late ? rust : inkSoft)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                name(faded)
                Spacer(minLength: 0)
                if showTime, let due = due {
                    Text(due.text)
                        .font(.system(size: size - 2, weight: .semibold))
                        .foregroundColor(late ? rust : inkSoft)
                        .lineLimit(1)
                        .fixedSize()
                }
            }
        }
    }

    @ViewBuilder private func title(due: (text: String, late: Bool)?, late: Bool, faded: Bool) -> some View {
        let words = words(due: due, late: late, faded: faded)
        if interactive, let id = row.item.id {
            Link(destination: FlexLink.task(row.listId, id)) { words }
        } else {
            words
        }
    }
}

/// "+3 more", under a run of tasks.
struct MoreLine: View {
    let n: Int
    var body: some View {
        Text(WL.f("+{n} more", ["n": "\(n)"]))
            .font(.system(size: 11, weight: .medium)).foregroundColor(inkSoft)
            .padding(.leading, 20)
    }
}

/// One thing on the calendar, on the home screen: a bar in its colour, the
/// time from start to end, the title.
struct FlexCalRow: View {
    let item: CalItem
    let now: Date
    var size: CGFloat = 12.5
    var lines: Int = 2
    var dayPrefix: String? = nil

    var body: some View {
        let live = item.isNow(at: now)
        HStack(alignment: .top, spacing: 6) {
            RoundedRectangle(cornerRadius: 1.5)
                .fill(live ? rust : FlexLook.tint(item))
                .frame(width: 3)
                .widgetAccentable()
            VStack(alignment: .leading, spacing: 0) {
                Text((dayPrefix.map { $0 + " " } ?? "") + CalStore.span(item, at: now, compact: true))
                    .font(.system(size: size - 2.5, weight: .semibold))
                    .foregroundColor(live ? rust : inkSoft)
                    .lineLimit(1)
                Text(item.text)
                    .font(.system(size: size, weight: .medium))
                    .foregroundColor(ink)
                    .lineLimit(lines)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

// ── the tasks part, shared by Lists and by Lists + Calendar ───────────────

/// The rows that fit, in one or two columns, with "+n more" for the rest.
///
/// 1.9: every title may take two lines. The arrangements are tried from the
/// most rows down and the first that fits is drawn, so a long title costs a
/// row further down rather than its own last words (Ahmed, 21 Dec 2026:
/// "the user can see what is the event or reminder about not just the 1st 2
/// words"). Only when not even one row fits on two lines is it held to one.
struct TaskRun: View {
    let pick: TaskPick
    let now: Date
    let family: WidgetFamily
    var showTime: Bool = true
    var columns: Int = 1
    var rowH: CGFloat = 21
    var size: CGFloat = 13

    var body: some View {
        GeometryReader { geo in
            let rows = pick.rows
            let fit = max(1, Int(geo.size.height / rowH))
            let cols = rows.count > fit ? columns : 1
            let stacked = cols > 1 || family == .systemSmall
            let most = max(1, min(rows.count, fit * cols))
            ViewThatFits(in: .vertical) {
                ForEach(Array(stride(from: most, through: 1, by: -1)), id: \.self) { k in
                    grid(rows, k, cols: k > 1 ? cols : 1, stacked: stacked, lines: 2)
                }
                grid(rows, 1, cols: 1, stacked: stacked, lines: 1)
            }
        }
    }

    private func grid(_ rows: [FlexRow], _ k: Int, cols: Int, stacked: Bool, lines: Int) -> some View {
        let hidden = rows.count - k
        let per = Int((Double(k + (hidden > 0 ? 1 : 0)) / Double(cols)).rounded(.up))
        let shown = Array(rows.prefix(k))
        return HStack(alignment: .top, spacing: 12) {
            ForEach(0..<cols, id: \.self) { c in
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(shown.dropFirst(c * per).prefix(per).enumerated()), id: \.offset) { _, r in
                        FlexTaskRow(row: r, now: now, showTime: showTime, size: size, lines: lines,
                                    stacked: stacked, interactive: family != .systemSmall)
                            .frame(minHeight: rowH - 4, alignment: .center)
                    }
                    if hidden > 0 && c == cols - 1 {
                        MoreLine(n: hidden)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

/// By list: a heading per list in its colour, its tasks under it, the room
/// dealt out one row to each list in turn so none is a bare heading.
struct TaskBlocks: View {
    let pick: TaskPick
    let now: Date
    let family: WidgetFamily
    var showTime: Bool = true
    var rowH: CGFloat = 21
    var headH: CGFloat = 17
    var gap: CGFloat = 6
    var size: CGFloat = 13

    var body: some View {
        GeometryReader { geo in
            let blocks = pick.blocks
            let k = family == .systemSmall ? blocks.count
                : CalStore.split(blocks.map { $0.rows.count }, head: headH, line: rowH, gap: gap)
            let narrow = k < blocks.count || family == .systemSmall
            HStack(alignment: .top, spacing: 12) {
                column(Array(blocks.prefix(k)), height: geo.size.height, stacked: narrow)
                if k < blocks.count {
                    column(Array(blocks.dropFirst(k)), height: geo.size.height, stacked: narrow)
                }
            }
        }
    }

    /// 1.9: the rows there is room for, fewest words lost: the titles on two
    /// lines with one row fewer at a time, and only at the end one line each.
    private func column(_ blocks: [FlexBlock], height: CGFloat, stacked: Bool) -> some View {
        let fixed = CGFloat(blocks.count) * headH + CGFloat(max(0, blocks.count - 1)) * gap
        let budget = max(0, Int((height - fixed) / rowH))
        let counts = blocks.map { $0.rows.count }
        let least = max(1, min(blocks.count, budget))
        return ViewThatFits(in: .vertical) {
            ForEach(Array(stride(from: budget, through: least, by: -1)), id: \.self) { b in
                stack(blocks, take: CalStore.share(counts, budget: b), stacked: stacked, lines: 2)
            }
            stack(blocks, take: CalStore.share(counts, budget: budget), stacked: false, lines: 1)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func stack(_ blocks: [FlexBlock], take: [Int], stacked: Bool, lines: Int) -> some View {
        VStack(alignment: .leading, spacing: gap) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { i, b in
                VStack(alignment: .leading, spacing: 0) {
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text(b.list.title)
                            .font(.system(size: size - 1, weight: .bold))
                            .foregroundColor(b.tint)
                            .lineLimit(1)
                            .widgetAccentable()
                        if b.list.shared == true {
                            Image(systemName: "person.2.fill").font(.system(size: 8)).foregroundColor(inkSoft)
                        }
                        Text("\(b.total)").font(.system(size: size - 2.5)).foregroundColor(inkSoft)
                        Spacer(minLength: 2)
                        let more = b.rows.count - take[i]
                        if more > 0 {
                            Text(WL.f("+{n} more", ["n": "\(more)"]))
                                .font(.system(size: 9)).foregroundColor(inkSoft).fixedSize()
                        }
                    }
                    .frame(height: headH)
                    VStack(alignment: .leading, spacing: 3) {
                        ForEach(Array(b.rows.prefix(take[i]).enumerated()), id: \.offset) { _, r in
                            FlexTaskRow(row: r, now: now, showTime: showTime, size: size, lines: lines,
                                        stacked: stacked, interactive: family != .systemSmall)
                                .frame(minHeight: rowH - 4, alignment: .center)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

/// What to say when nothing matches.
func nothingLine(_ show: TaskFilter) -> String {
    switch show {
    case .open, .noDate: return WL.t("Nothing open.")
    case .today: return WL.t("Nothing due today.")
    case .lateAndToday: return WL.t("Nothing late or due today.")
    case .upcoming: return WL.t("Nothing coming up.")
    }
}

/// "2 late · 3 today", or how many are open.
struct TaskCounts: View {
    let pick: TaskPick
    let small: Bool
    var body: some View {
        HStack(spacing: 3) {
            if pick.late > 0 {
                Text(WL.f("{n} late", ["n": "\(pick.late)"]))
                    .font(.system(size: 10, weight: .semibold)).foregroundColor(rust)
            }
            if pick.today > 0 && !(small && pick.late > 0) {
                Text((pick.late > 0 ? "· " : "") + WL.f("{n} today", ["n": "\(pick.today)"]))
                    .font(.system(size: 10)).foregroundColor(inkSoft)
            }
            if pick.late == 0 && pick.today == 0 && pick.open > 0 {
                Text(WL.f("{n} open", ["n": "\(pick.open)"])).font(.system(size: 10)).foregroundColor(inkSoft)
            }
        }
        .lineLimit(1)
    }
}

/// The + that opens the add box: the first list chosen that can take a task.
struct AddButton: View {
    let pick: TaskPick
    var body: some View {
        let target = pick.lists.first { $0.sched != true }?.id ?? "personal"
        Link(destination: FlexLink.add(target)) {
            Image(systemName: "plus.circle.fill")
                .font(.system(size: 17, weight: .semibold))
                .foregroundColor(rust)
                .widgetAccentable()
        }
    }
}

// ── the lock screen, for tasks ────────────────────────────────────────────

struct LockTasks: View {
    let pick: TaskPick
    let title: String
    let now: Date
    let family: WidgetFamily
    var showTime: Bool = true

    private var open: [FlexRow] { pick.rows.filter { !$0.ticked && !$0.done } }

    var body: some View {
        switch family {
        case .accessoryInline:
            if let first = open.first {
                Text(WL.f("{n} to do · {t}", ["n": "\(pick.open)", "t": first.item.text]))
            } else {
                Text(WL.t("Nothing to do"))
            }
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text("\(pick.open)")
                        .font(.system(size: 22, weight: .bold, design: .rounded))
                    Text(pick.late > 0 ? WL.f("{n} late", ["n": "\(pick.late)"]) : WL.t("to do"))
                        .font(.system(size: 9)).lineLimit(1).minimumScaleFactor(0.7)
                }
            }
        default:
            VStack(alignment: .leading, spacing: 1) {
                (Text(title.uppercased()) + Text("  \(pick.open)"))
                    .font(.system(size: 10, weight: .bold))
                    .lineLimit(1)
                    .widgetAccentable()
                if open.isEmpty {
                    Text(WL.t("Nothing open")).font(.system(size: 12, weight: .semibold))
                } else {
                    // 1.9: whole titles first; a third row only if the
                    // first two still fit whole beside it.
                    ViewThatFits(in: .vertical) {
                        rows(3, lines: 2)
                        rows(2, lines: 2)
                        rows(1, lines: 3)
                        rows(2, lines: 1)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private func rows(_ n: Int, lines: Int) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(open.prefix(n).enumerated()), id: \.offset) { _, r in
                let due = showTime ? FlexLook.due(r.item, at: now) : nil
                (Text(due.map { $0.text + "\u{2002}" } ?? "")
                    .font(.system(size: 10.5, weight: .heavy).width(.condensed))
                 + Text(r.item.text)
                    .font(.system(size: 12, weight: .semibold).width(.condensed)))
                    .lineLimit(lines)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

// ══ 1. Lists ══════════════════════════════════════════════════════════════

struct FlexListsView: View {
    let data: FlexData
    let choice: ListsChoice
    let family: WidgetFamily
    let now: Date

    var body: some View {
        let pick = TaskPick(data, lists: choice.lists, show: choice.show, order: choice.order,
                            showDone: choice.showDone, now: now)
        let title = pick.title(choice.lists)
        Group {
            if FlexLook.isLock(family) {
                LockTasks(pick: pick, title: title, now: now, family: family, showTime: choice.showTime)
            } else if !data.loaded {
                VStack(alignment: .leading, spacing: 7) {
                    FlexLook.heading(WL.t("To do"), size: 16)
                    Text(WL.t("Open Do. once to bring your lists in."))
                        .font(serif(14).italic()).foregroundColor(inkSoft)
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                home(pick, title: title)
            }
        }
        .widgetURL(pick.lists.count == 1 ? FlexLink.list(pick.lists[0].id) : FlexLink.today)
        .environment(\.layoutDirection, WL.layoutDirection)
    }

    private func home(_ pick: TaskPick, title: String) -> some View {
        let small = family == .systemSmall
        let wide = family == .systemMedium || family == .systemExtraLarge
        let rowH: CGFloat = small ? 19.5 : (family == .systemMedium ? 20.5 : 22)
        let size: CGFloat = small ? 12.5 : (family == .systemMedium ? 13 : 14)
        return VStack(alignment: .leading, spacing: small ? 5 : 7) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                FlexLook.heading(title, size: small ? 15 : 16.5)
                Spacer(minLength: 4)
                TaskCounts(pick: pick, small: small)
                if !small { AddButton(pick: pick).alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 } }
            }
            if pick.rows.isEmpty {
                Text(nothingLine(choice.show)).font(serif(14).italic()).foregroundColor(inkSoft)
                Spacer(minLength: 0)
            } else if pick.byList && !small {
                TaskBlocks(pick: pick, now: now, family: family, showTime: choice.showTime,
                           rowH: rowH, size: size)
            } else {
                TaskRun(pick: pick, now: now, family: family, showTime: choice.showTime,
                        columns: wide ? 2 : 1, rowH: rowH, size: size)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

// ══ 2. Calendar ═══════════════════════════════════════════════════════════

struct FlexCalendarView: View {
    let data: FlexData
    let choice: CalChoice
    let family: WidgetFamily
    let now: Date

    var body: some View {
        let entry = CalPick.entry(data, show: choice.show, calendars: choice.calendars,
                                  lists: choice.lists, now: now)
        Group {
            switch choice.view {
            case .today:
                CalTodayView(entry: entry, familyOverride: family)
            case .week:
                if family == .accessoryCircular {
                    WeekMini(entry: entry, family: family).flexBackground(family)
                } else if family == .systemSmall {
                    WeekAhead(entry: entry, family: family).flexBackground(family)
                } else {
                    CalWeekView(entry: entry, familyOverride: family == .systemExtraLarge ? .systemLarge : family)
                }
            case .nextDays:
                if family == .systemLarge || family == .systemExtraLarge {
                    CalAgendaView(entry: entry)
                } else {
                    NextDays(entry: entry, family: family).flexBackground(family)
                }
            case .upNext:
                UpNext(entry: entry, family: family).flexBackground(family)
            case .month:
                MonthGlance(entry: entry, family: family,
                            dots: CalPick.ahead(data, show: choice.show, calendars: choice.calendars,
                                                lists: choice.lists))
                    .flexBackground(family)
            }
        }
        .widgetURL(FlexLink.calendar)
    }
}

/// The days from today, each with what is still to come in it.
private func comingDays(_ entry: CalEntry) -> [(day: CalDay, items: [CalItem])] {
    let cal = Calendar.current
    return CalStore.week(entry).map { d in
        (d, cal.isDate(d.date, inSameDayAs: entry.date) ? CalStore.left(d.items, at: entry.date) : d.items)
    }
}

private func dayName(_ d: Date, now: Date) -> String {
    let cal = Calendar.current
    if cal.isDate(d, inSameDayAs: now) { return WL.t("Today") }
    if let t = cal.date(byAdding: .day, value: 1, to: now), cal.isDate(d, inSameDayAs: t) { return WL.t("Tomorrow") }
    return CalStore.format(d, "EEE d")
}

// ── up next ──

struct UpNext: View {
    let entry: CalEntry
    let family: WidgetFamily
    private var now: Date { entry.date }

    /// What is happening or next today; failing that, tomorrow's first.
    private var plan: (head: String, items: [CalItem], tomorrow: Bool) {
        if let left = entry.today, !left.isEmpty { return (WL.t("Up next"), left, false) }
        let cal = Calendar.current
        if let t = cal.date(byAdding: .day, value: 1, to: now), let items = CalStore.items(on: t, in: entry), !items.isEmpty {
            return (WL.t("Tomorrow"), items, true)
        }
        return (WL.t("Up next"), [], false)
    }

    private var quiet: String {
        if entry.today == nil { return WL.t("Open Do. to refresh") }
        return entry.hadAnything ? WL.t("Nothing left today") : WL.t("Nothing today")
    }

    var body: some View {
        let p = plan
        switch family {
        case .accessoryInline:
            if let n = p.items.first {
                Text((p.tomorrow ? WL.t("Tomorrow") + " " : "") + CalStore.span(n, at: now, compact: true) + " · " + n.text)
            } else {
                Text(quiet)
            }
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text("\((entry.today ?? []).count)")
                        .font(.system(size: 22, weight: .bold, design: .rounded))
                    Text(WL.t("left")).font(.system(size: 9))
                }
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                if let n = p.items.first {
                    Text(((n.isNow(at: now) ? WL.t("now") : p.head).uppercased()) + "  " + CalStore.span(n, at: now, compact: true))
                        .font(.system(size: 10, weight: .bold)).lineLimit(1).widgetAccentable()
                    Text(n.text).font(.system(size: 13, weight: .semibold).width(.condensed)).lineLimit(2)
                    if p.items.count > 1 {
                        Text(WL.f("then {span} · {t}", ["span": CalStore.span(p.items[1], at: now, compact: true), "t": p.items[1].text]))
                            .font(.system(size: 10)).lineLimit(1).opacity(0.75)
                    }
                } else {
                    Text(WL.t("CLEAR")).font(.system(size: 10, weight: .bold)).widgetAccentable()
                    Text(quiet).font(.system(size: 13, weight: .semibold))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        case .systemSmall:
            VStack(alignment: .leading, spacing: 4) {
                FlexLook.heading(p.head, size: 15)
                if let n = p.items.first {
                    big(n, size: 16, lines: 4)
                    Spacer(minLength: 0)
                    if p.items.count > 1 {
                        ViewThatFits(in: .vertical) {
                            FlexCalRow(item: p.items[1], now: now, size: 11.5, lines: 2)
                            FlexCalRow(item: p.items[1], now: now, size: 11.5, lines: 1)
                        }
                    }
                } else {
                    Text(quiet + (WL.code == "en" ? "." : "")).font(serif(14).italic()).foregroundColor(inkSoft)
                    Spacer(minLength: 0)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        default:
            home(p)
        }
    }

    /// The next thing, given the room: its time, its title in the serif.
    private func big(_ n: CalItem, size: CGFloat, lines: Int) -> some View {
        let live = n.isNow(at: now)
        return HStack(alignment: .top, spacing: 7) {
            RoundedRectangle(cornerRadius: 2)
                .fill(live ? rust : FlexLook.tint(n))
                .frame(width: 4)
                .widgetAccentable()
            VStack(alignment: .leading, spacing: 2) {
                Text(CalStore.span(n, at: now))
                    .font(.system(size: size - 5, weight: .bold))
                    .foregroundColor(live ? rust : inkSoft)
                Text(n.text)
                    .font(serif(size).weight(.semibold))
                    .foregroundColor(ink)
                    .lineLimit(lines)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func home(_ p: (head: String, items: [CalItem], tomorrow: Bool)) -> some View {
        let large = family == .systemLarge || family == .systemExtraLarge
        let rest = Array(p.items.dropFirst())
        let cal = Calendar.current
        let tomorrowItems: [CalItem] = {
            guard !p.tomorrow, let t = cal.date(byAdding: .day, value: 1, to: now) else { return [] }
            return CalStore.items(on: t, in: entry) ?? []
        }()
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                FlexLook.heading(p.head, size: 16.5)
                Spacer()
                if entry.aged || entry.today == nil {
                    Text(WL.t("open to refresh")).font(.system(size: 9)).foregroundColor(rust)
                } else if !p.tomorrow {
                    Text(WL.f("{n} left", ["n": "\((entry.today ?? []).count)"])).font(.system(size: 10)).foregroundColor(inkSoft)
                }
            }
            if let n = p.items.first {
                if large {
                    big(n, size: 21, lines: 2)
                    Rectangle().fill(inkSoft.opacity(0.25)).frame(height: 0.5)
                    let laterHead = p.tomorrow ? WL.t("Later") : WL.t("Later today")
                    ViewThatFits(in: .vertical) {
                        ForEach(Array(stride(from: min(5, rest.count), through: 0, by: -1)), id: \.self) { k in
                            VStack(alignment: .leading, spacing: 8) {
                                section(laterHead, Array(rest.prefix(k)))
                                if !tomorrowItems.isEmpty && k == rest.count {
                                    section(WL.t("Tomorrow"), Array(tomorrowItems.prefix(2)))
                                }
                            }
                        }
                    }
                    Spacer(minLength: 0)
                } else {
                    HStack(alignment: .top, spacing: 12) {
                        big(n, size: 17, lines: 4)
                            .frame(maxWidth: .infinity, alignment: .topLeading)
                        let more = rest.isEmpty ? tomorrowItems : rest
                        Group {
                            if more.isEmpty {
                                Text(WL.t("Nothing after that")).font(serif(12).italic()).foregroundColor(inkSoft)
                            } else {
                                ViewThatFits(in: .vertical) {
                                    ForEach(Array(stride(from: min(3, more.count), through: 1, by: -1)), id: \.self) { k in
                                        VStack(alignment: .leading, spacing: 5) {
                                            ForEach(Array(more.prefix(k).enumerated()), id: \.offset) { _, it in
                                                FlexCalRow(item: it, now: now, size: 12,
                                                           dayPrefix: rest.isEmpty ? WL.t("Tomorrow") : nil)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    }
                    Spacer(minLength: 0)
                }
            } else {
                Text(quiet + (WL.code == "en" ? "." : "")).font(serif(14).italic()).foregroundColor(inkSoft)
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder private func section(_ head: String, _ items: [CalItem]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 5) {
                Text(head.uppercased()).font(.system(size: 9, weight: .bold)).foregroundColor(inkSoft)
                ForEach(Array(items.enumerated()), id: \.offset) { _, it in
                    FlexCalRow(item: it, now: now, size: 13)
                }
            }
        }
    }
}

// ── the next seven days, written out (the large sizes use CalAgendaView) ──

struct NextDays: View {
    let entry: CalEntry
    let family: WidgetFamily
    private var now: Date { entry.date }

    var body: some View {
        let days = comingDays(entry).filter { !$0.items.isEmpty }
        let flat = days.flatMap { d in d.items.map { (day: d.day, item: $0) } }
        switch family {
        case .accessoryInline:
            if let f = flat.first {
                Text(dayWord(f.day.date) + CalStore.span(f.item, at: now, compact: true) + " · " + f.item.text)
            } else {
                Text(WL.t("A clear week"))
            }
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text("\(flat.count)").font(.system(size: 20, weight: .bold, design: .rounded))
                    Text(WL.t("7 days")).font(.system(size: 9))
                }
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 0) {
                if flat.isEmpty {
                    Text(WL.t("A clear week")).font(.system(size: 13, weight: .semibold))
                }
                ViewThatFits(in: .vertical) {
                    lockLines(flat, 3, lines: 2)
                    lockLines(flat, 2, lines: 2)
                    lockLines(flat, 1, lines: 3)
                    lockLines(flat, 3, lines: 1)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        default:
            VStack(alignment: .leading, spacing: 6) {
                FlexLook.heading(WL.t("Next 7 days"), size: family == .systemSmall ? 15 : 16.5)
                if days.isEmpty {
                    Text(WL.t("A clear week") + (WL.code == "en" ? "." : "")).font(serif(14).italic()).foregroundColor(inkSoft)
                    Spacer(minLength: 0)
                } else if family == .systemSmall {
                    fitted(days)
                } else {
                    let k = CalStore.split(days.map { $0.items.count }, head: 15, line: 16, gap: 5)
                    HStack(alignment: .top, spacing: 12) {
                        fitted(Array(days.prefix(max(1, k))))
                        if k < days.count { fitted(Array(days.dropFirst(k))) }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    /// The day in front of a time, except for today's own.
    private func dayWord(_ d: Date) -> String {
        Calendar.current.isDate(d, inSameDayAs: now) ? "" : dayName(d, now: now) + " "
    }

    private func lockLines(_ flat: [(day: CalDay, item: CalItem)], _ n: Int, lines: Int) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(flat.prefix(n).enumerated()), id: \.offset) { _, f in
                (Text(dayWord(f.day.date) + CalStore.span(f.item, at: now, compact: true) + "\u{2002}")
                    .font(.system(size: 10, weight: .heavy).width(.condensed))
                 + Text(f.item.text).font(.system(size: 11.5, weight: .semibold).width(.condensed)))
                    .lineLimit(lines)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// 1.9: the most things that fit with every title whole (two lines
    /// each), one fewer at a time; the days left out are counted.
    private func fitted(_ days: [(day: CalDay, items: [CalItem])]) -> some View {
        let counts = days.map { $0.items.count }
        let most = min(counts.reduce(0, +), 10)
        let least = min(days.count, most)
        return ViewThatFits(in: .vertical) {
            // down to a single thing: later days fold into "+n more"
            ForEach(Array(stride(from: most, through: 1, by: -1)), id: \.self) { b in
                column(days, take: CalStore.share(counts, budget: b), lines: 2)
            }
            column(days, take: CalStore.share(counts, budget: max(1, least)), lines: 1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func column(_ days: [(day: CalDay, items: [CalItem])], take: [Int], lines: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                if take[i] > 0 {
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 4) {
                            Text(dayName(d.day.date, now: now))
                                .font(.system(size: 11, weight: .bold))
                                .foregroundColor(Calendar.current.isDate(d.day.date, inSameDayAs: now) ? rust : ink)
                            Spacer(minLength: 2)
                            if d.items.count > take[i] {
                                Text("+\(d.items.count - take[i])").font(.system(size: 10, weight: .medium)).foregroundColor(inkSoft)
                            }
                        }
                        // the time and the title as one run of text, so a
                        // title that wraps comes back under the time and
                        // has the column's whole width
                        ForEach(Array(d.items.prefix(take[i]).enumerated()), id: \.offset) { _, it in
                            HStack(alignment: .top, spacing: 4) {
                                RoundedRectangle(cornerRadius: 1).fill(FlexLook.tint(it)).frame(width: 2.5)
                                    .padding(.vertical, 1.5)
                                    .widgetAccentable()
                                (Text(CalStore.span(it, at: now, compact: true) + "\u{2002}")
                                    .font(.system(size: 9.5, weight: .semibold)).foregroundColor(inkSoft)
                                 + Text(it.text)
                                    .font(.system(size: 12, weight: .medium)).foregroundColor(ink))
                                    .lineLimit(lines)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
                    let later = zip(days, take).filter { $0.1 == 0 }.reduce(0) { $0 + $1.0.items.count }
            if later > 0 {
                Text(WL.f("+{n} more", ["n": "\(later)"])).font(.system(size: 10, weight: .medium)).foregroundColor(inkSoft)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

// ── the week ahead (1.9) ──
//
// Ahmed, 21 Dec 2026: "Remove the widgets with barcharts and lets replace it
// with a better more usable widget". Bars said how busy a day was and not
// with what. In their place: the seven days as a strip, as at the top of the
// calendar in the app (today in rust, a dot in its colour for each thing
// on a day, up to three), each day a tap into the calendar on that day; and
// under it what is next, the titles whole, as many as fit.

struct WeekStrip: View {
    let days: [CalDay]
    let now: Date
    var compact: Bool = false
    var links: Bool = true

    var body: some View {
        HStack(spacing: 0) {
            ForEach(days, id: \.at) { d in
                if links {
                    Link(destination: FlexLink.day(d.date)) { cell(d) }
                } else {
                    cell(d)
                }
            }
        }
    }

    private func cell(_ d: CalDay) -> some View {
        let today = Calendar.current.isDate(d.date, inSameDayAs: now)
        let tints = Array(d.items.prefix(3)).map { FlexLook.tint($0) }
        let size: CGFloat = compact ? 19 : 26
        return VStack(spacing: compact ? 1.5 : 3) {
            Text(CalStore.format(d.date, "EEEEE"))
                .font(.system(size: compact ? 8.5 : 9.5, weight: .semibold))
                .foregroundColor(today ? rust : inkSoft)
            Text(CalStore.format(d.date, "d"))
                .font(.system(size: compact ? 12 : 15, weight: today ? .bold : .semibold))
                .foregroundColor(today ? .white : ink)
                .frame(width: size, height: size)
                .background(Circle().fill(today ? rust : Color.clear).widgetAccentable())
            HStack(spacing: 2) {
                ForEach(Array(tints.enumerated()), id: \.offset) { _, c in
                    Circle().fill(c).frame(width: compact ? 3.5 : 4.5, height: compact ? 3.5 : 4.5)
                }
            }
            .frame(height: compact ? 4 : 5)
        }
        .frame(maxWidth: .infinity)
        .contentShape(Rectangle())
    }
}

struct WeekAhead: View {
    let entry: CalEntry
    let family: WidgetFamily
    private var now: Date { entry.date }

    var body: some View {
        let days = CalStore.week(entry)
        let coming = comingDays(entry).filter { !$0.items.isEmpty }
        let flat = coming.flatMap { d in d.items.map { (day: d.day, item: $0) } }
        let small = family == .systemSmall
        let large = family == .systemLarge || family == .systemExtraLarge
        VStack(alignment: .leading, spacing: small ? 6 : 9) {
            HStack(alignment: .firstTextBaseline) {
                FlexLook.heading(WL.t("This week"), size: small ? 15 : 16.5)
                Spacer(minLength: 4)
                if entry.aged || days.isEmpty {
                    Text(WL.t("open to refresh")).font(.system(size: 9.5)).foregroundColor(rust)
                } else if !small {
                    let total = days.reduce(0) { $0 + $1.count }
                    Text(total == 0 ? WL.t("A clear week") : WL.f("{n} this week", ["n": "\(total)"]))
                        .font(.system(size: 10.5, weight: .medium)).foregroundColor(inkSoft)
                }
            }
            if days.isEmpty {
                Text(WL.t("Open Do. to bring the week in.")).font(serif(14).italic()).foregroundColor(inkSoft)
            } else {
                WeekStrip(days: days, now: now, compact: small, links: !small)
                Rectangle().fill(inkSoft.opacity(0.22)).frame(height: 0.5)
                if flat.isEmpty {
                    Text(WL.t("A clear week") + (WL.code == "en" ? "." : "")).font(serif(14).italic()).foregroundColor(inkSoft)
                } else {
                    ViewThatFits(in: .vertical) {
                        ForEach(Array(stride(from: min(flat.count, large ? 12 : (small ? 1 : 4)), through: 1, by: -1)), id: \.self) { k in
                            if large { grouped(flat, k) } else { rows(flat, k) }
                        }
                        rows(flat, 1, lines: 1)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func prefix(_ d: CalDay) -> String? {
        Calendar.current.isDate(d.date, inSameDayAs: now) ? nil : dayName(d.date, now: now)
    }

    private func more(_ n: Int) -> some View {
        Text(WL.f("+{n} more", ["n": "\(n)"])).font(.system(size: 11, weight: .medium)).foregroundColor(inkSoft)
    }

    /// Medium: the next things in two columns, each with its day in front.
    /// Small: the next one alone; the dots in the strip say what else.
    @ViewBuilder private func rows(_ flat: [(day: CalDay, item: CalItem)], _ k: Int, lines: Int = 2) -> some View {
        if family == .systemSmall {
            if let f = flat.first {
                FlexCalRow(item: f.item, now: now, size: 12, lines: lines, dayPrefix: prefix(f.day))
            }
        } else {
            let shown = Array(flat.prefix(k))
            let per = (shown.count + 1) / 2
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .top, spacing: 12) {
                    ForEach(0..<2, id: \.self) { c in
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(Array(shown.dropFirst(c * per).prefix(per).enumerated()), id: \.offset) { _, f in
                                FlexCalRow(item: f.item, now: now, size: 12.5, lines: lines, dayPrefix: prefix(f.day))
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                }
                if flat.count > k { more(flat.count - k) }
            }
        }
    }

    /// Large: the same, under a heading for each day.
    private func grouped(_ flat: [(day: CalDay, item: CalItem)], _ k: Int) -> some View {
        let shown = Array(flat.prefix(k))
        var groups: [(day: CalDay, items: [CalItem])] = []
        for f in shown {
            if let last = groups.last, last.day.at == f.day.at { groups[groups.count - 1].items.append(f.item) }
            else { groups.append((f.day, [f.item])) }
        }
        return VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(groups.enumerated()), id: \.offset) { _, g in
                VStack(alignment: .leading, spacing: 5) {
                    Text(dayName(g.day.date, now: now))
                        .font(.system(size: 11.5, weight: .bold))
                        .foregroundColor(Calendar.current.isDate(g.day.date, inSameDayAs: now) ? rust : ink)
                    ForEach(Array(g.items.enumerated()), id: \.offset) { _, it in
                        FlexCalRow(item: it, now: now, size: 13)
                    }
                }
            }
            if flat.count > k { more(flat.count - k) }
        }
    }
}

// ── the week, for the round lock screen one ──

struct WeekMini: View {
    let entry: CalEntry
    let family: WidgetFamily

    var body: some View {
        let days = CalStore.week(entry)
        let total = days.reduce(0) { $0 + $1.count }
        if family == .accessoryCircular {
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text("\(total)").font(.system(size: 20, weight: .bold, design: .rounded))
                    Text(WL.t("this week")).font(.system(size: 8)).lineLimit(1).minimumScaleFactor(0.7)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                FlexLook.heading(WL.t("This week"), size: 15)
                HStack(alignment: .bottom, spacing: 4) {
                    ForEach(days, id: \.at) { d in
                        let today = Calendar.current.isDate(d.date, inSameDayAs: entry.date)
                        VStack(spacing: 3) {
                            Spacer(minLength: 0)
                            Text("\(d.count)").font(.system(size: 9, weight: .bold))
                                .foregroundColor(today ? rust : inkSoft)
                            RoundedRectangle(cornerRadius: 2)
                                .fill(today ? rust : CalStore.tint("teal").opacity(0.55))
                                .frame(height: max(3, min(CGFloat(d.count) * 8, 60)))
                                .widgetAccentable()
                            Text(CalStore.format(d.date, "EEEEE"))
                                .font(.system(size: 9, weight: .bold))
                                .foregroundColor(today ? rust : inkSoft)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                .frame(maxHeight: .infinity)
            }
        }
    }
}

// ── the month ──

struct MonthGlance: View {
    let entry: CalEntry
    let family: WidgetFamily
    /// Each coming day's colours, from the chosen calendars and lists.
    let dots: [Date: [String]]
    private var now: Date { entry.date }

    var body: some View {
        switch family {
        case .accessoryInline:
            let n = CalStore.week(entry).reduce(0) { $0 + $1.count }
            Text(CalStore.format(now, "EEE d MMM") + " · " + (n == 0 ? WL.t("A clear week") : WL.f("{n} this week", ["n": "\(n)"])))
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: -1) {
                    Text(CalStore.format(now, "EEE").uppercased()).font(.system(size: 9, weight: .bold))
                    Text(CalStore.format(now, "d")).font(.system(size: 22, weight: .bold, design: .rounded))
                }
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(CalStore.format(now, "MMMM").uppercased()).font(.system(size: 10, weight: .bold)).widgetAccentable()
                HStack(spacing: 0) {
                    ForEach(weekDays, id: \.self) { d in
                        VStack(spacing: 1) {
                            Text(CalStore.format(d, "EEEEE")).font(.system(size: 8, weight: .bold)).opacity(0.7)
                            Text(CalStore.format(d, "d"))
                                .font(.system(size: 12, weight: Calendar.current.isDate(d, inSameDayAs: now) ? .heavy : .medium))
                            Circle().frame(width: 3.5, height: 3.5)
                                .opacity((dots[Calendar.current.startOfDay(for: d)] ?? []).isEmpty ? 0 : 1)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
            }
        case .systemSmall:
            VStack(alignment: .leading, spacing: 3) {
                FlexLook.heading(CalStore.format(now, "MMMM"), size: 14)
                grid(cell: 16, number: 9, dot: 2.5)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        case .systemMedium:
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    FlexLook.heading(CalStore.format(now, "MMMM"), size: 14)
                    grid(cell: 16, number: 9, dot: 2.5)
                }
                .frame(width: 150)
                next(4)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        case .systemExtraLarge:
            HStack(alignment: .top, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    FlexLook.heading(CalStore.format(now, "MMMM yyyy"), size: 17)
                    grid(cell: 38, number: 13, dot: 5)
                }
                .frame(maxWidth: .infinity)
                next(9)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        default:
            VStack(alignment: .leading, spacing: 8) {
                FlexLook.heading(CalStore.format(now, "MMMM yyyy"), size: 17)
                grid(cell: 30, number: 13, dot: 4.5)
                Rectangle().fill(inkSoft.opacity(0.25)).frame(height: 0.5)
                next(4)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private var weekDays: [Date] {
        let cal = WeekStart.calendar()
        let start = cal.dateInterval(of: .weekOfYear, for: now)?.start ?? cal.startOfDay(for: now)
        return (0..<7).compactMap { cal.date(byAdding: .day, value: $0, to: start) }
    }

    /// The month as weeks, each day as a date (nil before the first and after the last).
    private var weeks: [[Date?]] {
        let cal = WeekStart.calendar()
        guard let month = cal.dateInterval(of: .month, for: now),
              let count = cal.range(of: .day, in: .month, for: now)?.count else { return [] }
        let lead = (cal.component(.weekday, from: month.start) - cal.firstWeekday + 7) % 7
        var cells: [Date?] = Array(repeating: nil, count: lead)
        for i in 0..<count { cells.append(cal.date(byAdding: .day, value: i, to: month.start)) }
        while cells.count % 7 != 0 { cells.append(nil) }
        return stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0..<$0 + 7]) }
    }

    private func grid(cell: CGFloat, number: CGFloat, dot: CGFloat) -> some View {
        let cal = Calendar.current
        let today = cal.startOfDay(for: now)
        return VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(weekDays, id: \.self) { d in
                    Text(CalStore.format(d, "EEEEE"))
                        .font(.system(size: number - 2.5, weight: .bold)).foregroundColor(inkSoft)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(.bottom, 2)
            ForEach(Array(weeks.enumerated()), id: \.offset) { _, week in
                HStack(spacing: 0) {
                    ForEach(Array(week.enumerated()), id: \.offset) { _, day in
                        dayCell(day, today: today, number: number, dot: dot)
                            .frame(maxWidth: .infinity)
                            .frame(height: cell)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func dayCell(_ day: Date?, today: Date, number: CGFloat, dot: CGFloat) -> some View {
        if let d = day {
            let isToday = Calendar.current.isDate(d, inSameDayAs: today)
            let past = d < today
            let tints = dots[d] ?? []
            VStack(spacing: 1.5) {
                Text(CalStore.format(d, "d"))
                    .font(.system(size: number, weight: isToday ? .heavy : .medium))
                    .foregroundColor(isToday ? paper : (past ? inkSoft.opacity(0.6) : ink))
                    .frame(width: number * 1.9, height: number * 1.45)
                    .background(Circle().fill(isToday ? rust : Color.clear).widgetAccentable())
                HStack(spacing: 1.5) {
                    ForEach(Array(tints.prefix(3).enumerated()), id: \.offset) { _, t in
                        Circle().fill(CalStore.tint(t)).frame(width: dot, height: dot)
                    }
                }
                .frame(height: dot)
            }
        } else {
            Color.clear
        }
    }

    /// The next few things, under or beside the month.
    private func next(_ n: Int) -> some View {
        let flat = comingDays(entry).flatMap { d in d.items.map { (day: d.day, item: $0) } }
        return VStack(alignment: .leading, spacing: 5) {
            if flat.isEmpty {
                Text(WL.t("A clear week") + (WL.code == "en" ? "." : "")).font(serif(13).italic()).foregroundColor(inkSoft)
            }
            // 1.9: as many as fit with their titles whole
            ViewThatFits(in: .vertical) {
                ForEach(Array(stride(from: min(n, flat.count), through: 1, by: -1)), id: \.self) { k in
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(Array(flat.prefix(k).enumerated()), id: \.offset) { _, f in
                            FlexCalRow(item: f.item, now: now, size: 12,
                                       dayPrefix: Calendar.current.isDate(f.day.date, inSameDayAs: now) ? nil : dayName(f.day.date, now: now))
                        }
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

// ══ 3. Lists + Calendar ═══════════════════════════════════════════════════

struct FlexComboView: View {
    let data: FlexData
    let choice: ComboChoice
    let family: WidgetFamily
    let now: Date

    var body: some View {
        // The calendar part is the events; the tasks are on the list side,
        // so no task is shown twice.
        let entry = CalPick.entry(data, show: .events, calendars: choice.calendars, lists: [], now: now)
        let pick = TaskPick(data, lists: choice.lists, show: choice.show, order: .soonest,
                            showDone: false, now: now)
        let title = pick.title(choice.lists)
        let left = entry.today ?? []
        Group {
            switch family {
            case .accessoryInline:
                if let n = left.first {
                    Text(CalStore.span(n, at: now, compact: true) + " " + n.text + " · " + WL.f("{n} to do", ["n": "\(pick.open)"]))
                } else {
                    LockTasks(pick: pick, title: title, now: now, family: family, showTime: choice.showTime)
                }
            case .accessoryCircular:
                LockTasks(pick: pick, title: title, now: now, family: family, showTime: choice.showTime)
            case .accessoryRectangular:
                lock(left, pick)
            case .systemSmall:
                small(left, pick)
            case .systemMedium:
                medium(left, pick, title: title)
            case .systemExtraLarge:
                extraLarge(entry, pick, title: title)
            default:
                large(left, pick, title: title)
            }
        }
        .flexBackground(family)
        .widgetURL(FlexLink.today)
        .environment(\.layoutDirection, WL.layoutDirection)
    }

    private var quiet: String { WL.t("Nothing left today") }

    private func lock(_ left: [CalItem], _ pick: TaskPick) -> some View {
        let open = pick.rows.filter { !$0.ticked }
        // 1.9: the next thing whole, then as many tasks as fit whole
        return ViewThatFits(in: .vertical) {
            lockLines(left, open, tasks: 2, lines: 2)
            lockLines(left, open, tasks: 1, lines: 2)
            lockLines(left, open, tasks: 0, lines: 3)
            lockLines(left, open, tasks: 2, lines: 1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func lockLines(_ left: [CalItem], _ open: [FlexRow], tasks: Int, lines: Int) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if let n = left.first {
                (Text(CalStore.span(n, at: now, compact: true) + "\u{2002}").font(.system(size: 10, weight: .heavy).width(.condensed))
                 + Text(n.text).font(.system(size: 12, weight: .bold).width(.condensed)))
                    .lineLimit(lines).fixedSize(horizontal: false, vertical: true).widgetAccentable()
            } else {
                Text(quiet.uppercased()).font(.system(size: 10, weight: .bold)).lineLimit(1).widgetAccentable()
            }
            ForEach(Array(open.prefix(tasks).enumerated()), id: \.offset) { _, r in
                (Text("\u{25CB} ").font(.system(size: 10)) + Text(r.item.text).font(.system(size: 11.5, weight: .medium).width(.condensed)))
                    .lineLimit(lines).fixedSize(horizontal: false, vertical: true)
            }
            if open.isEmpty {
                Text(WL.t("Nothing open")).font(.system(size: 11.5, weight: .medium))
            }
        }
    }

    private func nextBlock(_ left: [CalItem], size: CGFloat) -> some View {
        Group {
            if let n = left.first {
                FlexCalRow(item: n, now: now, size: size, lines: 2)
            } else {
                Text(quiet + (WL.code == "en" ? "." : "")).font(serif(size).italic()).foregroundColor(inkSoft)
            }
        }
    }

    private func small(_ left: [CalItem], _ pick: TaskPick) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(WL.t("Up next").uppercased()).font(.system(size: 9, weight: .bold)).foregroundColor(rust)
            nextBlock(left, size: 12.5)
            Rectangle().fill(inkSoft.opacity(0.3)).frame(height: 0.5)
            if pick.rows.isEmpty {
                Text(nothingLine(choice.show)).font(serif(12).italic()).foregroundColor(inkSoft)
                Spacer(minLength: 0)
            } else {
                TaskRun(pick: pick, now: now, family: family, showTime: false, rowH: 19, size: 12.5)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func tasksSide(_ pick: TaskPick, title: String, columns: Int) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                FlexLook.heading(title, size: 15)
                Spacer(minLength: 2)
                TaskCounts(pick: pick, small: true)
                AddButton(pick: pick)
            }
            if pick.rows.isEmpty {
                Text(nothingLine(choice.show)).font(serif(13).italic()).foregroundColor(inkSoft)
                Spacer(minLength: 0)
            } else {
                TaskRun(pick: pick, now: now, family: family, showTime: choice.showTime,
                        columns: columns, rowH: 20.5, size: 13)
            }
        }
    }

    private func todaySide(_ left: [CalItem], rows: Int) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                FlexLook.heading(WL.t("Today"), size: 15)
                Spacer(minLength: 2)
                if !left.isEmpty {
                    Text(WL.f("{n} left", ["n": "\(left.count)"])).font(.system(size: 10)).foregroundColor(inkSoft)
                }
            }
            if left.isEmpty {
                Text(quiet + (WL.code == "en" ? "." : "")).font(serif(13).italic()).foregroundColor(inkSoft)
            } else {
                ViewThatFits(in: .vertical) {
                    ForEach(Array(stride(from: min(rows, left.count), through: 1, by: -1)), id: \.self) { k in
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(Array(left.prefix(k).enumerated()), id: \.offset) { _, it in
                                FlexCalRow(item: it, now: now, size: 12)
                            }
                            if left.count > k {
                                Text(WL.f("+{n} more", ["n": "\(left.count - k)"]))
                                    .font(.system(size: 11, weight: .medium)).foregroundColor(inkSoft)
                            }
                        }
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func medium(_ left: [CalItem], _ pick: TaskPick, title: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            todaySide(left, rows: 3)
                .frame(width: 140)
                .contentShape(Rectangle())
            Rectangle().fill(inkSoft.opacity(0.25)).frame(width: 0.5)
            tasksSide(pick, title: title, columns: 1)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private func large(_ left: [CalItem], _ pick: TaskPick, title: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                FlexLook.heading(WL.t("Today"), size: 16.5)
                Spacer()
                Text(CalStore.format(now, "EEE d MMM")).font(.system(size: 10)).foregroundColor(inkSoft)
            }
            if left.isEmpty {
                Text(quiet + (WL.code == "en" ? "." : "")).font(serif(13).italic()).foregroundColor(inkSoft)
            } else {
                // the day in two columns, so four things take two rows
                let shown = Array(left.prefix(4))
                HStack(alignment: .top, spacing: 12) {
                    ForEach(0..<2, id: \.self) { c in
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(Array(shown.dropFirst(c * 2).prefix(2).enumerated()), id: \.offset) { _, it in
                                FlexCalRow(item: it, now: now, size: 12.5)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                }
                if left.count > 4 {
                    Text(WL.f("+{n} more", ["n": "\(left.count - 4)"])).font(.system(size: 11, weight: .medium)).foregroundColor(inkSoft)
                }
            }
            Rectangle().fill(inkSoft.opacity(0.25)).frame(height: 0.5)
            tasksSide(pick, title: title, columns: 2)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func extraLarge(_ entry: CalEntry, _ pick: TaskPick, title: String) -> some View {
        HStack(alignment: .top, spacing: 16) {
            NextDays(entry: entry, family: .systemMedium)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            Rectangle().fill(inkSoft.opacity(0.25)).frame(width: 0.5)
            tasksSide(pick, title: title, columns: 1)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

// ── timelines ─────────────────────────────────────────────────────────────

struct FlexEntry<Choice>: TimelineEntry {
    let date: Date
    let data: FlexData
    let choice: Choice
}

enum FlexTimeline {
    /// The data, or the made-up week when the gallery asks for a preview
    /// and the app has written nothing yet.
    static func data(preview: Bool) -> FlexData {
        let d = FlexData.load()
        return (preview && !d.loaded) ? FlexSample.data(now: Date()) : d
    }

    /// Every moment that changes what a widget says: each task falling due
    /// in the next day, each start and end today and tomorrow, midnight.
    static func moments(_ data: FlexData, now: Date) -> [Date] {
        let cal = Calendar.current
        var dates = Set<Date>()
        let midnight = cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: now)) ?? now.addingTimeInterval(86400)
        dates.insert(midnight)
        for l in data.lists {
            for i in l.items {
                guard let ms = i.due else { continue }
                let d = Date(timeIntervalSince1970: ms / 1000)
                if d > now && d < now.addingTimeInterval(86400) { dates.insert(d) }
            }
        }
        let entry = CalEntry(date: now, events: data.events, days: data.days, at: data.at)
        for day in [now, midnight] {
            for item in CalStore.items(on: day, in: entry) ?? [] where !item.isAllDay {
                if item.startsAt > now { dates.insert(item.startsAt) }
                if item.endsAt > now { dates.insert(item.endsAt) }
            }
        }
        return Array(dates.sorted().prefix(40))
    }

    static func timeline<C>(_ choice: C, preview: Bool) -> Timeline<FlexEntry<C>> {
        let now = Date()
        let d = data(preview: preview)
        let entries = [FlexEntry(date: now, data: d, choice: choice)]
            + moments(d, now: now).map { FlexEntry(date: $0, data: d, choice: choice) }
        return Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60)))
    }
}

struct ListsProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> FlexEntry<ListsChoice> {
        FlexEntry(date: Date(), data: FlexSample.data(now: Date()), choice: ListsChoice())
    }
    func snapshot(for configuration: ListsIntent, in context: Context) async -> FlexEntry<ListsChoice> {
        FlexEntry(date: Date(), data: FlexTimeline.data(preview: context.isPreview), choice: configuration.choice)
    }
    func timeline(for configuration: ListsIntent, in context: Context) async -> Timeline<FlexEntry<ListsChoice>> {
        FlexTimeline.timeline(configuration.choice, preview: context.isPreview)
    }
}

struct CalendarProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> FlexEntry<CalChoice> {
        FlexEntry(date: Date(), data: FlexSample.data(now: Date()), choice: CalChoice())
    }
    func snapshot(for configuration: CalendarIntent, in context: Context) async -> FlexEntry<CalChoice> {
        FlexEntry(date: Date(), data: FlexTimeline.data(preview: context.isPreview), choice: configuration.choice)
    }
    func timeline(for configuration: CalendarIntent, in context: Context) async -> Timeline<FlexEntry<CalChoice>> {
        FlexTimeline.timeline(configuration.choice, preview: context.isPreview)
    }
}

struct ComboProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> FlexEntry<ComboChoice> {
        FlexEntry(date: Date(), data: FlexSample.data(now: Date()), choice: ComboChoice())
    }
    func snapshot(for configuration: ComboIntent, in context: Context) async -> FlexEntry<ComboChoice> {
        FlexEntry(date: Date(), data: FlexTimeline.data(preview: context.isPreview), choice: configuration.choice)
    }
    func timeline(for configuration: ComboIntent, in context: Context) async -> Timeline<FlexEntry<ComboChoice>> {
        FlexTimeline.timeline(configuration.choice, preview: context.isPreview)
    }
}

// ── the widgets ───────────────────────────────────────────────────────────

private let everyFamily: [WidgetFamily] = [
    .systemSmall, .systemMedium, .systemLarge, .systemExtraLarge,
    .accessoryInline, .accessoryCircular, .accessoryRectangular
]

private struct ListsEntryView: View {
    @Environment(\.widgetFamily) var family
    let entry: FlexEntry<ListsChoice>
    var body: some View {
        FlexListsView(data: entry.data, choice: entry.choice, family: family, now: entry.date)
            .flexBackground(family)
    }
}

private struct CalendarEntryView: View {
    @Environment(\.widgetFamily) var family
    let entry: FlexEntry<CalChoice>
    var body: some View {
        FlexCalendarView(data: entry.data, choice: entry.choice, family: family, now: entry.date)
    }
}

private struct ComboEntryView: View {
    @Environment(\.widgetFamily) var family
    let entry: FlexEntry<ComboChoice>
    var body: some View {
        FlexComboView(data: entry.data, choice: entry.choice, family: family, now: entry.date)
    }
}

struct FlexListsWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "DoListsWidget", intent: ListsIntent.self, provider: ListsProvider()) {
            ListsEntryView(entry: $0)
        }
        .configurationDisplayName(WL.t("Do. — Lists"))
        .description(WL.t("Any of your lists, shared ones too. Tick tasks off right here. Press and hold, then Edit Widget to choose."))
        .supportedFamilies(everyFamily)
    }
}

struct FlexCalendarWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "DoCalendarWidget", intent: CalendarIntent.self, provider: CalendarProvider()) {
            CalendarEntryView(entry: $0)
        }
        .configurationDisplayName(WL.t("Do. — Calendar"))
        .description(WL.t("Up next, today, the next days, the week or the month, from the calendars and lists you choose."))
        .supportedFamilies(everyFamily)
    }
}

struct FlexComboWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "DoComboWidget", intent: ComboIntent.self, provider: ComboProvider()) {
            ComboEntryView(entry: $0)
        }
        .configurationDisplayName(WL.t("Do. — Lists and calendar"))
        .description(WL.t("What is next on your calendar beside the lists you choose."))
        .supportedFamilies(everyFamily)
    }
}
