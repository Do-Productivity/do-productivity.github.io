import UserNotifications
import CryptoKit
import Foundation

/// Opens the note in a shared-list push (1.5).
///
/// The server forwards a note it cannot read: who added what, sealed with
/// the shared list's key. The app keeps a copy of each list's key in a
/// Keychain item of the app group (PushBridge.keys); here the note is opened
/// with it and the notification is rewritten: the list's name above,
/// "Lina added “Milk”" below. If anything is missing (the list left, the key
/// not there yet, a note this version does not know) the notification stays
/// as the server sent it: "Something new in a shared list".
///
/// The key is made the way the page makes it (26-private-sync.js, vaultKeys):
/// HKDF-SHA256 of the list's key, salt "do-vault-v1", info "lists", 32 bytes,
/// for AES-GCM. A sealed note is "v1." + base64(12-byte nonce, text, 16-byte tag).
class NotificationService: UNNotificationServiceExtension {
    var handler: ((UNNotificationContent) -> Void)?
    var best: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        handler = contentHandler
        let content = (request.content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
        best = content
        let words = Words.now()
        content.body = words.fallback
        if let extra = request.content.userInfo["do"] as? [String: Any],
           let v = extra["v"] as? String, let n = extra["n"] as? String,
           let held = Self.key(for: v), let note = Self.open(n, k: held.k) {
            let list = (note["l"] as? String) ?? ""
            let who = Self.short((note["w"] as? String) ?? "", 40)
            let texts = ((note["t"] as? [String]) ?? []).map { Self.short($0, 60) }
            let count = max((note["n"] as? Int) ?? texts.count, texts.count)
            let forMe = !held.me.isEmpty && ((note["to"] as? [String]) ?? []).contains(held.me)
            if !list.isEmpty { content.title = Self.short(list, 60) }
            if let first = texts.first {
                if forMe && count == 1 {
                    content.body = words.given.replacingOccurrences(of: "{w}", with: who).replacingOccurrences(of: "{t}", with: first)
                } else if count == 1 {
                    content.body = words.one.replacingOccurrences(of: "{w}", with: who).replacingOccurrences(of: "{t}", with: first)
                } else {
                    let shown = texts.prefix(3).joined(separator: words.comma) + (count > 3 ? "…" : "")
                    content.body = words.many.replacingOccurrences(of: "{w}", with: who)
                        .replacingOccurrences(of: "{n}", with: String(count)).replacingOccurrences(of: "{t}", with: shown)
                }
            }
            content.threadIdentifier = v
        }
        contentHandler(content)
    }

    override func serviceExtensionTimeWillExpire() {
        if let handler = handler, let best = best { handler(best) }
    }

    static func short(_ s: String, _ n: Int) -> String {
        let clean = s.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespaces)
        return clean.count > n ? String(clean.prefix(n - 1)) + "…" : clean
    }

    static func key(for v: String) -> (k: String, me: String)? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "io.github.do-productivity.do.push",
            kSecAttrAccount as String: "do.push.keys",
            kSecAttrAccessGroup as String: "group.io.github.do-productivity.do.shared",
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data,
              let items = try? JSONSerialization.jsonObject(with: data) as? [[String: String]] else { return nil }
        guard let it = items.first(where: { $0["v"] == v }), let k = it["k"] else { return nil }
        return (k, it["me"] ?? "")
    }

    static func open(_ blob: String, k: String) -> [String: Any]? {
        guard blob.hasPrefix("v1."), let raw = Data(base64Encoded: String(blob.dropFirst(3))), raw.count > 28,
              let ikm = Data(base64Encoded: k) else { return nil }
        let key = HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: ikm), salt: Data("do-vault-v1".utf8),
                                         info: Data("lists".utf8), outputByteCount: 32)
        guard let box = try? AES.GCM.SealedBox(combined: raw), let plain = try? AES.GCM.open(box, using: key),
              let obj = try? JSONSerialization.jsonObject(with: plain) as? [String: Any] else { return nil }
        return obj
    }
}

/// The few sentences a shared-list notification needs, in each language Do.
/// speaks. The app says which one it is in (PushBridge.language); otherwise
/// the iPhone's own order of languages decides.
struct Words {
    let one: String, many: String, given: String, fallback: String, comma: String

    static let all: [String: Words] = [
        "en": Words(one: "{w} added “{t}”", many: "{w} added {n} tasks: {t}", given: "{w} gave you “{t}”", fallback: "Something new in a shared list", comma: ", "),
        "ar": Words(one: "جديد من {w}: «{t}»", many: "{n} مهام جديدة من {w}: {t}", given: "مهمة لك من {w}: «{t}»", fallback: "جديد في قائمة مشتركة", comma: "، "),
        "es": Words(one: "{w} añadió «{t}»", many: "{w} añadió {n} tareas: {t}", given: "{w} te asignó «{t}»", fallback: "Novedades en una lista compartida", comma: ", "),
        "fr": Words(one: "{w} a ajouté « {t} »", many: "{w} a ajouté {n} tâches : {t}", given: "{w} vous a confié « {t} »", fallback: "Du nouveau dans une liste partagée", comma: ", "),
        "de": Words(one: "{w} hat „{t}“ hinzugefügt", many: "{w} hat {n} Aufgaben hinzugefügt: {t}", given: "{w} hat dir „{t}“ zugewiesen", fallback: "Neues in einer geteilten Liste", comma: ", "),
        "pt": Words(one: "{w} adicionou “{t}”", many: "{w} adicionou {n} tarefas: {t}", given: "{w} atribuiu “{t}” a você", fallback: "Novidades em uma lista compartilhada", comma: ", "),
        "it": Words(one: "{w} ha aggiunto «{t}»", many: "{w} ha aggiunto {n} attività: {t}", given: "{w} ti ha assegnato «{t}»", fallback: "Novità in un elenco condiviso", comma: ", "),
        "ja": Words(one: "{w}さんが「{t}」を追加しました", many: "{w}さんが{n}件のタスクを追加しました：{t}", given: "{w}さんから「{t}」が割り当てられました", fallback: "共有リストに新しい項目があります", comma: "、"),
        "ko": Words(one: "{w}님이 ‘{t}’ 항목을 추가했습니다", many: "{w}님이 작업 {n}개를 추가했습니다: {t}", given: "{w}님이 ‘{t}’ 항목을 맡겼습니다", fallback: "공유 목록에 새 항목이 있습니다", comma: ", "),
        "zh": Words(one: "{w} 添加了“{t}”", many: "{w} 添加了 {n} 项任务：{t}", given: "{w} 把“{t}”分配给了你", fallback: "共享清单有新内容", comma: "、"),
        "tr": Words(one: "{w} “{t}” ekledi", many: "{w} {n} görev ekledi: {t}", given: "{w} sana “{t}” görevini verdi", fallback: "Paylaşılan bir listede yeni bir şey var", comma: ", ")
    ]

    static func now() -> Words {
        var codes: [String] = []
        if let picked = UserDefaults(suiteName: "group.io.github.do-productivity.do.shared")?.string(forKey: "do.lang"), !picked.isEmpty {
            codes.append(picked)
        }
        codes += Locale.preferredLanguages
        for c in codes {
            let base = String(c.lowercased().prefix(2))
            if let w = all[base] { return w }
        }
        return all["en"]!
    }
}
