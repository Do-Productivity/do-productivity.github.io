import Foundation
import UIKit
import Capacitor
import AppTrackingTransparency
import StoreKit
import AppsFlyerLib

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
    static var devKey: String? {
        guard let key = Bundle.main.object(forInfoDictionaryKey: "AppsFlyerDevKey") as? String,
              !key.isEmpty, !key.hasPrefix("REPLACE") else { return nil }
        return key
    }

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
        #endif
    }

    /// Each time the app comes to the front.
    static func becameActive() {
        guard enabled else { return }
        AppsFlyerLib.shared().start()
        askTrackingOnce()
    }

    /// Apple's tracking question, asked a moment after the app first opens.
    /// iOS shows it only once; asking again later does nothing.
    private static func askTrackingOnce() {
        guard ATTrackingManager.trackingAuthorizationStatus == .notDetermined else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
            // the prompt is ignored unless the app is in front
            guard UIApplication.shared.applicationState == .active else { return }
            ATTrackingManager.requestTrackingAuthorization { _ in }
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
