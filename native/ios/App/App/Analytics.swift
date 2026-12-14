import Foundation
import UIKit
import Capacitor
import AppTrackingTransparency
import StoreKit
import UserNotifications
import AppsFlyerLib
import AdServices // lets AppsFlyer read Apple Ads installs (also without tracking permission)

/// Where installs come from, and the few steps that follow (1.7).
///
/// AppsFlyer answers one question: which ad brought this install. It tells
/// Meta, TikTok and Google about the install and a handful of named steps
/// (the first task, the tour finished, a plan bought) so their campaigns can
/// look for more people like the ones who stayed.
///
/// What it is never given: anything typed into Do. No task, list, note or
/// name travels through here. Every event is a fixed name chosen in this
/// file or in analytics.js, with a few plain counts or flags beside it.
///
/// It stays switched off until a real key is in Info.plist (AppsFlyerDevKey).
/// With the placeholder there, nothing starts and nothing is sent.
enum Analytics {
    static let appleAppID = "6834582863"

    /// The SDK key from AppsFlyer (Settings → App settings → Dev key).
    /// Kept out of the public repository: native/appsflyer-key.txt on the
    /// Mac that builds, bundled by build-native.py as public/appsflyer-key.txt.
    /// A real value in Info.plist would also do.
    static var devKey: String? = {
        if let key = Bundle.main.object(forInfoDictionaryKey: "AppsFlyerDevKey") as? String,
           !key.isEmpty, !key.hasPrefix("REPLACE") { return key }
        if let url = Bundle.main.url(forResource: "appsflyer-key", withExtension: "txt", subdirectory: "public"),
           let text = try? String(contentsOf: url, encoding: .utf8) {
            let key = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if key.count >= 10, key.count <= 64, key.allSatisfy({ $0.isLetter || $0.isNumber }) { return key }
        }
        return nil
    }()

    static var enabled: Bool { devKey != nil }

    /// Called once, from the app delegate, before anything else.
    static func configure() {
        guard let key = devKey else { return }
        let af = AppsFlyerLib.shared()
        af.appsFlyerDevKey = key
        af.appleAppID = appleAppID
        // Hold the first report back until the person has answered the
        // tracking question, so an install from an ad is matched to that ad
        // when they say yes. If the question has not been answered within
        // the minute, AppsFlyer reports without the advertising identifier.
        af.waitForATTUserAuthorization(timeoutInterval: 60)
        #if DEBUG
        af.isDebug = true
        af.delegate = AttributionReadout.shared
        #endif
        // Do. runs with a scene, so iOS never calls the app delegate's
        // applicationDidBecomeActive: listen for the app coming to the front
        // here instead (13 Dec: without this AppsFlyer never started).
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification,
                                               object: nil, queue: .main) { _ in becameActive() }
    }

    /// Each time the app comes to the front.
    static func becameActive() {
        guard enabled else { return }
        AppsFlyerLib.shared().start()
        askTrackingOnce()
    }

    /// Apple's tracking question. iOS shows it only once; asking again later
    /// does nothing.
    ///
    /// Never before the reminders question is answered (14 Dec). The page asks
    /// for reminders as soon as it has loaded. When that came while this
    /// question was already on the screen, iOS did not show it at all and
    /// recorded a no, so a new person would never have been reminded of
    /// anything. While a question is up the app is not active, so the wait
    /// stops there, and becameActive() starts it again after the answer.
    private static var asking = 0
    private static func askTrackingOnce() {
        guard ATTrackingManager.trackingAuthorizationStatus == .notDetermined else { return }
        asking += 1
        askTracking(asking, tries: 0)
    }

    private static func askTracking(_ turn: Int, tries: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
            UNUserNotificationCenter.current().getNotificationSettings { settings in
                let answered = settings.authorizationStatus != .notDetermined
                DispatchQueue.main.async {
                    // the prompt is ignored unless the app is in front
                    guard turn == asking, UIApplication.shared.applicationState == .active else { return }
                    if answered { ATTrackingManager.requestTrackingAuthorization { _ in } }
                    else if tries < 120 { askTracking(turn, tries: tries + 1) }
                }
            }
        }
    }

    /// A named step, for the ad networks. Values must be plain numbers,
    /// flags or short fixed words, never anything a person typed.
    static func log(_ name: String, _ values: [String: Any] = [:]) {
        guard enabled else { return }
        AppsFlyerLib.shared().logEvent(name, withValues: values)
    }

    /// A plan bought, with what Apple charged, so the ad networks can count
    /// paying people and not only installs.
    static func purchased(_ product: Product) {
        guard enabled else { return }
        let values: [String: Any] = [
            AFEventParamContentId: product.id,
            AFEventParamRevenue: NSDecimalNumber(decimal: product.price),
            AFEventParamCurrency: product.priceFormatStyle.currencyCode,
        ]
        AppsFlyerLib.shared().logEvent(AFEventSubscribe, withValues: values)
    }
}

#if DEBUG
/// Test builds only: writes to the log which link or ad AppsFlyer matched
/// this install to, so it can be checked without waiting for the dashboard.
final class AttributionReadout: NSObject, AppsFlyerLibDelegate {
    static let shared = AttributionReadout()
    func onConversionDataSuccess(_ data: [AnyHashable: Any]) {
        let kept = ["af_status", "media_source", "campaign", "is_first_launch", "match_type", "af_message"]
            .map { "\($0)=\(data[$0] ?? "-")" }.joined(separator: " ")
        NSLog("%@", "DO-ATTRIBUTION " + kept)
    }
    func onConversionDataFail(_ error: Error) {
        NSLog("%@", "DO-ATTRIBUTION failed \(error.localizedDescription)")
    }
}
#endif

/// The web layer's way in. analytics.js calls `log` for the few steps worth
/// telling the ad networks about; the allow-list below is the last word on
/// which names may pass, so a mistake in the page cannot send anything else.
@objc(AnalyticsBridgePlugin)
public class AnalyticsBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AnalyticsBridgePlugin"
    public let jsName = "AnalyticsBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "log", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
    ]

    /// web name → AppsFlyer name. Standard AppsFlyer names where one fits,
    /// so the networks recognise them without mapping.
    private static let allowed: [String: String] = [
        "onboarding_finished": AFEventTutorial_completion,
        "first_task_added": "first_task_added",
        "task_added": "task_added",
        "list_created": "list_created",
        "paywall_viewed": "paywall_viewed",
    ]

    @objc func log(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), let afName = Self.allowed[name] else {
            call.resolve(["sent": false]); return
        }
        var values: [String: Any] = [:]
        // numbers and flags only
        for (k, v) in call.getObject("values") ?? [:] {
            if let n = v as? NSNumber { values[k] = n }
            else if let b = v as? Bool { values[k] = b }
        }
        Analytics.log(afName, values)
        call.resolve(["sent": Analytics.enabled])
    }

    /// Whether attribution is switched on, and what the person answered to
    /// the tracking question: for the analytics module to attach to events.
    @objc func status(_ call: CAPPluginCall) {
        let att: String
        switch ATTrackingManager.trackingAuthorizationStatus {
        case .authorized: att = "allowed"
        case .denied: att = "denied"
        case .restricted: att = "restricted"
        default: att = "not_asked"
        }
        call.resolve(["enabled": Analytics.enabled, "tracking": att])
    }
}
