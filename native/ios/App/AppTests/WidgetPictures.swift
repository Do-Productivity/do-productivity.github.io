import XCTest
import SwiftUI
import WidgetKit

/// Pictures of every widget in every size, light and dark, drawn from the
/// made-up week in FlexSample.swift (1.7). Not a check of anything: a way to
/// see the whole range at once without placing each widget on a phone.
///
///     TEST_RUNNER_WIDGET_PICTURES=/path/to/folder xcodebuild test \
///         -scheme App -only-testing:AppTests/WidgetPictures ...
///
/// Without the variable the pictures go to the test's temporary folder and
/// the test says where. The widgets' own code is compiled into this test
/// (see the AppTests target), so these are the real views, not copies.
@MainActor
final class WidgetPictures: XCTestCase {
    private let now = FlexSample.pictureDay()
    private lazy var data = FlexSample.data(now: now)
    private lazy var out: URL = {
        let path = ProcessInfo.processInfo.environment["WIDGET_PICTURES"]
            ?? (NSTemporaryDirectory() as NSString).appendingPathComponent("widget-pictures")
        let url = URL(fileURLWithPath: path)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    // iPhone 17 Pro sizes, in points; the extra large one is an iPad's.
    static func size(_ f: WidgetFamily) -> CGSize {
        switch f {
        case .systemSmall: return CGSize(width: 170, height: 170)
        case .systemMedium: return CGSize(width: 364, height: 170)
        case .systemLarge: return CGSize(width: 364, height: 382)
        case .systemExtraLarge: return CGSize(width: 715, height: 330)
        case .accessoryRectangular: return CGSize(width: 172, height: 76)
        case .accessoryCircular: return CGSize(width: 76, height: 76)
        case .accessoryInline: return CGSize(width: 260, height: 22)
        default: return CGSize(width: 170, height: 170)
        }
    }

    static func familyName(_ f: WidgetFamily) -> String {
        switch f {
        case .systemSmall: return "small"
        case .systemMedium: return "medium"
        case .systemLarge: return "large"
        case .systemExtraLarge: return "xl"
        case .accessoryRectangular: return "lock-rect"
        case .accessoryCircular: return "lock-round"
        case .accessoryInline: return "lock-inline"
        default: return "other"
        }
    }

    /// A widget as it sits on the home screen or the lock screen.
    struct Framed<V: View>: View {
        let family: WidgetFamily
        let dark: Bool
        let content: V
        var body: some View {
            let s = WidgetPictures.size(family)
            if FlexLook.isLock(family) {
                content
                    .frame(width: s.width, height: s.height)
                    // AccessoryWidgetBackground draws nothing outside WidgetKit: its ring, drawn here
                    .background(family == .accessoryCircular ? Circle().fill(Color.white.opacity(dark ? 0.16 : 0.45)) : nil)
                    .foregroundStyle(dark ? Color.white : Color.black.opacity(0.85))
                    .environment(\.colorScheme, dark ? .dark : .light)
            } else {
                content
                    .padding(family == .systemSmall ? 15 : 16)
                    .frame(width: s.width, height: s.height)
                    .background(paper)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                    .shadow(color: .black.opacity(0.18), radius: 6, y: 2)
                    .environment(\.colorScheme, dark ? .dark : .light)
            }
        }
    }

    struct Wallpaper: View {
        let dark: Bool
        var body: some View {
            LinearGradient(colors: dark ? [Color(red: 0.10, green: 0.11, blue: 0.20), Color(red: 0.25, green: 0.16, blue: 0.30)]
                                        : [Color(red: 0.86, green: 0.89, blue: 0.95), Color(red: 0.96, green: 0.88, blue: 0.82)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
        }
    }

    private func save<V: View>(_ view: V, _ name: String, scale: CGFloat = 3) throws {
        // The very first drawing in a fresh simulator can time out while the
        // GPU builds its pipelines; a second try then goes through.
        for _ in 0..<3 {
            let r = ImageRenderer(content: view)
            r.scale = scale
            if let img = r.uiImage, let png = img.pngData() {
                try png.write(to: out.appendingPathComponent(name + ".png"))
                return
            }
        }
        XCTFail("could not draw \(name)")
    }

    override func setUp() async throws {
        // warm the renderer up on something small
        let r = ImageRenderer(content: Text("Do.").padding().background(Color.white).shadow(radius: 4))
        _ = r.uiImage
    }

    private func one<V: View>(_ name: String, _ family: WidgetFamily, dark: Bool, _ v: V) throws {
        let pad: CGFloat = FlexLook.isLock(family) ? 18 : 14
        let s = Self.size(family)
        let pic = ZStack {
            Wallpaper(dark: dark)
            Framed(family: family, dark: dark, content: v)
        }
        .frame(width: s.width + pad * 2, height: s.height + pad * 2)
        try save(pic, "\(name)-\(Self.familyName(family))-\(dark ? "dark" : "light")")
    }

    private let home: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge]
    private let lock: [WidgetFamily] = [.accessoryRectangular, .accessoryCircular, .accessoryInline]


    // ── the widgets ──

    func lists(_ c: ListsChoice, _ f: WidgetFamily) -> some View {
        FlexListsView(data: data, choice: c, family: f, now: now)
    }
    func calendar(_ c: CalChoice, _ f: WidgetFamily) -> some View {
        FlexCalendarView(data: data, choice: c, family: f, now: now)
    }
    func combo(_ c: ComboChoice, _ f: WidgetFamily) -> some View {
        FlexComboView(data: data, choice: c, family: f, now: now)
    }

    func testEveryWidget() throws {
        for dark in [false, true] {
            // Lists: every list, soonest first
            for f in home + lock { try one("lists-all", f, dark: dark, lists(ListsChoice(), f)) }
            // Lists: by list, with what was ticked off today
            for f in [WidgetFamily.systemMedium, .systemLarge, .systemExtraLarge] {
                try one("lists-bylist", f, dark: dark,
                        lists(ListsChoice(lists: ["personal", "business", "lsfamily"], order: .byList, showDone: true), f))
            }
            // Lists: one shared list; and overdue + today across two
            for f in [WidgetFamily.systemSmall, .systemMedium] {
                try one("lists-family", f, dark: dark, lists(ListsChoice(lists: ["lsfamily"]), f))
                try one("lists-today", f, dark: dark,
                        lists(ListsChoice(lists: ["personal", "business"], show: .lateAndToday), f))
            }
            try one("lists-today", .accessoryRectangular, dark: dark,
                    lists(ListsChoice(lists: ["personal", "business"], show: .lateAndToday), .accessoryRectangular))
            // Calendar, every view
            for v in [CalView.upNext, .today, .nextDays, .week, .month] {
                for f in home + lock {
                    try one("calendar-\(v.rawValue)", f, dark: dark, calendar(CalChoice(view: v), f))
                }
            }
            // Calendar: work only
            try one("calendar-upNext-work", .systemMedium, dark: dark,
                    calendar(CalChoice(view: .upNext, show: .events, calendars: ["Work"]), .systemMedium))
            // Lists + Calendar
            for f in home + lock { try one("combo", f, dark: dark, combo(ComboChoice(), f)) }
            try one("combo-personal", .systemMedium, dark: dark,
                    combo(ComboChoice(lists: ["personal"], show: .lateAndToday, calendars: ["Home"]), .systemMedium))
        }
    }

    /// Arabic: right to left, as the widgets are drawn when Do. is set to it.
    func testRightToLeft() throws {
        let defaults = UserDefaults(suiteName: TodoStore.group)
        let was = defaults?.string(forKey: "do.lang")
        defaults?.set("ar", forKey: "do.lang")
        defer { if let was = was { defaults?.set(was, forKey: "do.lang") } else { defaults?.removeObject(forKey: "do.lang") } }
        try one("rtl-lists", .systemMedium, dark: false, lists(ListsChoice(), .systemMedium))
        try one("rtl-calendar-month", .systemMedium, dark: false, calendar(CalChoice(view: .month), .systemMedium))
        try one("rtl-combo", .systemMedium, dark: true, combo(ComboChoice(), .systemMedium))
    }

    // ── one picture of the whole range ──

    private func tile<V: View>(_ title: String, _ f: WidgetFamily, dark: Bool, _ v: V) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if FlexLook.isLock(f) {
                // a lock screen sits on a photo, not on the page
                Framed(family: f, dark: true, content: v)
                    .padding(10)
                    .background(RoundedRectangle(cornerRadius: 16).fill(Color(red: 0.16, green: 0.15, blue: 0.24)))
            } else {
                Framed(family: f, dark: dark, content: v)
            }
            Text(title).font(.system(size: 12, weight: .medium)).foregroundColor(dark ? .white.opacity(0.85) : .black.opacity(0.65))
        }
    }

    private func section<C: View>(_ title: String, _ sub: String, dark: Bool, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.custom("Iowan Old Style", size: 30).weight(.bold))
                Text(sub).font(.system(size: 14))
                    .opacity(0.7)
            }
            .foregroundColor(dark ? .white : Color(red: 0.17, green: 0.15, blue: 0.13))
            content()
        }
    }

    private func overview(dark: Bool) -> some View {
        VStack(alignment: .leading, spacing: 34) {
            VStack(alignment: .leading, spacing: 4) {
                (Text("Do. widgets").foregroundColor(dark ? .white : Color(red: 0.17, green: 0.15, blue: 0.13))
                 + Text(".").foregroundColor(Color(red: 0.78, green: 0.33, blue: 0.24)))
                    .font(.custom("Iowan Old Style", size: 44).weight(.bold))
                Text("Three widgets, every size, chosen in Edit Widget. Tick tasks off right on the home screen.")
                    .font(.system(size: 16)).foregroundColor(dark ? .white.opacity(0.75) : .black.opacity(0.6))
            }
            section("Lists", "Any lists, shared ones too · what to show · order · completed · times", dark: dark) {
                HStack(alignment: .top, spacing: 22) {
                    tile("Small · every list", .systemSmall, dark: dark, lists(ListsChoice(), .systemSmall))
                    tile("Medium · overdue and today", .systemMedium, dark: dark,
                         lists(ListsChoice(lists: ["personal", "business"], show: .lateAndToday), .systemMedium))
                    tile("Large · by list, completed shown", .systemLarge, dark: dark,
                         lists(ListsChoice(lists: ["personal", "business", "lsfamily"], order: .byList, showDone: true), .systemLarge))
                    VStack(alignment: .leading, spacing: 18) {
                        tile("Medium · a shared list", .systemMedium, dark: dark, lists(ListsChoice(lists: ["lsfamily"]), .systemMedium))
                        HStack(alignment: .top, spacing: 18) {
                            tile("Lock screen", .accessoryRectangular, dark: dark, lists(ListsChoice(), .accessoryRectangular))
                            tile("", .accessoryCircular, dark: dark, lists(ListsChoice(), .accessoryCircular))
                        }
                        tile("Above the clock", .accessoryInline, dark: dark, lists(ListsChoice(), .accessoryInline))
                    }
                }
            }
            section("Calendar", "Up next · today · next 7 days · the week · the month · which calendars · which lists", dark: dark) {
                HStack(alignment: .top, spacing: 22) {
                    VStack(alignment: .leading, spacing: 18) {
                        tile("Small · up next", .systemSmall, dark: dark, calendar(CalChoice(view: .upNext), .systemSmall))
                        tile("Small · the month", .systemSmall, dark: dark, calendar(CalChoice(view: .month), .systemSmall))
                    }
                    VStack(alignment: .leading, spacing: 18) {
                        tile("Medium · up next", .systemMedium, dark: dark, calendar(CalChoice(view: .upNext), .systemMedium))
                        tile("Medium · next 7 days", .systemMedium, dark: dark, calendar(CalChoice(view: .nextDays), .systemMedium))
                    }
                    tile("Large · the month", .systemLarge, dark: dark, calendar(CalChoice(view: .month), .systemLarge))
                    tile("Large · today", .systemLarge, dark: dark, calendar(CalChoice(view: .today), .systemLarge))
                    VStack(alignment: .leading, spacing: 18) {
                        tile("Lock screen · up next", .accessoryRectangular, dark: dark, calendar(CalChoice(view: .upNext), .accessoryRectangular))
                        tile("Lock screen · the month", .accessoryRectangular, dark: dark, calendar(CalChoice(view: .month), .accessoryRectangular))
                        HStack(spacing: 18) {
                            tile("", .accessoryCircular, dark: dark, calendar(CalChoice(view: .month), .accessoryCircular))
                            tile("", .accessoryCircular, dark: dark, calendar(CalChoice(view: .upNext), .accessoryCircular))
                        }
                    }
                }
            }
            section("Lists + Calendar", "What is next on the calendar beside the lists you choose", dark: dark) {
                HStack(alignment: .top, spacing: 22) {
                    tile("Small", .systemSmall, dark: dark, combo(ComboChoice(), .systemSmall))
                    tile("Medium", .systemMedium, dark: dark, combo(ComboChoice(), .systemMedium))
                    tile("Large", .systemLarge, dark: dark, combo(ComboChoice(), .systemLarge))
                    VStack(alignment: .leading, spacing: 18) {
                        tile("Lock screen", .accessoryRectangular, dark: dark, combo(ComboChoice(), .accessoryRectangular))
                        tile("Above the clock", .accessoryInline, dark: dark, combo(ComboChoice(), .accessoryInline))
                    }
                }
            }
        }
        .padding(48)
        .frame(width: 2050, alignment: .leading)
        .background(Wallpaper(dark: dark))
    }

    func testOverview() throws {
        try save(overview(dark: false), "overview", scale: 2)
        try save(overview(dark: true), "overview-dark", scale: 2)
    }

    // ── what the person picks in Edit Widget ──
    //
    // iOS draws that sheet itself, from the settings in FlexIntents.swift;
    // this is a drawing of it with the same rows and the same words.

    private struct Row: View {
        let label: String
        let value: String
        var dots: [Color] = []
        var toggle: Bool? = nil
        var body: some View {
            HStack(spacing: 8) {
                Text(label).font(.system(size: 15))
                Spacer()
                if let t = toggle {
                    Capsule().fill(t ? Color.green : Color.gray.opacity(0.35))
                        .frame(width: 44, height: 26)
                        .overlay(Circle().fill(.white).padding(2.5), alignment: t ? .trailing : .leading)
                } else {
                    ForEach(Array(dots.enumerated()), id: \.offset) { _, c in Circle().fill(c).frame(width: 9, height: 9) }
                    Text(value).font(.system(size: 15)).foregroundColor(.blue)
                    Image(systemName: "chevron.up.chevron.down").font(.system(size: 11)).foregroundColor(.blue)
                }
            }
            .padding(.horizontal, 14).frame(height: 44)
        }
    }

    private func sheet<C: View>(_ title: String, _ sub: String, @ViewBuilder rows: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                RoundedRectangle(cornerRadius: 8).fill(paper).frame(width: 34, height: 34)
                    .overlay(Text("Do.").font(.custom("Iowan Old Style", size: 13).weight(.bold)).foregroundColor(ink))
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.system(size: 17, weight: .semibold))
                    Text(sub).font(.system(size: 12)).foregroundColor(.secondary).lineLimit(2)
                }
            }
            VStack(spacing: 0) { rows() }
                .background(RoundedRectangle(cornerRadius: 12).fill(Color(white: 0.96)))
        }
        .padding(18)
        .frame(width: 360)
        .background(RoundedRectangle(cornerRadius: 26).fill(.white).shadow(color: .black.opacity(0.15), radius: 14, y: 4))
    }

    private func menu(_ title: String, _ items: [(String, Color?, Bool)]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).font(.system(size: 13, weight: .semibold)).foregroundColor(.secondary)
                .padding(.horizontal, 14).padding(.vertical, 8)
            ForEach(Array(items.enumerated()), id: \.offset) { _, it in
                HStack(spacing: 10) {
                    if let c = it.1 { Circle().fill(c).frame(width: 14, height: 14) }
                    else if it.0 == "All lists" { Image(systemName: "square.stack").font(.system(size: 13)).frame(width: 14) }
                    Text(it.0).font(.system(size: 15))
                    Spacer()
                    if it.2 { Image(systemName: "checkmark").font(.system(size: 13, weight: .semibold)).foregroundColor(.blue) }
                }
                .padding(.horizontal, 14).frame(height: 40)
                Divider().padding(.leading, 38)
            }
        }
        .frame(width: 280)
        .background(RoundedRectangle(cornerRadius: 14).fill(.white).shadow(color: .black.opacity(0.12), radius: 10, y: 3))
    }

    func testOptions() throws {
        let red = CalStore.tint("red"), blue = CalStore.tint("blue"), green = CalStore.tint("#2f6b45"), amber = CalStore.tint("amber")
        let work = CalStore.tint("#3f8fc4"), homeC = CalStore.tint("#e0773a")
        let pic = VStack(alignment: .leading, spacing: 26) {
            (Text("What you choose in Edit Widget").foregroundColor(Color(red: 0.17, green: 0.15, blue: 0.13))
             + Text(".").foregroundColor(Color(red: 0.78, green: 0.33, blue: 0.24)))
                .font(.custom("Iowan Old Style", size: 38).weight(.bold))
            Text("Press and hold a Do. widget, then Edit Widget. Each one remembers its own choice, so two Lists widgets can show two different things.")
                .font(.system(size: 15)).foregroundColor(.black.opacity(0.6))
            HStack(alignment: .top, spacing: 26) {
                VStack(alignment: .leading, spacing: 18) {
                    sheet("Lists", "Choose the lists, what to show and in what order.") {
                        Row(label: "Lists", value: "Personal, Family", dots: [red, green]); Divider()
                        Row(label: "Show", value: "Overdue and today"); Divider()
                        Row(label: "Order", value: "Soonest first"); Divider()
                        Row(label: "Show completed", value: "", toggle: false); Divider()
                        Row(label: "Show times", value: "", toggle: true)
                    }
                    menu("Lists", [("All lists", nil, false), ("Personal", red, true), ("Business", blue, false),
                                   ("Family · Shared", green, true), ("Scheduled tasks", amber, false)])
                }
                VStack(alignment: .leading, spacing: 18) {
                    sheet("Calendar", "Choose the view, the calendars and the lists.") {
                        Row(label: "View", value: "Up next"); Divider()
                        Row(label: "Show", value: "Events and tasks"); Divider()
                        Row(label: "Calendars", value: "Work, Home", dots: [work, homeC]); Divider()
                        Row(label: "Lists", value: "All lists")
                    }
                    menu("View", [("Up next", nil, true), ("Today", nil, false), ("Next 7 days", nil, false),
                                  ("The week at a glance", nil, false), ("The month", nil, false)])
                    menu("Show", [("Events and tasks", nil, true), ("Events only", nil, false), ("Tasks only", nil, false)])
                }
                VStack(alignment: .leading, spacing: 18) {
                    sheet("Lists and calendar", "What is next on your calendar beside the lists you choose.") {
                        Row(label: "Lists", value: "All lists"); Divider()
                        Row(label: "Show", value: "All open tasks"); Divider()
                        Row(label: "Calendars", value: "All calendars"); Divider()
                        Row(label: "Show times", value: "", toggle: true)
                    }
                    menu("Show (tasks)", [("All open tasks", nil, true), ("Due today", nil, false), ("Overdue and today", nil, false),
                                          ("Coming up", nil, false), ("No date", nil, false)])
                    menu("Order (Lists widget)", [("Soonest first", nil, true), ("By list", nil, false), ("A to Z", nil, false)])
                }
            }
        }
        .padding(44)
        .frame(width: 1250)
        .background(Wallpaper(dark: false))
        try save(pic, "options", scale: 2)
    }
}
