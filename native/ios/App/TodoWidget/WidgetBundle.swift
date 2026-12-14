import WidgetKit
import SwiftUI

// Every widget Do. offers, in the order the gallery shows them.
//
// The three configurable ones first (1.7): one each for lists, the
// calendar, and the two together, every size, chosen in Edit Widget. Then
// the six simpler ones, kept exactly as they were for everyone who has
// already placed them (a widget's kind is how iOS finds it again; taking
// one away would empty it on people's home screens).
@main
struct TodoWidgetBundle: WidgetBundle {
    var body: some Widget {
        FlexListsWidget()
        FlexCalendarWidget()
        FlexComboWidget()
        CalTodayWidget()
        CalWeekWidget()
        CalAgendaWidget()
        TodoAllWidget()
        TodoPersonalWidget()
        TodoBusinessWidget()
    }
}
