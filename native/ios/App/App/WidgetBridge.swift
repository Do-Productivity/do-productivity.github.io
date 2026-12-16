import Foundation
import Capacitor
import WidgetKit
import UserNotifications

/// The one road from the web layer to the widgets.
///
/// `set` puts the payload where the widget extension can read it — the
/// App Group's own UserDefaults — and `reload` tells WidgetKit to redraw.
///
/// `set` exists because the Capacitor Preferences plugin cannot do this.
/// Its `group` option reads like an App Group but is only a prefix on the
/// key: `configure({ group: "group.x" })` followed by `set("widgetData")`
/// writes "group.x.widgetData" into the app's *own* defaults, which no
/// extension can see. The first version of this app wrote the widget
/// payload that way, so the calendar widgets were handed nothing at all
/// and said "Nothing left today" every day. (The list widgets hid it: they
/// fall back to the sync feed.)
///
/// Without `reload` the widget would only refresh on its own timeline, which
/// iOS throttles to roughly every 5–15 minutes.
///
/// The plugin is optional by design: index.html null-checks it, so if
/// Capacitor ever fails to register it the app still works and the widget
/// simply falls back to its own refresh schedule.
@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    static let group = "group.io.github.do-productivity.do.shared"

    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "badge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ticks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearTicks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shared", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearShared", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sharedPicture", returnType: CAPPluginReturnPromise)
    ]

    // MARK: Tasks shared from other apps (1.7)

    /// The share card (TodoShare) leaves finished tasks in the App Group and
    /// says so with a notice any process may hear, in case Do. is on screen
    /// beside the app the person is sharing from. See src/iphone/from-other-apps.js.
    override public func load() {
        let me = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), me, { _, me, _, _, _ in
            guard let me = me else { return }
            let bridge = Unmanaged<WidgetBridgePlugin>.fromOpaque(me).takeUnretainedValue()
            DispatchQueue.main.async {
                // in the background the page waits until it is back
                guard UIApplication.shared.applicationState == .active else { return }
                bridge.notifyListeners("sharedIn", data: [:])
            }
        }, SharedIn.notice as CFString, nil, .deliverImmediately)
    }

    deinit {
        CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(),
                                                Unmanaged.passUnretained(self).toOpaque())
    }

    @objc func shared(_ call: CAPPluginCall) {
        call.resolve(["value": SharedIn.text()])
    }

    /// One picture shared into Notes (1.8), as the page asks for it by name.
    @objc func sharedPicture(_ call: CAPPluginCall) {
        guard let data = SharedIn.picture(call.getString("name") ?? "") else {
            call.reject("missing")
            return
        }
        call.resolve(["data": data.base64EncodedString()])
    }

    /// Takes away the ones that are safely in a list, and only those.
    @objc func clearShared(_ call: CAPPluginCall) {
        SharedIn.remove(Set((call.getArray("ids") as? [String]) ?? []))
        call.resolve()
    }

    /// Ticks made on a widget (1.7), waiting for the app. The widget only
    /// notes them here (TickQueue in the widget extension); the web layer
    /// reads them, applies each one the way a tick in the app is applied,
    /// and then clears the ones it read. See src/iphone/widget-links.js.
    static let ticksKey = "widgetTicks"

    @objc func ticks(_ call: CAPPluginCall) {
        let raw = UserDefaults(suiteName: WidgetBridgePlugin.group)?.string(forKey: WidgetBridgePlugin.ticksKey) ?? "[]"
        call.resolve(["value": raw])
    }

    /// Takes away the ticks the app has read ("list|task|at"), and only
    /// those: one made on the widget in the meantime stays for next time.
    /// No redraw here — the app writes the widget again once the lists are
    /// saved, and a redraw in between would show the task open for a moment.
    @objc func clearTicks(_ call: CAPPluginCall) {
        let keys = Set((call.getArray("keys") as? [String]) ?? [])
        guard let defaults = UserDefaults(suiteName: WidgetBridgePlugin.group) else { call.resolve(); return }
        let raw = defaults.string(forKey: WidgetBridgePlugin.ticksKey) ?? "[]"
        let list = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [[String: Any]] ?? []
        let left = list.filter { t in
            let at = (t["at"] as? NSNumber).map { String(format: "%.0f", $0.doubleValue) } ?? "undefined"
            return !keys.contains("\(t["l"] as? String ?? "")|\(t["t"] as? String ?? "")|\(at)")
        }
        if let data = try? JSONSerialization.data(withJSONObject: left),
           let text = String(data: data, encoding: .utf8) {
            defaults.set(text, forKey: WidgetBridgePlugin.ticksKey)
        }
        call.resolve()
    }

    /// Writes the payload into the shared group and redraws the widgets.
    /// Rejects rather than pretending when the group is not there: a write
    /// that lands nowhere is exactly the fault this method replaces.
    @objc func set(_ call: CAPPluginCall) {
        guard let value = call.getString("value") else {
            call.reject("no value")
            return
        }
        let group = WidgetBridgePlugin.group
        guard FileManager.default.containerURL(
                  forSecurityApplicationGroupIdentifier: group) != nil,
              let defaults = UserDefaults(suiteName: group) else {
            call.reject("the shared App Group is not available to this build")
            return
        }
        defaults.set(value, forKey: "widgetData")
        // An older key the widget also reads; left behind it would win.
        defaults.removeObject(forKey: "CapacitorStorage.widgetData")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve(["shared": true])
    }

    /// The red number on the app's icon: how many notifications inside the
    /// app are new or waiting for an answer (1.4). 0 takes it away. iOS
    /// shows it only when the person has allowed notifications, which the
    /// Reminders switch asks for (with badges included).
    @objc func badge(_ call: CAPPluginCall) {
        let count = max(0, call.getInt("count") ?? 0)
        if #available(iOS 16.0, *) {
            UNUserNotificationCenter.current().setBadgeCount(count) { error in
                if let error = error { call.reject(error.localizedDescription) } else { call.resolve() }
            }
        } else {
            // iOS 15: the older way, on the main thread
            DispatchQueue.main.async {
                UIApplication.shared.applicationIconBadgeNumber = count
                call.resolve()
            }
        }
    }

    @objc func reload(_ call: CAPPluginCall) {
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
