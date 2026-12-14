//
//  A made-up week (1.7), for the widget gallery before the app has written
//  anything, and for the pictures the tests make of every widget. Every
//  name in it is invented.
//

import Foundation

enum FlexSample {
    /// The day the pictures are drawn on: a Monday morning.
    static func pictureDay() -> Date {
        var c = DateComponents()
        c.year = 2026; c.month = 12; c.day = 14; c.hour = 10; c.minute = 20
        return Calendar.current.date(from: c) ?? Date()
    }

    static func data(now: Date, ticked: Bool = true) -> FlexData {
        let cal = Calendar.current
        let day0 = cal.startOfDay(for: now)
        func at(_ d: Int, _ h: Int, _ m: Int = 0) -> Double {
            let day = cal.date(byAdding: .day, value: d, to: day0) ?? day0
            return (cal.date(bySettingHour: h, minute: m, second: 0, of: day) ?? day).timeIntervalSince1970 * 1000
        }
        func dayAt(_ d: Int) -> Double { (cal.date(byAdding: .day, value: d, to: day0) ?? day0).timeIntervalSince1970 * 1000 }

        let personal = TodoList(id: "personal", title: "Personal", tint: "red", count: 9, items: [
            TodoItem(text: "Call Lina about the boiler", due: at(0, 9, 30), id: "p1"),
            TodoItem(text: "Pick up Emma from school", due: at(0, 15, 30), id: "p2"),
            TodoItem(text: "Dentist", due: at(0, 17), id: "p3"),
            TodoItem(text: "Book flights for Omar's wedding", due: at(1, 9), id: "p4"),
            TodoItem(text: "Buy a birthday card for Sara", due: at(4, 12), id: "p5"),
            TodoItem(text: "Water the plants", due: nil, id: "p6"),
            TodoItem(text: "Renew the passport", due: nil, id: "p7"),
            TodoItem(text: "Return the library books", due: nil, id: "p8"),
            TodoItem(text: "Cancel the old phone contract", due: nil, id: "p9"),
        ], done: [TodoItem(text: "Post the parcel to Sara", due: nil, id: "p0")])
        let business = TodoList(id: "business", title: "Business", tint: "blue", count: 6, items: [
            TodoItem(text: "Send Kate the Q1 budget", due: at(0, 10), id: "b1"),
            TodoItem(text: "Review Sam's slides", due: at(0, 16), id: "b2"),
            TodoItem(text: "Plan the team offsite", due: at(3, 14), id: "b3"),
            TodoItem(text: "Reply to Omar about the invoice", due: nil, id: "b4"),
            TodoItem(text: "Update the client list", due: nil, id: "b5"),
            TodoItem(text: "Order new business cards", due: nil, id: "b6"),
        ], done: [TodoItem(text: "Call the bank", due: nil, id: "b0")])
        let family = TodoList(id: "lsfamily", title: "Family", tint: "#2f6b45", count: 4, items: [
            TodoItem(text: "Milk, eggs and bread", due: at(0, 18), id: "f1"),
            TodoItem(text: "Fix the garden gate", due: dayAt(5), id: "f2", allDay: true),
            TodoItem(text: "Book Emma's swimming lessons", due: nil, id: "f3"),
            TodoItem(text: "Choose paint for the hall", due: nil, id: "f4"),
        ], shared: true)
        let runs = TodoList(id: "runs", title: "Scheduled", tint: "amber", count: 2, items: [
            TodoItem(text: "Bins out", due: at(1, 7), id: "r:bins@1"),
            TodoItem(text: "Pay the rent", due: at(17, 9), id: "r:rent@1"),
        ], sched: true)

        func task(_ l: TodoList, _ i: TodoItem, mins: Double = 0) -> CalItem {
            CalItem(text: i.text, start: i.due ?? 0, end: (i.due ?? 0) + mins * 60000, kind: i.allDay == true ? "allday" : "task",
                    tint: l.tint, list: l.id, id: i.id)
        }
        func ev(_ text: String, _ s: Double, _ e: Double, _ calName: String, allDay: Bool = false) -> CalItem {
            let col = ["Work": "#3f8fc4", "Home": "#e0773a", "Family": "#2f6b45"][calName]
            return CalItem(text: text, start: s, end: e, kind: allDay ? "allday" : "event", tint: "violet", cal: calName, col: col)
        }
        var byDay: [[CalItem]] = Array(repeating: [], count: 7)
        byDay[0] = [
            ev("Stand-up with Kate", at(0, 9), at(0, 9, 15), "Work"),
            task(personal, personal.items[0]),
            task(business, business.items[0]),
            ev("Design review with Sam", at(0, 11, 30), at(0, 12, 30), "Work"),
            ev("Lunch with Lina", at(0, 13), at(0, 14), "Home"),
            task(personal, personal.items[1]),
            task(business, business.items[1]),
            task(personal, personal.items[2], mins: 60),
            task(family, family.items[0]),
            ev("Yoga", at(0, 19), at(0, 20), "Home"),
            ev("Emma's school trip", dayAt(0), dayAt(1), "Family", allDay: true),
        ]
        byDay[1] = [
            task(runs, runs.items[0]),
            task(personal, personal.items[3]),
            ev("Coffee with Omar", at(1, 10), at(1, 10, 30), "Home"),
            ev("Budget meeting", at(1, 14), at(1, 15, 30), "Work"),
        ]
        byDay[2] = [ev("Kate 1:1", at(2, 11), at(2, 11, 30), "Work"), ev("Piano with Emma", at(2, 17), at(2, 18), "Family")]
        byDay[3] = [task(business, business.items[2], mins: 90), ev("Sara's birthday dinner", at(3, 19), at(3, 21, 30), "Family")]
        byDay[4] = [task(personal, personal.items[4]), ev("Haircut", at(4, 16), at(4, 16, 45), "Home")]
        byDay[5] = [task(family, family.items[1]), ev("Football with Sam", at(5, 10), at(5, 12), "Home")]
        byDay[6] = []
        for i in 0..<7 { byDay[i].sort { $0.start < $1.start } }
        let days = (0..<7).map { CalDay(at: dayAt($0), count: byDay[$0].count, items: byDay[$0]) }

        var ahead: [AheadDay] = []
        for d in 0..<35 {
            var s: [AheadDay.Source] = []
            if d < 7 {
                s = byDay[d].map { AheadDay.Source(l: $0.list, c: $0.cal, t: $0.col ?? $0.tint) }
            } else {
                if d % 3 == 0 { s.append(AheadDay.Source(l: nil, c: "Work", t: "#3f8fc4")) }
                if d % 4 == 1 { s.append(AheadDay.Source(l: "personal", c: nil, t: "red")) }
                if d % 5 == 2 { s.append(AheadDay.Source(l: nil, c: "Home", t: "#e0773a")) }
                if d == 17 { s.append(AheadDay.Source(l: "runs", c: nil, t: "amber")) }
            }
            ahead.append(AheadDay(at: dayAt(d), n: s.count, s: s))
        }

        return FlexData(
            lists: [personal, business, family, runs],
            events: byDay[0], days: days, at: now.addingTimeInterval(-600),
            ahead: ahead,
            calendars: [CalSource(n: "Work", c: "#3f8fc4"), CalSource(n: "Home", c: "#e0773a"), CalSource(n: "Family", c: "#2f6b45")],
            ticks: ticked ? ["personal|p6"] : [],
            loaded: true)
    }
}
