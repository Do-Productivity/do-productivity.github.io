import Foundation
import UIKit
import Capacitor
import Security
import LocalAuthentication

/// The few things in Do. that are worth stealing — the GitHub sync token,
/// the cloud session and its refresh token, the calendar feed token, the
/// Microsoft refresh token — kept in the iOS Keychain instead of in the web
/// view's localStorage.
///
/// What this buys, stated exactly:
///
///  - localStorage is a file in the app container. It goes into device
///    backups, and an unencrypted backup on somebody's laptop is the token in
///    plain text. Keychain items stored `ThisDeviceOnly` never leave the
///    phone in any backup and are never synced to iCloud Keychain.
///  - They are encrypted with a key held by the Secure Enclave and are
///    unreadable until the phone has been unlocked once after a restart.
///
/// What it does not buy: script running inside the web view can still ask
/// this plugin for a value, because the app's own script has to. The defence
/// against injected script is the Content-Security-Policy, not this. This
/// closes the at-rest and backup routes; the policy closes the other one.
///
/// Keys are held to the app's own prefix, so the bridge cannot be used as a
/// general-purpose Keychain reader.
@objc(SecureStorePlugin)
public class SecureStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SecureStorePlugin"
    public let jsName = "SecureStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getAll", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cloudGet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cloudSet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cloudRemove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unlock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lockKind", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shield", returnType: CAPPluginReturnPromise)
    ]

    static let service = "io.github.do-productivity.do.secrets"
    static let prefix = "dia_todo_"
    /// A token is a few hundred bytes. Anything far past that is not a token.
    static let maxBytes = 64 * 1024

    private func allowed(_ key: String?) -> String? {
        guard let key = key, key.hasPrefix(Self.prefix), key.count <= 64,
              key.range(of: "^[a-z0-9_]+$", options: .regularExpression) != nil
        else { return nil }
        return key
    }

    @objc func getAll(_ call: CAPPluginCall) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: Self.service,
            kSecMatchLimit as String: kSecMatchLimitAll,
            kSecReturnAttributes as String: true,
            kSecReturnData as String: true
        ]
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        var items: [String: String] = [:]
        if status == errSecSuccess, let rows = out as? [[String: Any]] {
            for row in rows {
                guard let key = row[kSecAttrAccount as String] as? String,
                      let data = row[kSecValueData as String] as? Data,
                      let value = String(data: data, encoding: .utf8) else { continue }
                items[key] = value
            }
        } else if status != errSecItemNotFound {
            call.reject("Keychain read failed (\(status))")
            return
        }
        call.resolve(["items": items])
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let key = allowed(call.getString("key")),
              let value = call.getString("value"),
              let data = value.data(using: .utf8), data.count <= Self.maxBytes else {
            call.reject("Not a key or value this store keeps")
            return
        }
        let match: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: Self.service,
            kSecAttrAccount as String: key
        ]
        // Delete-then-add rather than update: an update keeps the old item's
        // accessibility class, and the class is the point.
        SecItemDelete(match as CFDictionary)
        var add = match
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        add[kSecAttrSynchronizable as String] = false
        let status = SecItemAdd(add as CFDictionary, nil)
        if status == errSecSuccess { call.resolve() }
        else { call.reject("Keychain write failed (\(status))") }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = allowed(call.getString("key")) else {
            call.reject("Not a key this store keeps")
            return
        }
        let match: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: Self.service,
            kSecAttrAccount as String: key
        ]
        let status = SecItemDelete(match as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound { call.resolve() }
        else { call.reject("Keychain delete failed (\(status))") }
    }

    // MARK: The sync key in iCloud Keychain (1.3, only if the person asks)

    /// One item, and only one, may leave this phone: the key to the synced
    /// lists, when its owner has switched on "Keep my key in iCloud
    /// Keychain". Apple then carries it, end-to-end encrypted, to the other
    /// devices on the same Apple Account, so a new iPhone can open the
    /// synced copy without the old one being there to approve it.
    ///
    /// It is the opposite of everything above on purpose, so it is kept
    /// apart: its own service name, one fixed account, and nothing else can
    /// be written here. Off unless chosen; switching it off deletes the item
    /// from iCloud Keychain on every device.
    static let cloudService = "io.github.do-productivity.do.icloud"
    static let cloudAccount = "dia_todo_vault_v1"

    private var cloudMatch: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: Self.cloudService,
            kSecAttrAccount as String: Self.cloudAccount,
            kSecAttrSynchronizable as String: true
        ]
    }

    /// The key Apple brought to this device, if there is one.
    @objc func cloudGet(_ call: CAPPluginCall) {
        var query = cloudMatch
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        if status == errSecSuccess, let data = out as? Data, let value = String(data: data, encoding: .utf8) {
            call.resolve(["value": value])
        } else if status == errSecItemNotFound {
            call.resolve([:])
        } else {
            call.reject("Keychain read failed (\(status))")
        }
    }

    @objc func cloudSet(_ call: CAPPluginCall) {
        guard let value = call.getString("value"),
              let data = value.data(using: .utf8), !data.isEmpty, data.count <= 1024 else {
            call.reject("Not a sync key")
            return
        }
        SecItemDelete(cloudMatch as CFDictionary)
        var add = cloudMatch
        add[kSecValueData as String] = data
        // Not "ThisDeviceOnly": that class is never synced, which would make
        // the switch a lie. Still unreadable until the first unlock.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        let status = SecItemAdd(add as CFDictionary, nil)
        if status == errSecSuccess { call.resolve() }
        else { call.reject("Keychain write failed (\(status))") }
    }

    @objc func cloudRemove(_ call: CAPPluginCall) {
        let status = SecItemDelete(cloudMatch as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound { call.resolve() }
        else { call.reject("Keychain delete failed (\(status))") }
    }

    // MARK: Locked notes (1.8)

    /// Asks the person, through iOS, to prove it is them: Face ID (or Touch
    /// ID, or Optic ID), and the phone's own passcode when that fails. iOS
    /// does all of it; this only hears yes or no. Answers { ok, why } with
    /// why "nopasscode" when the phone has no passcode at all, so nothing
    /// could be locked safely, or "no" for a cancel or a failure.
    @objc func unlock(_ call: CAPPluginCall) {
        let context = LAContext()
        if let cancel = call.getString("cancel"), !cancel.isEmpty { context.localizedCancelTitle = cancel }
        var problem: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &problem) else {
            let noPasscode = (problem?.code == LAError.passcodeNotSet.rawValue)
            call.resolve(["ok": false, "why": noPasscode ? "nopasscode" : "unavailable"])
            return
        }
        let reason = String((call.getString("reason") ?? "Open your locked notes").prefix(120))
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
            DispatchQueue.main.async { call.resolve(["ok": ok, "why": ok ? "" : "no"]) }
        }
    }

    /// Which way this phone proves it is its owner, for the button's words.
    @objc func lockKind(_ call: CAPPluginCall) {
        let context = LAContext()
        var problem: NSError?
        let any = context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &problem)
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        var kind = any ? "passcode" : "none"
        switch context.biometryType {
        case .faceID: kind = "face"
        case .touchID: kind = "touch"
        default:
            if #available(iOS 17.0, *), context.biometryType == .opticID { kind = "optic" }
        }
        if !any { kind = "none" }
        call.resolve(["kind": kind])
    }

    // ── Private (1.8): cover the app-switcher picture while it is open ──
    // iOS takes a picture of the app as it leaves the screen and shows it in
    // the app switcher. While Private is open that picture would show what
    // is in it, so a plain cover goes over the window as Do. stops being
    // active, and comes off when it is active again.
    private var shieldOn = false
    private var cover: UIView?
    private var watching = false

    @objc func shield(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            self.shieldOn = on
            if !self.watching {
                self.watching = true
                let nc = NotificationCenter.default
                nc.addObserver(self, selector: #selector(self.willResign), name: UIApplication.willResignActiveNotification, object: nil)
                nc.addObserver(self, selector: #selector(self.didBecomeActive), name: UIApplication.didBecomeActiveNotification, object: nil)
            }
            // turning it off never lifts a cover that is up: only coming back does,
            // so shutting Private on the way out cannot uncover the picture
            call.resolve()
        }
    }

    @objc private func willResign() {
        guard shieldOn, cover == nil, let window = bridge?.viewController?.view.window else { return }
        let v = UIView(frame: window.bounds)
        v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        v.backgroundColor = UIColor(red: 0.97, green: 0.95, blue: 0.91, alpha: 1)
        let mark = UILabel()
        mark.text = "Do."
        mark.font = UIFont(name: "Georgia-Bold", size: 44) ?? UIFont.boldSystemFont(ofSize: 44)
        mark.textColor = UIColor(red: 0.17, green: 0.16, blue: 0.14, alpha: 1)
        mark.sizeToFit()
        mark.center = CGPoint(x: v.bounds.midX, y: v.bounds.midY)
        mark.autoresizingMask = [.flexibleLeftMargin, .flexibleRightMargin, .flexibleTopMargin, .flexibleBottomMargin]
        v.addSubview(mark)
        window.addSubview(v)
        cover = v
    }

    @objc private func didBecomeActive() { removeCover() }

    private func removeCover() {
        cover?.removeFromSuperview()
        cover = nil
    }

}
