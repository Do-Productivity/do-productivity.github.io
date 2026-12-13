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
        // 1.7: news about the person's referral code, not a shared list. The
        // server writes it in English; here it is put in the app's language.
        if let extra = request.content.userInfo["do"] as? [String: Any], let r = extra["r"] as? String {
            let words = RefWords.now()
            let n = (extra["n"] as? Int) ?? Int((extra["n"] as? String) ?? "") ?? 0
            if r == "joined" {
                content.title = words.joinedTitle
                content.body = n > 1 ? words.joinedMany.replacingOccurrences(of: "{n}", with: String(n)) : words.joinedOne
            } else if r == "ready" {
                content.title = words.readyTitle
                content.body = words.readyBody
            }
            contentHandler(content)
            return
        }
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

/// The words of the referral notifications (1.7), in each language Do.
/// speaks; chosen the same way as Words.
struct RefWords {
    let joinedTitle: String, joinedOne: String, joinedMany: String, readyTitle: String, readyBody: String

    static let all: [String: RefWords] = [
        "en": RefWords(joinedTitle: "🎁 A friend just joined with your code",
                       joinedOne: "When they subscribe, you both get a free month.",
                       joinedMany: "That makes {n}. When they subscribe, you both get a free month.",
                       readyTitle: "🎁 Your free month is ready",
                       readyBody: "A friend you invited subscribed. Tap to redeem it in the App Store."),
        "ar": RefWords(joinedTitle: "🎁 انضم صديق للتو برمزك",
                       joinedOne: "عندما يشترك، تحصلان معًا على شهر مجاني.",
                       joinedMany: "أصبح عددهم {n}. عندما يشترك، تحصلان معًا على شهر مجاني.",
                       readyTitle: "🎁 شهرك المجاني جاهز",
                       readyBody: "اشترك صديق دعوته. اضغط لاستبداله في App Store."),
        "es": RefWords(joinedTitle: "🎁 Un amigo acaba de unirse con tu código",
                       joinedOne: "Cuando se suscriba, los dos recibiréis un mes gratis.",
                       joinedMany: "Ya son {n}. Cuando se suscriba, los dos recibiréis un mes gratis.",
                       readyTitle: "🎁 Tu mes gratis está listo",
                       readyBody: "Un amigo al que invitaste se ha suscrito. Toca para canjearlo en el App Store."),
        "fr": RefWords(joinedTitle: "🎁 Un ami vient de s’inscrire avec votre code",
                       joinedOne: "Quand il s’abonnera, vous aurez tous les deux un mois offert.",
                       joinedMany: "Cela fait {n}. Quand il s’abonnera, vous aurez tous les deux un mois offert.",
                       readyTitle: "🎁 Votre mois offert est prêt",
                       readyBody: "Un ami que vous avez invité s’est abonné. Touchez pour l’utiliser dans l’App Store."),
        "de": RefWords(joinedTitle: "🎁 Gerade ist jemand mit deinem Code dazugekommen",
                       joinedOne: "Wenn er ein Abo abschließt, bekommt ihr beide einen Gratismonat.",
                       joinedMany: "Damit sind es {n}. Wenn er ein Abo abschließt, bekommt ihr beide einen Gratismonat.",
                       readyTitle: "🎁 Dein Gratismonat ist bereit",
                       readyBody: "Jemand, den du eingeladen hast, hat ein Abo abgeschlossen. Tippe, um ihn im App Store einzulösen."),
        "pt": RefWords(joinedTitle: "🎁 Um amigo acabou de entrar com seu código",
                       joinedOne: "Quando ele assinar, vocês dois ganham um mês grátis.",
                       joinedMany: "Já são {n}. Quando ele assinar, vocês dois ganham um mês grátis.",
                       readyTitle: "🎁 Seu mês grátis está pronto",
                       readyBody: "Um amigo que você convidou assinou. Toque para resgatar na App Store."),
        "it": RefWords(joinedTitle: "🎁 Un amico si è appena unito con il tuo codice",
                       joinedOne: "Quando si abbonerà, avrete entrambi un mese gratis.",
                       joinedMany: "Ora sono {n}. Quando si abbonerà, avrete entrambi un mese gratis.",
                       readyTitle: "🎁 Il tuo mese gratis è pronto",
                       readyBody: "Un amico che hai invitato si è abbonato. Tocca per riscattarlo nell’App Store."),
        "ja": RefWords(joinedTitle: "🎁 友達があなたのコードで参加しました",
                       joinedOne: "友達が登録すると、2人とも1か月無料になります。",
                       joinedMany: "これで{n}人です。友達が登録すると、2人とも1か月無料になります。",
                       readyTitle: "🎁 無料の1か月分が届きました",
                       readyBody: "招待した友達が登録しました。タップしてApp Storeで引き換えましょう。"),
        "ko": RefWords(joinedTitle: "🎁 친구가 방금 내 코드로 참여했어요",
                       joinedOne: "친구가 구독하면 둘 다 한 달 무료예요.",
                       joinedMany: "이제 {n}명이에요. 친구가 구독하면 둘 다 한 달 무료예요.",
                       readyTitle: "🎁 무료 한 달이 준비됐어요",
                       readyBody: "초대한 친구가 구독했어요. 탭해서 App Store에서 사용하세요."),
        "zh": RefWords(joinedTitle: "🎁 一位朋友刚刚用你的代码加入了",
                       joinedOne: "对方订阅后，你们都会获得一个月免费。",
                       joinedMany: "现在已有 {n} 位朋友加入。对方订阅后，你们都会获得一个月免费。",
                       readyTitle: "🎁 你的免费一个月已就绪",
                       readyBody: "你邀请的朋友已订阅。轻点即可在 App Store 兑换。"),
        "tr": RefWords(joinedTitle: "🎁 Bir arkadaşın kodunla katıldı",
                       joinedOne: "Abone olduğunda ikiniz de bir ay ücretsiz alırsınız.",
                       joinedMany: "Böylece {n} kişi oldu. Abone olduğunda ikiniz de bir ay ücretsiz alırsınız.",
                       readyTitle: "🎁 Ücretsiz ayın hazır",
                       readyBody: "Davet ettiğin bir arkadaşın abone oldu. App Store’da kullanmak için dokun.")
    ]

    static func now() -> RefWords {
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
