import UIKit
import Capacitor
import UserNotifications
import Security

/// Notifications from shared lists (1.5).
///
/// When someone adds a task to a shared list, their device asks the server
/// to tell the other iPhones in the list. This plugin gives the page what it
/// needs for that:
///
///  - `register()` asks iOS for this iPhone's push address (its device
///    token). The page sends it to the server for each shared list, proving
///    it holds the list's key. Nothing else about the phone goes with it.
///  - `keys({items})` keeps a copy of each shared list's key where the
///    notification extension (TodoPush) can read it: a Keychain item in the
///    app group, readable only by this app and its extensions, and only on
///    this device. The extension opens the sealed note in the push with it,
///    so the server never sees who added what. An empty list removes them.
///  - `language({code})` tells the extension which language to write in.
///
/// A tapped notification is handed to the page as "open" with the list's
/// copy id, so the page can open that list. With the app already on screen
/// the banner still shows (Ahmed, 6 Dec 2026), like a message app's.
///
/// 1.7: the same address also tells a referrer that a friend joined with
/// their code, or that their free month is ready (the server's
/// referral-push). Those carry "r" instead of a list: tapped, the page gets
/// "open" with it and opens Give & get; arriving with the app on screen,
/// the page gets "arrived", so the count there goes up at once.
/// `register({ask: false})` gives the address only if notifications are
/// already allowed, and never puts up iOS's question.
@objc(PushBridgePlugin)
public class PushBridgePlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "PushBridgePlugin"
    public let jsName = "PushBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "register", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "language", returnType: CAPPluginReturnPromise)
    ]

    static let group = "group.io.github.do-productivity.do.shared"
    static let keysAccount = "do.push.keys"
    private var waiting: [CAPPluginCall] = []

    override public func load() {
        bridge?.notificationRouter.pushNotificationHandler = self
        NotificationCenter.default.addObserver(self, selector: #selector(arrived(_:)),
                                               name: .capacitorDidRegisterForRemoteNotifications, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(failed(_:)),
                                               name: .capacitorDidFailToRegisterForRemoteNotifications, object: nil)
    }

    // MARK: the push address

    @objc func register(_ call: CAPPluginCall) {
        let ask = call.getBool("ask") ?? true
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let go = {
                DispatchQueue.main.async {
                    self.waiting.append(call)
                    UIApplication.shared.registerForRemoteNotifications()
                }
            }
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                go()
            case .notDetermined where !ask:
                call.resolve(["granted": false, "asked": false])
            case .notDetermined:
                UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { yes, _ in
                    if yes { go() } else { call.resolve(["granted": false]) }
                }
            default:
                call.resolve(["granted": false])
            }
        }
    }

    @objc private func arrived(_ note: Notification) {
        guard let data = note.object as? Data else { return }
        let token = data.map { String(format: "%02x", $0) }.joined()
        #if DEBUG
        let sandbox = true
        #else
        let sandbox = false
        #endif
        let calls = waiting
        waiting = []
        calls.forEach { $0.resolve(["granted": true, "token": token, "sandbox": sandbox]) }
    }

    @objc private func failed(_ note: Notification) {
        let calls = waiting
        waiting = []
        let why = (note.object as? Error)?.localizedDescription ?? "push is not available"
        calls.forEach { $0.resolve(["granted": true, "token": "", "error": why]) }
    }

    // MARK: the keys the extension reads

    @objc func keys(_ call: CAPPluginCall) {
        let items = (call.getArray("items") as? [[String: Any]]) ?? []
        var clean: [[String: String]] = []
        for it in items.prefix(200) {
            guard let v = it["v"] as? String, let k = it["k"] as? String else { continue }
            clean.append(["v": v, "k": k, "me": (it["me"] as? String) ?? ""])
        }
        let ok = Self.saveKeys(clean)
        call.resolve(["ok": ok])
    }

    static func saveKeys(_ items: [[String: String]]) -> Bool {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "io.github.do-productivity.do.push",
            kSecAttrAccount as String: keysAccount,
            kSecAttrAccessGroup as String: group
        ]
        SecItemDelete(base as CFDictionary)
        if items.isEmpty { return true }
        guard let data = try? JSONSerialization.data(withJSONObject: items) else { return false }
        var add = base
        add[kSecValueData as String] = data
        // readable once the phone has been unlocked after starting, so a push
        // that arrives while it is locked can still be opened; never leaves it
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    @objc func language(_ call: CAPPluginCall) {
        UserDefaults(suiteName: Self.group)?.set(call.getString("code") ?? "", forKey: "do.lang")
        call.resolve()
    }

    // MARK: notifications arriving and tapped

    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        let r = ((notification.request.content.userInfo["do"] as? [String: Any])?["r"] as? String) ?? ""
        if !r.isEmpty { notifyListeners("arrived", data: ["r": r]) }
        return [.banner, .list, .sound]
    }

    public func didReceive(response: UNNotificationResponse) {
        let info = response.notification.request.content.userInfo
        let extra = info["do"] as? [String: Any]
        let v = (extra?["v"] as? String) ?? ""
        let r = (extra?["r"] as? String) ?? ""
        notifyListeners("open", data: ["v": v, "r": r], retainUntilConsumed: true)
    }
}
