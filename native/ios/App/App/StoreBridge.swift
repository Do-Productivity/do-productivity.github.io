import Foundation
import Capacitor
import StoreKit
import SwiftUI
import Security

// MARK: - What is for sale

/// What Do. sells, and what it gives away. The identifiers are the contract
/// with App Store Connect: the products created there must carry exactly
/// these.
///
/// Two plans are for sale, both subscriptions in one group. The monthly plan
/// is deliberately the worse deal: it is on the screen so that the yearly
/// price beside it reads as the obvious one, a year for less than four months
/// of paying by the month.
///
/// The lifetime product is not for sale and never appears as something to
/// buy. It exists so that a founding member's free Apple offer code has
/// something to redeem: the code is entered in the App Store, Apple records a
/// real purchase at no charge, and the entitlement below sees it like any
/// other.
enum Plan {
    static let monthly = "io.github.doproductivity.do.monthly"     // auto-renewing, one month: $2.99
    static let yearly = "io.github.doproductivity.do.yearly"       // auto-renewing, one year: $9.99
    static let lifetime = "io.github.doproductivity.do.lifetime"   // non-consumable, founding members only, by Apple offer code
    // The team plan (1.3): the personal plan and, on top of it, sharing lists
    // with people as their owner. The people invited join free. Same
    // subscription group as the two above and ranked over them there, so
    // Apple treats moving from personal to team as an upgrade.
    static let teamMonthly = "io.github.doproductivity.do.team.monthly"   // auto-renewing, one month: $5.99
    static let teamYearly = "io.github.doproductivity.do.team.yearly"     // auto-renewing, one year: $19.99
    /// The personal plans. "For sale" keeps its first meaning on purpose: a
    /// purchase of one of these is what a friend's referral is counted on,
    /// and the server that checks it knows these two products and no others.
    static let forSale: Set<String> = [monthly, yearly]
    static let team: Set<String> = [teamMonthly, teamYearly]
    static let all: Set<String> = [monthly, yearly, lifetime, teamMonthly, teamYearly]
}

/// What the two plans are meant to cost, for the one moment the App Store
/// cannot say: before the products exist there. These figures are drawn only
/// on the preview below, which cannot buy anything and disappears the day
/// `Store.enforced` is switched on. A price anybody can pay always comes from
/// StoreKit, in the buyer's own currency.
enum Intended {
    // The same two figures everywhere: Apple turns them into each country's
    // own currency, and no country has a price of its own.
    static let monthly: (text: String, value: Double) = ("$2.99", 2.99)
    static let yearly: (text: String, value: Double) = ("$9.99", 9.99)
    static let teamMonthly: (text: String, value: Double) = ("$5.99", 5.99)
    static let teamYearly: (text: String, value: Double) = ("$19.99", 19.99)

    /// "A year for less than 4 months of the monthly plan", worked out from
    /// the two prices on the screen — so it is true in every currency, or it
    /// is not said at all. (Until 1.6 the yearly card said this; since 1.7 it
    /// shows its saving instead, see `Saving`.)
    static func worth(yearly: Double, monthly: Double) -> String? {
        guard monthly > 0, yearly > monthly, yearly < monthly * 12 else { return nil }
        let ratio = yearly / monthly
        let whole = ratio.rounded(.up)
        return whole == ratio ? "A year for the price of \(Int(whole)) months"
                              : "A year for less than \(Int(whole)) months of the monthly plan"
    }
}

// MARK: - What the yearly plan saves

/// What a year of the yearly plan saves beside twelve months of the monthly
/// one (1.7): "SAVE 72%", "Just $0.83 a month", and $35.88 struck through.
/// All three are worked out from the two prices StoreKit gave for this
/// storefront, so they are true in every currency; when the two prices do
/// not make a saving (or are not a year and a month), none of them is said.
/// The percentage is rounded down, so it never claims more than is true.
struct Saving: Equatable {
    /// the whole percent saved, rounded down
    let percent: Int
    /// the yearly price spread over twelve months, in the store's currency
    let perMonth: String
    /// twelve months of the monthly price, to strike through
    let twelveMonths: String

    static func of(yearly: Decimal, monthly: Decimal, format: (Decimal) -> String) -> Saving? {
        guard monthly > 0, yearly > monthly else { return nil }
        let twelve = monthly * 12
        guard yearly < twelve else { return nil }
        var share = (twelve - yearly) * 100 / twelve
        var whole = Decimal()
        NSDecimalRound(&whole, &share, 0, .down)
        let percent = NSDecimalNumber(decimal: whole).intValue
        guard percent >= 1, percent < 100 else { return nil }
        return Saving(percent: percent, perMonth: format(yearly / 12), twelveMonths: format(twelve))
    }

    /// From the App Store's products, in the buyer's own currency, each
    /// figure rounded the way that currency is written.
    static func of(yearly: Product?, monthly: Product?) -> Saving? {
        guard let yearly, let monthly,
              let y = yearly.subscription?.subscriptionPeriod, y.unit == .year, y.value == 1,
              let m = monthly.subscription?.subscriptionPeriod, m.unit == .month, m.value == 1,
              yearly.priceFormatStyle.currencyCode == monthly.priceFormatStyle.currencyCode
        else { return nil }
        let style = yearly.priceFormatStyle.rounded(rule: .toNearestOrAwayFromZero)
        return of(yearly: yearly.price, monthly: monthly.price) { $0.formatted(style) }
    }

    /// For the test-build preview, from the intended dollar prices.
    static func intended(yearly: Double, monthly: Double) -> Saving? {
        guard let y = Decimal(string: String(format: "%.2f", yearly)),
              let m = Decimal(string: String(format: "%.2f", monthly)) else { return nil }
        let usd = Decimal.FormatStyle.Currency(code: "USD", locale: Locale(identifier: "en_US"))
            .rounded(rule: .toNearestOrAwayFromZero)
        return of(yearly: y, monthly: m) { $0.formatted(usd) }
    }
}

// MARK: - The free plan

/// 1.5: there are no free days any more. Without a plan Do. is free for good
/// with one list (Personal), the calendar, notes and one scheduled task; a
/// plan opens every other list and more scheduled tasks. What counts as
/// "one" is drawn in the web layer (membership.js, freeBlock), which is told
/// only whether everything is open.
///
/// (Until 1.4 a fourteen-day clock lived here, in the Keychain. Its two
/// entries are left where they are, unread; they hold nothing but dates.)

// MARK: - The store

/// Who has paid, decided here and nowhere else.
///
/// The web layer is told the answer and may draw it; it is never asked. A
/// boolean in JavaScript is a boolean anybody with a web inspector can set,
/// so nothing in `index.html` is ever the source of this.
///
/// "Paid" means StoreKit 2 handed over a transaction it has verified against
/// Apple's signature, for one of our products, that has not been refunded
/// or revoked and — for a subscription — has not lapsed.
@MainActor
final class Store: ObservableObject {
    static let shared = Store()

    /// The one switch. While this is false nothing is ever locked: the plans
    /// can be shown, but the free plan holds nothing back. It became true in the release that ships with the products
    /// live in App Store Connect, and not before — an enforced paywall with
    /// nothing purchasable behind it is a locked door with no key.
    ///
    /// A test build (installed over the cable, or run in the simulator) is
    /// never locked. It talks to Apple's test store, which knows nothing of
    /// what was bought or redeemed in the real one, so a founding member's
    /// own phone was once told its free days had ended (1.4). The build that goes to Apple is a Release build and
    /// keeps the lock.
    #if DEBUG
    static let enforced = false
    #else
    static let enforced = true
    #endif

    enum Load { case loading, ready, unavailable }

    @Published private(set) var products: [Product] = []
    /// The two team plans, when the App Store has them.
    @Published private(set) var teamProducts: [Product] = []
    @Published private(set) var owned: Set<String> = []
    @Published private(set) var load: Load = .loading
    @Published var busy: String?
    @Published var note: String?

    var changed: (() -> Void)?
    /// A subscription was just bought: its JWS, exactly as Apple signed it.
    /// The web layer passes it on for a referral; the server checks Apple's
    /// signature and believes nothing else.
    var purchased: ((String, String) -> Void)?
    /// The signed transaction behind the current subscription, so a referral
    /// that could not be sent at the moment of purchase can be sent later.
    private(set) var subscriptionJws: (jws: String, product: String)?
    /// When the team plan that is running now runs out, if one is running.
    private(set) var teamEnds: Date?
    /// A friend's referral code waiting for the purchase, shown on the plans.
    @Published var referral: String?
    var askReferral: (() -> Void)?
    /// 1.9: the plans a friend's code lets start with a free month: the web
    /// layer says the server has a code for them, and Apple says this person
    /// has never subscribed (only new subscribers can redeem one).
    @Published var freePlans: Set<String> = []
    /// "Start my free month" was tapped: the web layer is fetching the code.
    @Published var freeBusy = false
    var askFree: ((String) -> Void)?
    private var updates: Task<Void, Never>?

    func start() {
        guard updates == nil else { return }
        // Purchases that complete outside the app — approved by a parent,
        // bought on another device, renewed, refunded — arrive here.
        updates = Task { [weak self] in
            for await result in Transaction.updates {
                if case .verified(let t) = result {
                    await t.finish()
                    if Plan.forSale.contains(t.productID), t.revocationDate == nil {
                        await MainActor.run { self?.purchased?(result.jwsRepresentation, t.productID) }
                    }
                }
                await self?.refresh()
            }
        }
        Task {
            await refresh()
            await loadProducts()
        }
    }

    func refresh() async {
        var mine = Set<String>()
        var signed: (jws: String, product: String)?
        var teamUntil: Date?
        for await result in Transaction.currentEntitlements {
            // .unverified is dropped on the floor: it means the signature did
            // not check out, which is exactly the case this exists to refuse.
            guard case .verified(let t) = result else { continue }
            guard Plan.all.contains(t.productID), t.revocationDate == nil else { continue }
            // No check of the expiry date here, on purpose. Apple lists a
            // subscription among the current entitlements while it is paid
            // for AND while a failed renewal is being retried (the billing
            // grace period, 16 days for Do.). In that time the last paid
            // period has already ended, so judging by its date locked out
            // somebody whose card had merely bounced. A subscription that
            // has really lapsed is not in this list at all.
            mine.insert(t.productID)
            if Plan.forSale.contains(t.productID) { signed = (result.jwsRepresentation, t.productID) }
            if Plan.team.contains(t.productID) {
                // covered at least until now for as long as Apple says so
                let end = max(t.expirationDate ?? Date(), Date())
                if end > (teamUntil ?? .distantPast) { teamUntil = end }
            }
        }
        subscriptionJws = signed
        teamEnds = teamUntil
        let was = owned
        owned = mine
        if was != mine { changed?() }
    }

    func loadProducts() async {
        load = .loading
        do {
            // Only the plans are asked for: the founding members' product
            // is not for sale, so it is never put on the screen.
            let found = try await Product.products(for: Plan.forSale.union(Plan.team))
            // yearly first: it is the one most people should take
            products = found.filter { Plan.forSale.contains($0.id) }.sorted { a, _ in a.id == Plan.yearly }
            teamProducts = found.filter { Plan.team.contains($0.id) }.sorted { a, _ in a.id == Plan.teamYearly }
            load = products.isEmpty ? .unavailable : .ready
        } catch {
            products = []
            teamProducts = []
            load = .unavailable
        }
        changed?()
    }

    /// Of the plans the web layer offered free, those Apple would give this
    /// person: only someone who never subscribed to Do. is a new subscriber.
    func checkFree(_ wanted: Set<String>) async {
        guard !wanted.isEmpty else { freePlans = []; return }
        if load != .ready { await loadProducts() }
        var ok: Set<String> = []
        for p in products where wanted.contains(p.id) {
            if let sub = p.subscription, await sub.isEligibleForIntroOffer { ok.insert(p.id) }
        }
        freePlans = ok
    }

    /// "Start my free month": the web layer takes a code from the server and
    /// opens Apple's redeem page with it; freeResult says how that went.
    func startFree(_ product: Product) {
        guard busy == nil, !freeBusy else { return }
        freeBusy = true
        note = nil
        askFree?(product.id == Plan.yearly ? "yearly" : "monthly")
        // never stuck: no answer in 15 seconds and the button works again
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 15_000_000_000)
            self?.freeBusy = false
        }
    }

    func buy(_ product: Product) async {
        guard busy == nil else { return }
        busy = product.id
        note = nil
        defer { busy = nil }
        do {
            switch try await purchase(product) {
            case .success(let result):
                if case .verified(let t) = result {
                    await t.finish()
                    Analytics.purchased(product)
                    await refresh()
                    if Plan.forSale.contains(t.productID) { purchased?(result.jwsRepresentation, t.productID) }
                } else {
                    note = "Apple could not confirm that purchase, so nothing was unlocked and nothing was charged to keep."
                }
            case .pending:
                note = "Waiting for approval. Do. will unlock by itself when it comes through."
            case .userCancelled:
                break
            @unknown default:
                break
            }
        } catch {
            note = "The purchase did not go through. Nothing was charged."
        }
    }

    /// The purchase sheet is shown over the window the person is looking at.
    /// Since iOS 17 StoreKit wants to be told which one; without it the call
    /// can wait for a sheet that never appears.
    private func purchase(_ product: Product) async throws -> Product.PurchaseResult {
        if #available(iOS 17.0, *) {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            if let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first {
                return try await product.purchase(confirmIn: scene)
            }
        }
        return try await product.purchase()
    }

    func restore() async {
        guard busy == nil else { return }
        busy = "restore"
        note = nil
        defer { busy = nil }
        do {
            try await AppStore.sync()
            await refresh()
            if owned.isEmpty { note = "No earlier purchase was found for this Apple ID." }
        } catch {
            // the person cancelled the sign-in sheet; nothing to say
        }
    }

    /// A founding seat or a team plan: may share a list with people as its owner.
    var hasTeam: Bool { owned.contains(Plan.lifetime) || !owned.isDisjoint(with: Plan.team) }

    /// How long the lists this person shares are covered for. The owner's
    /// phone writes this date into each list it shares, and the people in it
    /// can go on adding until it passes. A team plan covers to the day it
    /// next renews; a founding seat (and a test build) a year from today,
    /// said again every time the app is opened.
    private func teamCover() -> Double {
        if owned.contains(Plan.lifetime) || !Store.enforced {
            return Date().addingTimeInterval(365 * 86_400).timeIntervalSince1970 * 1000
        }
        return (teamEnds?.timeIntervalSince1970 ?? 0) * 1000
    }

    // What the web layer is told.
    func status() -> [String: Any] {
        let state: String
        if owned.contains(Plan.lifetime) { state = "lifetime" }
        else if !owned.isDisjoint(with: Plan.forSale.union(Plan.team)) { state = "subscribed" }
        else { state = "free" }
        return [
            "state": state,
            "plan": owned.contains(Plan.lifetime) ? "founding"
                : owned.contains(Plan.teamYearly) ? "team-yearly"
                : owned.contains(Plan.teamMonthly) ? "team-monthly"
                : owned.contains(Plan.yearly) ? "yearly" : owned.contains(Plan.monthly) ? "monthly" : "",
            // everything open: a plan, a founding seat, or a test build
            "entitled": state != "free" || !Store.enforced,
            // May this person share a list with people as its owner (1.3)?
            // A team plan or a founding seat. Test builds are never held back.
            "team": hasTeam || !Store.enforced,
            "teamUntil": teamCover(),
            "teamReady": !teamProducts.isEmpty,
            "enforced": Store.enforced,
            "storeReady": load == .ready
        ]
    }
}

// MARK: - The bridge

@objc(StoreBridgePlugin)
public class StoreBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StoreBridgePlugin"
    public let jsName = "StoreBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showPlans", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "receipt", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pastedReferral", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "freeResult", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        Task { @MainActor [weak self] in
            Store.shared.changed = { [weak self] in
                self?.notifyListeners("entitlement", data: Store.shared.status())
            }
            Store.shared.purchased = { [weak self] jws, product in
                self?.notifyListeners("purchase", data: ["jws": jws, "product": product])
            }
            Store.shared.askReferral = { [weak self] in
                self?.notifyListeners("askReferral", data: [:])
            }
            Store.shared.askFree = { [weak self] plan in
                self?.notifyListeners("freeMonth", data: ["plan": plan])
            }
            Store.shared.start()
            #if DEBUG
            // For pictures of the plans in the simulator: launched with
            // `-DoPlansPreview personal` (or `team`), a test build opens the
            // screen by itself. Never in the build that goes to Apple.
            if let kind = UserDefaults.standard.string(forKey: "DoPlansPreview") {
                try? await Task.sleep(nanoseconds: 2_500_000_000)
                // `personal-free`: as a friend with a code sees it (1.9)
                if kind == "personal-free" {
                    Store.shared.referral = "K7P2-QX9M"
                    await Store.shared.checkFree([Plan.monthly, Plan.yearly])
                }
                guard let host = self?.bridge?.viewController, host.presentedViewController == nil else { return }
                let sheet = UIHostingController(rootView: PlansView(store: Store.shared, team: kind == "team") { [weak host] in
                    host?.dismiss(animated: true)
                })
                sheet.modalPresentationStyle = .pageSheet
                sheet.view.backgroundColor = UIColor(Palette.paper)
                host.present(sheet, animated: false)
            }
            #endif
        }
    }

    /// 1.9: how "Start my free month" went. ok: Apple's redeem page is open.
    /// Not ok (no codes left, no connection): the plans are shown as they
    /// were before 1.9, pay first and the free month comes after.
    @objc func freeResult(_ call: CAPPluginCall) {
        let ok = call.getBool("ok") ?? false
        Task { @MainActor in
            Store.shared.freeBusy = false
            if !ok {
                Store.shared.freePlans = []
                Store.shared.note = WL.t("A free first month could not be started just now. You can subscribe below, and your free month comes straight after.")
            }
            call.resolve()
        }
    }

    /// A friend's referral link, left on the clipboard by the web page's
    /// "Copy the code and get Do." button just before the App Store (1.7).
    /// Asked once, on the very first open. Whether the clipboard holds a web
    /// address is checked without reading it (no prompt); only then is it
    /// read, which shows Apple's one "Allow Paste" question. Answers the
    /// 8-character code found after #ref=, or nothing.
    @objc func pastedReferral(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let board = UIPasteboard.general
            guard board.hasStrings || board.hasURLs else { call.resolve([:]); return }
            board.detectPatterns(for: [.probableWebURL]) { result in
                guard case .success(let found) = result, found.contains(.probableWebURL) else {
                    call.resolve([:]); return
                }
                DispatchQueue.main.async {
                    let text = board.url?.absoluteString ?? board.string ?? ""
                    guard text.contains("do-productivity.github.io"),
                          let r = text.range(of: "#ref=([A-Za-z0-9-]{8,12})", options: .regularExpression) else {
                        call.resolve([:]); return
                    }
                    let code = String(text[r].dropFirst(5))
                    call.resolve(["code": code])
                }
            }
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        Task { @MainActor in
            await Store.shared.refresh()
            call.resolve(Store.shared.status())
        }
    }

    /// There is deliberately no `purchase(productId)` method. Buying happens
    /// on a native screen the person can see and Apple's own payment sheet;
    /// the web layer can open that screen and cannot do anything else.
    @objc func showPlans(_ call: CAPPluginCall) {
        let ref = call.getString("ref")
        // "team" opens on the team plans: asked for when somebody without one
        // taps "Share with people".
        let team = call.getString("kind") == "team"
        // 1.9: the plans the server can start with a free month, "monthly,yearly"
        let free = Set((call.getString("free") ?? "").split(separator: ",").compactMap { w -> String? in
            w == "yearly" ? Plan.yearly : w == "monthly" ? Plan.monthly : nil })
        Task { @MainActor in
            Store.shared.referral = (ref?.isEmpty == false) ? ref : nil
            Store.shared.freePlans = []
            Store.shared.freeBusy = false
            if !team, Store.shared.referral != nil, !free.isEmpty { Task { await Store.shared.checkFree(free) } }
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else {
                call.resolve(Store.shared.status())
                return
            }
            let sheet = UIHostingController(rootView: PlansView(store: Store.shared, team: team) { [weak host] in
                host?.dismiss(animated: true)
            })
            sheet.modalPresentationStyle = .pageSheet
            sheet.view.backgroundColor = UIColor(Palette.paper)
            host.present(sheet, animated: true)
            if Store.shared.load != .ready { await Store.shared.loadProducts() }
            call.resolve(Store.shared.status())
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        Task { @MainActor in
            await Store.shared.restore()
            call.resolve(Store.shared.status())
        }
    }

    /// The signed transaction behind the current subscription, if there is one.
    @objc func receipt(_ call: CAPPluginCall) {
        Task { @MainActor in
            await Store.shared.refresh()
            if let s = Store.shared.subscriptionJws {
                call.resolve(["jws": s.jws, "product": s.product])
            } else {
                call.resolve([:])
            }
        }
    }

    /// Apple's own rating prompt, and only that. When to ask is decided by
    /// the app (a week of use, a few tasks ticked, nothing else on screen);
    /// whether it is actually shown is Apple's call, which allows it a few
    /// times a year and not at all if the person has switched it off.
    /// Answers `asked: false` when there was no screen to ask on or another
    /// sheet was up, so the app can leave it for a better moment.
    @objc func requestReview(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let host = self.bridge?.viewController,
                  host.presentedViewController == nil,
                  let scene = host.view.window?.windowScene,
                  scene.activationState == .foregroundActive
            else {
                call.resolve(["asked": false])
                return
            }
            if #available(iOS 16.0, *) {
                AppStore.requestReview(in: scene)
            } else {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve(["asked": true])
        }
    }

    /// Cancelling has to be as easy as subscribing. This opens Apple's own
    /// subscriptions page, where it is two taps.
    @objc func manage(_ call: CAPPluginCall) {
        Task { @MainActor in
            if let url = URL(string: "https://apps.apple.com/account/subscriptions") {
                await UIApplication.shared.open(url)
            }
            call.resolve()
        }
    }
}

// MARK: - The screen

enum Palette {
    // light and dark (1.5), the same values as the page's stylesheet
    static let paper = Color(UIColor.doPaper)
    static let card = Color(UIColor.paired(light: 0xfffdf7, dark: 0x24201b))
    static let ink = Color(UIColor.paired(light: 0x2b2620, dark: 0xede6d9))
    static let inkSoft = Color(UIColor.paired(light: 0x6b6259, dark: 0xb4aa9b))
    static let rule = Color(UIColor.paired(light: 0xd9d2c2, dark: 0x3e3830))
    static let red = Color(UIColor.paired(light: 0xc8553d, dark: 0xe2765f))
    static let green = Color(UIColor.paired(light: 0x4a8a5c, dark: 0x74b585))
}

/// The plans, drawn natively.
///
/// Every price on this screen comes from StoreKit, in the buyer's own
/// currency — none is typed into the app, so the screen cannot promise one
/// figure and charge another. There is no card field here or anywhere else
/// in Do.: Continue hands over to Apple's payment sheet.
///
/// 1.7: the screen is an offer rather than a list of points. The free plan
/// stands next to a plan, row by row; the yearly plan shows what it saves
/// beside paying monthly; real uses are shown as chips; and the team plan
/// has a tab of its own. Tapping a plan only picks it. The one thing that
/// starts a purchase is a tap on Continue, so nothing is bought by a stray
/// key press, a change of focus or a tap that lands while the screen moves.
struct PlansView: View {
    @ObservedObject var store: Store
    /// Which plans are on the screen: the personal ones, or the team ones.
    @State private var team: Bool
    /// Which of the two plans on the screen is picked: the yearly one unless
    /// the person picks the monthly one.
    @State private var yearly = true
    /// Continue does nothing until this moment: for a little while after the
    /// screen appears and after a tab is changed, while things are still
    /// moving under the finger.
    @State private var armedAt = Date.distantFuture
    @Environment(\.dynamicTypeSize) private var typeSize
    let close: () -> Void

    init(store: Store, team: Bool = false, close: @escaping () -> Void) {
        self.store = store
        self._team = State(initialValue: team)
        self.close = close
    }

    private var status: [String: Any] { store.status() }
    private var state: String { status["state"] as? String ?? "free" }
    private var founding: Bool { store.owned.contains(Plan.lifetime) }
    private var ownsTeam: Bool { !store.owned.isDisjoint(with: Plan.team) }
    /// From the largest text sizes on, a row of the table is laid out from
    /// top to bottom, because side by side it would be one word wide.
    private var stacked: Bool { typeSize.isAccessibilitySize }

    var body: some View {
        ScrollViewReader { scroll in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Color.clear.frame(height: 0).id("top")
                    HStack {
                        Spacer()
                        Button(action: close) {
                            Text(WL.t("Close"))
                                .font(.subheadline.weight(.bold))
                                .foregroundColor(Palette.ink)
                                .padding(.horizontal, 16).padding(.vertical, 9)
                                .background(Capsule().fill(Palette.ink.opacity(0.08)))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.top, 16)

                    // A founding seat has everything: there is nothing to
                    // choose between, so there are no tabs.
                    if !founding { tabs.padding(.top, 10) }

                    title.padding(.top, 16)
                    Text(WL.t(subtitle))
                        .font(.subheadline)
                        .foregroundColor(Palette.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 6)

                    // 1.9: a friend's code sits above the prices, where it is
                    // seen before anything is chosen (Ahmed, 20 Dec 2026: "the
                    // referral code should be up not down").
                    if !team { referralLine.padding(.top, 14).id("referral") }

                    // The prices and the one Continue button come first, so
                    // they are on the first screen without scrolling (Ahmed,
                    // 12 Dec 2026); what a plan adds follows, for anyone who
                    // wants the reasons before deciding.
                    offer(area).padding(.top, 16).id("plans")

                    if let note = store.note {
                        Text(WL.t(note))
                            .font(.subheadline)
                            .foregroundColor(Palette.red)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.top, 12)
                    }

                    if team {
                        table(Self.teamRows, columns: false).padding(.top, 20).id("compare")
                        chips(Self.sharing).padding(.top, 14)
                    } else {
                        table(Self.personalRows, columns: true).padding(.top, 20).id("compare")
                    }

                    if !team {
                        heading("People use more lists for").padding(.top, 24).id("uses")
                        chips(Self.listUses).padding(.top, 10)
                        heading("And scheduled tasks for").padding(.top, 18)
                        chips(Self.repeatUses).padding(.top, 10)
                    }

                    // One way across, each way: the other pair of plans.
                    if !founding {
                        Button {
                            switchTo(team: !team)
                        } label: {
                            Text(WL.t(team ? "Only for yourself? See the personal plan"
                                           : "Sharing lists with people? See the team plan"))
                                .font(.subheadline.weight(.semibold))
                                .foregroundColor(Palette.ink)
                                .underline()
                                .multilineTextAlignment(.leading)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.vertical, 10)
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 14)
                        .disabled(store.busy != nil)
                    }

                    Button {
                        Task { await store.restore() }
                    } label: {
                        HStack(spacing: 8) {
                            if store.busy == "restore" { ProgressView() }
                            Text(WL.t("Restore purchases"))
                                .font(.subheadline.weight(.semibold))
                                .foregroundColor(Palette.ink)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 6)
                    .disabled(store.busy != nil)

                    Text(WL.t("Your lists are yours either way. Without a plan, everything you have written stays: you can read it, tick it off and export it. Both plans renew automatically, each month or each year, until you cancel, which you can do at any time in Settings › Apple Account › Subscriptions. Payment is taken by Apple; Do. never sees a card."))
                        .font(.caption)
                        .foregroundColor(Palette.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 8)

                    // A subscription screen has to carry these two, where they can be opened.
                    HStack(spacing: 18) {
                        Link(WL.t("Terms of Use"), destination: URL(string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")!)
                        Link(WL.t("Privacy Policy"), destination: URL(string: "https://do-productivity.github.io/privacy/")!)
                    }
                    .font(.caption.weight(.semibold))
                    .tint(Palette.ink)
                    .padding(.top, 10)
                    .padding(.bottom, 30)
                }
                .padding(.horizontal, 20)
                // on a wide screen (the open iPhone Duo) a line stays readable
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
            .onChange(of: team) { _ in
                withAnimation(.easeOut(duration: 0.2)) { scroll.scrollTo("top", anchor: .top) }
            }
            #if DEBUG
            // pictures of the lower part, in a test build only: `-DoPlansPreviewAt plans`
            .onAppear {
                if let at = UserDefaults.standard.string(forKey: "DoPlansPreviewAt") {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { scroll.scrollTo(at, anchor: .top) }
                }
            }
            #endif
        }
        .background(Palette.paper.ignoresSafeArea())
        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
        .onAppear { armedAt = Date().addingTimeInterval(0.6) }
    }

    private func switchTo(team: Bool) {
        guard self.team != team else { return }
        store.note = nil
        self.team = team
        yearly = true
        armedAt = Date().addingTimeInterval(0.6)
    }

    // MARK: The top

    private var tabs: some View {
        HStack(spacing: 0) {
            tab("Just me", on: !team) { switchTo(team: false) }
            tab("With people", on: team) { switchTo(team: true) }
        }
        .padding(3)
        .background(RoundedRectangle(cornerRadius: 12).fill(Palette.ink.opacity(0.07)))
        .disabled(store.busy != nil)
    }

    private func tab(_ label: String, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(WL.t(label))
                .font(.subheadline.weight(.semibold))
                .foregroundColor(on ? Palette.ink : Palette.inkSoft)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: 36)
                .padding(.vertical, 2)
                .background(
                    RoundedRectangle(cornerRadius: 9)
                        .fill(on ? Palette.card : Color.clear)
                        .shadow(color: Color.black.opacity(on ? 0.08 : 0), radius: 2, y: 1)
                )
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private var title: some View {
        (Text(WL.t(team ? "Share lists with your people" : "Do more with Do")).foregroundColor(Palette.ink)
            + Text(".").foregroundColor(Palette.red))
            .font(.system(.title, design: .serif).weight(.bold))
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }

    private var subtitle: String {
        if team {
            if founding { return "Founding member. Sharing with people is included." }
            if ownsTeam { return "You have the team plan. Thank you." }
            return "Everyone you invite joins free. Each shared list is locked with its own key."
        }
        switch state {
        case "lifetime": return "Founding member. Yours for good. Thank you."
        case "subscribed": return ownsTeam ? "You have the team plan. Thank you." : "You are subscribed. Thank you."
        default: return "You are on the free plan. Here is what a plan opens up."
        }
    }

    // MARK: Free next to a plan

    private enum Mark { case text(String), none, yes }
    private struct Row {
        let title: String
        var sub: String? = nil
        var free: Mark = .yes
        var plan: Mark = .yes
        /// the rows where the two differ are tinted
        var differs = false
    }

    // What the free plan really holds back is decided in membership.js
    // (freeBlock): one list, Personal, with five to-dos in all (1.9); one scheduled task; notes, the
    // calendar, reminders, widgets and sync are never held back. A task in
    // a list can repeat on the free plan too, so the second row counts
    // scheduled tasks, which is what the limit counts.
    private static let personalRows: [Row] = [
        // 1.9: Personal on the free plan takes five to-dos in all (freeMade)
        Row(title: "To-dos", sub: "Everything you need to get done", free: .text("5"), plan: .text("Unlimited"), differs: true),
        Row(title: "Lists", sub: "Work, Shopping, Family, a trip\u{2026}", free: .text("1"), plan: .text("Unlimited"), differs: true),
        Row(title: "Scheduled tasks", sub: "Meds 9 AM & 9 PM, rent, bills, bins", free: .text("1"), plan: .text("Unlimited"), differs: true),
        Row(title: "Every list beside your calendar", sub: "Your whole week on one screen", free: .none, plan: .yes, differs: true),
        Row(title: "Reminders, widgets, notes, calendar"),
        Row(title: "Sync, and your lists stay private")
    ]
    // What the team plan adds to the personal one.
    private static let teamRows: [Row] = [
        Row(title: "Give a task to someone", sub: "See who has what, and when it is done", differs: true),
        Row(title: "A notification when something is added", differs: true),
        Row(title: "Everything in the personal plan")
    ]

    @ScaledMetric(relativeTo: .subheadline) private var freeWidth: CGFloat = 44
    @ScaledMetric(relativeTo: .subheadline) private var planWidth: CGFloat = 84

    private func table(_ rows: [Row], columns: Bool) -> some View {
        VStack(spacing: 0) {
            if columns && !stacked {
                HStack(spacing: 8) {
                    Spacer(minLength: 0)
                    Text(WL.t("Free")).kerning(0.8).foregroundColor(Palette.inkSoft).frame(width: freeWidth)
                    Text(WL.t("Plan")).kerning(0.8).foregroundColor(Palette.red).frame(width: planWidth)
                }
                .font(.caption2.weight(.heavy))
                .textCase(.uppercase)
                .padding(.horizontal, 14).padding(.vertical, 9)
                .background(Palette.paper.opacity(0.6))
                .accessibilityHidden(true)
                rule
            }
            ForEach(rows.indices, id: \.self) { i in
                if i > 0 { rule }
                tableRow(rows[i], columns: columns)
            }
        }
        .background(Palette.card)
        .clipShape(RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.rule))
    }

    private var rule: some View { Rectangle().fill(Palette.rule).frame(height: 1) }

    @ViewBuilder private func tableRow(_ row: Row, columns: Bool) -> some View {
        let words = VStack(alignment: .leading, spacing: 2) {
            Text(WL.t(row.title))
                .font(.subheadline)
                .foregroundColor(Palette.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let sub = row.sub {
                Text(WL.t(sub))
                    .font(.caption)
                    .foregroundColor(Palette.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        Group {
            if stacked {
                VStack(alignment: .leading, spacing: 6) {
                    words
                    HStack(spacing: 14) {
                        if columns {
                            HStack(spacing: 6) { Text(WL.t("Free")).foregroundColor(Palette.inkSoft); mark(row.free, plan: false) }
                            HStack(spacing: 6) { Text(WL.t("Plan")).foregroundColor(Palette.red); mark(row.plan, plan: true) }
                        } else {
                            mark(row.plan, plan: true)
                        }
                    }
                    .font(.subheadline)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 8) {
                    words.frame(maxWidth: .infinity, alignment: .leading)
                    if columns { mark(row.free, plan: false).frame(width: freeWidth) }
                    mark(row.plan, plan: true).frame(width: planWidth)
                }
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 11)
        .background(row.differs ? Palette.red.opacity(0.05) : Color.clear)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private func mark(_ m: Mark, plan: Bool) -> some View {
        switch m {
        case .text(let t):
            Text(WL.t(t))
                .font(.subheadline.weight(plan ? .bold : .semibold))
                .foregroundColor(plan ? Palette.green : Palette.inkSoft)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        case .none:
            Text("\u{2014}")
                .font(.subheadline)
                .foregroundColor(Palette.inkSoft)
                .accessibilityLabel(Text(WL.t("Not included")))
        case .yes:
            Image(systemName: "checkmark")
                .font(.subheadline.weight(.bold))
                .foregroundColor(plan ? Palette.green : Palette.inkSoft)
                .accessibilityLabel(Text(WL.t("Included")))
        }
    }

    // MARK: The plans to pick from

    /// One plan on the screen, with its product when it can be bought; the
    /// test-build preview has none.
    private struct Choice {
        let yearly: Bool
        let price: String
        let product: Product?
    }
    private struct Offer {
        let choices: [Choice]
        let saving: Saving?
        var preview: Bool { choices.allSatisfy { $0.product == nil } }
    }
    private enum Area {
        case loading
        case notice(String, String)
        case offer(Offer)
    }

    /// What goes where the plans are: the plans, a reason there are none to
    /// buy, or a wait while the App Store answers.
    private var area: Area {
        if team {
            if founding {
                return .notice("You are a founding member.",
                               "Sharing lists with people is part of your seat, so there is nothing here to buy.")
            }
            if store.load == .loading { return .loading }
            if store.teamProducts.isEmpty {
                if Store.enforced {
                    return .notice("The team plan could not be loaded.",
                                   "Check the connection and open this screen again. Everything you have written is still here.")
                }
                // Before the products exist in App Store Connect: the two
                // plans as they will be, to look at and not to buy.
                return .offer(Offer(choices: [Choice(yearly: true, price: Intended.teamYearly.text, product: nil),
                                              Choice(yearly: false, price: Intended.teamMonthly.text, product: nil)],
                                    saving: Saving.intended(yearly: Intended.teamYearly.value, monthly: Intended.teamMonthly.value)))
            }
            return .offer(live(store.teamProducts, yearly: Plan.teamYearly, monthly: Plan.teamMonthly))
        }
        if founding {
            return .notice("You are a founding member.", "Do. is yours for good, so there is nothing here to buy.")
        }
        if ownsTeam {
            return .notice("You have the team plan.",
                           "It includes everything in the personal plan, so there is nothing more here to buy.")
        }
        switch store.load {
        case .loading:
            return .loading
        case .unavailable:
            if Store.enforced {
                return .notice("The plans could not be loaded.",
                               "Check the connection and open this screen again. Everything you have written is still here.")
            }
            return .offer(Offer(choices: [Choice(yearly: true, price: Intended.yearly.text, product: nil),
                                          Choice(yearly: false, price: Intended.monthly.text, product: nil)],
                                saving: Saving.intended(yearly: Intended.yearly.value, monthly: Intended.monthly.value)))
        case .ready:
            return .offer(live(store.products, yearly: Plan.yearly, monthly: Plan.monthly))
        }
    }

    private func live(_ list: [Product], yearly: String, monthly: String) -> Offer {
        let year = list.first { $0.id == yearly }, month = list.first { $0.id == monthly }
        var choices: [Choice] = []
        if let year { choices.append(Choice(yearly: true, price: year.displayPrice, product: year)) }
        if let month { choices.append(Choice(yearly: false, price: month.displayPrice, product: month)) }
        return Offer(choices: choices, saving: Saving.of(yearly: year, monthly: month))
    }

    @ViewBuilder private func offer(_ area: Area) -> some View {
        switch area {
        case .loading:
            HStack { Spacer(); ProgressView(); Spacer() }.padding(.vertical, 30)
        case .notice(let title, let body):
            notice(title, body)
        case .offer(let offer):
            let picked = offer.choices.first { $0.yearly == yearly } ?? offer.choices.first
            VStack(alignment: .leading, spacing: 12) {
                ForEach(offer.choices.indices, id: \.self) { i in
                    let c = offer.choices[i]
                    card(c, saving: c.yearly ? offer.saving : nil, picked: c.yearly == picked?.yearly)
                }
                if let picked, !isMine(picked) {
                    if free(picked) && picked.yearly {
                        // said plainly: the free month comes first, then a whole year
                        Text(WL.t("13 months for the price of 12. Your free month, then a full year."))
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(Palette.green)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    continueButton(picked).padding(.top, 2)
                    if free(picked) {
                        whatHappens(picked)
                    } else {
                        Text(WL.t(picked.yearly ? "Renews each year until you cancel in Settings. Paid through Apple."
                                                : "Renews each month until you cancel in Settings. Paid through Apple."))
                            .font(.caption)
                            .foregroundColor(Palette.inkSoft)
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity)
                    }
                }
                if offer.preview {
                    Text(WL.t(team ? "These open with the App Store release. In this test build sharing with people already works and nothing can be bought."
                                   : "These open with the App Store release. Until then nothing is locked and nothing can be bought."))
                        .font(.footnote)
                        .foregroundColor(Palette.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func isMine(_ c: Choice) -> Bool {
        guard let p = c.product else { return false }
        return store.owned.contains(p.id)
    }

    /// 1.9: this plan starts with the free month a friend's code gives.
    private func free(_ c: Choice) -> Bool {
        guard !team, let p = c.product else { return false }
        return store.freePlans.contains(p.id) && !store.owned.contains(p.id)
    }

    /// What happens, with the real dates: nothing today, the first payment a
    /// month from now, and how to pay nothing at all.
    private func whatHappens(_ c: Choice) -> some View {
        let first = Calendar.current.date(byAdding: .month, value: 1, to: Date()) ?? Date()
        let day = first.formatted(Date.FormatStyle(date: .long, time: .omitted, locale: WL.locale))
        let zero = c.product.map { Decimal(0).formatted($0.priceFormatStyle) } ?? "0"
        return VStack(alignment: .leading, spacing: 8) {
            Text(WL.t("What happens"))
                .font(.caption.weight(.bold))
                .foregroundColor(Palette.inkSoft)
            happensRow(WL.t("Today"), WL.f("{zero}. Your free month starts.", ["zero": zero]))
            happensRow(day, WL.f(c.yearly ? "Your first payment, {price}, for a full year. Then each year until you cancel."
                                          : "Your first payment, {price}. Then each month until you cancel.", ["price": c.price]))
            Text(WL.f("Cancel in Settings before {date} and you pay nothing.", ["date": day]))
                .font(.caption)
                .foregroundColor(Palette.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.rule))
    }

    private func happensRow(_ when: String, _ what: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(when).font(.subheadline.weight(.bold)).foregroundColor(Palette.ink)
            Text(what).font(.subheadline).foregroundColor(Palette.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// One plan. Tapping it picks it, and nothing more.
    private func card(_ c: Choice, saving: Saving?, picked: Bool) -> some View {
        let name = team ? (c.yearly ? "Team, yearly" : "Team, monthly") : (c.yearly ? "Yearly" : "Monthly")
        let mine = isMine(c)
        return Button {
            yearly = c.yearly
        } label: {
            HStack(alignment: .center, spacing: 12) {
                ZStack {
                    if picked {
                        Circle().fill(Palette.card).frame(width: 22, height: 22)
                        Circle().fill(Palette.ink).frame(width: 9, height: 9)
                    } else {
                        Circle().stroke(Palette.inkSoft.opacity(0.6), lineWidth: 1.5).frame(width: 22, height: 22)
                    }
                }
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    nameAndBadge(name, saving: saving)
                    Text(free(c) ? WL.f(c.yearly ? "1 month free, then {price} a year" : "1 month free, then {price} a month", ["price": c.price])
                                 : saving.map { WL.f("Just {price} a month", ["price": $0.perMonth]) } ?? WL.t("Cancel any time"))
                        .font(.subheadline)
                        .opacity(0.85)
                        .fixedSize(horizontal: false, vertical: true)
                }
                // inside a button a wrapped line centres itself unless told otherwise
                .multilineTextAlignment(.leading)
                Spacer(minLength: 6)
                if store.busy == c.product?.id && c.product != nil {
                    ProgressView().tint(picked ? Palette.card : Palette.ink)
                } else if mine {
                    Text(WL.t("Yours")).font(.subheadline.weight(.bold))
                } else if free(c) {
                    VStack(alignment: .trailing, spacing: 1) {
                        Text(WL.t("Free"))
                            .font(.system(.title3, design: .rounded).weight(.bold))
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                        Text(WL.t("first month"))
                            .font(.caption2)
                            .opacity(0.75)
                    }
                    .layoutPriority(1)
                } else {
                    VStack(alignment: .trailing, spacing: 1) {
                        if let saving {
                            Text(saving.twelveMonths)
                                .font(.caption)
                                .strikethrough()
                                .opacity(0.6)
                                .lineLimit(1)
                                .accessibilityHidden(true)
                        }
                        Text(c.price)
                            .font(.system(.title3, design: .rounded).weight(.bold))
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                        Text(WL.t(c.yearly ? "a year" : "a month"))
                            .font(.caption2)
                            .opacity(0.75)
                    }
                    .layoutPriority(1)
                }
            }
            .foregroundColor(picked ? Palette.card : Palette.ink)
            .padding(.horizontal, 16).padding(.vertical, 15)
            .frame(maxWidth: .infinity)
            .background(RoundedRectangle(cornerRadius: 18).fill(picked ? Palette.ink : Palette.card))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(picked ? Color.clear : Palette.rule))
            .contentShape(RoundedRectangle(cornerRadius: 18))
        }
        .buttonStyle(.plain)
        .disabled(store.busy != nil)
        .accessibilityAddTraits(picked ? .isSelected : [])
    }

    /// The plan's name with its saving beside it, or under it when there is
    /// no room beside it (a small iPhone, larger text).
    @ViewBuilder private func nameAndBadge(_ name: String, saving: Saving?) -> some View {
        let label = Text(WL.t(name)).font(.system(.title3, design: .serif).weight(.bold))
        if let saving {
            let badge = Text(WL.f("SAVE {n}%", ["n": String(saving.percent)]))
                .font(.caption2.weight(.heavy))
                .kerning(0.5)
                .foregroundColor(Palette.card)
                .lineLimit(1)
                .fixedSize()
                .padding(.horizontal, 8).padding(.vertical, 3)
                .background(Capsule().fill(Palette.red))
            if #available(iOS 16.0, *) {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { label.lineLimit(1).fixedSize(); badge }
                    VStack(alignment: .leading, spacing: 4) { label; badge }
                }
            } else {
                VStack(alignment: .leading, spacing: 4) { label; badge }
            }
        } else {
            label
        }
    }

    /// The one button that buys: the plan that is picked, on Apple's sheet.
    private func continueButton(_ c: Choice) -> some View {
        let busy = c.product != nil && store.busy == c.product?.id
        return Button {
            // Only a tap that is meant: not while the screen is still
            // arriving or changing, not twice, and never without a product.
            guard Date() >= armedAt, store.busy == nil, !store.freeBusy, let product = c.product,
                  !store.owned.contains(product.id) else { return }
            if free(c) { store.startFree(product); return }
            Task { await store.buy(product) }
        } label: {
            HStack(spacing: 8) {
                if busy || (free(c) && store.freeBusy) { ProgressView().tint(Palette.card) }
                Text(WL.t(free(c) ? "Start my free month" : c.yearly ? "Continue with Yearly" : "Continue with Monthly"))
                    .font(.headline)
                    .multilineTextAlignment(.center)
            }
            .foregroundColor(Palette.card)
            .frame(maxWidth: .infinity, minHeight: 50)
            .padding(.vertical, 2)
            .background(RoundedRectangle(cornerRadius: 14).fill(Palette.red))
            .contentShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .disabled(c.product == nil || store.busy != nil || store.freeBusy)
        .opacity(c.product == nil ? 0.45 : 1)
    }

    // MARK: Referral, real uses

    /// A friend's code, entered in Do., shows here so the person knows it
    /// will apply; without one, a way to enter it (it is entered in the
    /// app, not here, because the code box belongs with the sharing card).
    @ViewBuilder private var referralLine: some View {
        if let code = store.referral {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "gift").foregroundColor(Palette.green)
                Text(store.freePlans.isEmpty || team
                     ? WL.f("Referral code {code} applied. Subscribe below and your free month appears in Do. straight after.", ["code": code])
                     : WL.f("Referral code {code} applied. Your first month is free.", ["code": code]))
                    .font(.subheadline)
                    .foregroundColor(Palette.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 12).fill(Palette.green.opacity(0.10)))
        } else if state == "free" {
            Button {
                close()
                store.askReferral?()
            } label: {
                HStack(alignment: .center, spacing: 10) {
                    Text("\u{1F381}").accessibilityHidden(true)
                    Text(WL.t("Got a code from a friend? You both get a free month."))
                        .font(.subheadline.weight(.semibold))
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right").font(.caption.weight(.bold)).accessibilityHidden(true)
                }
                .foregroundColor(Palette.red)
                .padding(.horizontal, 14).padding(.vertical, 12)
                .background(RoundedRectangle(cornerRadius: 12).fill(Palette.red.opacity(0.07)))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.red.opacity(0.35)))
            }
            .buttonStyle(.plain)
            .disabled(store.busy != nil)
        }
    }

    // Invented examples of what people use Do. for. The pictures are
    // decoration and are not read out.
    private static let listUses: [(String, String)] = [
        ("\u{1F4BC}", "Work"), ("\u{1F6D2}", "Shopping"), ("\u{1F3E0}", "Family"),
        ("\u{2708}\u{FE0F}", "Trip to Rome"), ("\u{1F393}", "Studies"), ("\u{1F3CB}\u{FE0F}", "Training")
    ]
    private static let repeatUses: [(String, String)] = [
        ("\u{1F48A}", "Meds at 9 AM and 9 PM"), ("\u{1F3E0}", "Rent on the 1st"), ("\u{1F4A7}", "Water bill every 3 months"),
        ("\u{1F9B7}", "Dentist every 6 months"), ("\u{1F5D1}\u{FE0F}", "Bins every 2 weeks")
    ]
    private static let sharing: [(String, String)] = [
        ("\u{1F3E0}", "Family groceries"), ("\u{1F476}", "Who picks up Emma"),
        ("\u{1F4BC}", "The Q4 launch"), ("\u{1F389}", "Omar's birthday")
    ]

    private func heading(_ text: String) -> some View {
        Text(WL.t(text))
            .font(.caption.weight(.heavy))
            .kerning(1)
            .textCase(.uppercase)
            .foregroundColor(Palette.inkSoft)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder private func chips(_ items: [(String, String)]) -> some View {
        let all = ForEach(items.indices, id: \.self) { i in chip(items[i].0, items[i].1) }
        if #available(iOS 16.0, *) {
            FlowLayout(spacing: 8) { all }
        } else {
            VStack(alignment: .leading, spacing: 8) { all }
        }
    }

    private func chip(_ picture: String, _ text: String) -> some View {
        HStack(spacing: 6) {
            Text(picture).accessibilityHidden(true)
            Text(WL.t(text))
                .foregroundColor(Palette.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(.subheadline.weight(.semibold))
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(RoundedRectangle(cornerRadius: 18).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Palette.rule))
    }

    private func notice(_ title: String, _ body: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(WL.t(title))
                .font(.system(.headline, design: .serif))
                .foregroundColor(Palette.ink)
            Text(WL.t(body))
                .font(.subheadline)
                .foregroundColor(Palette.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 16).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Palette.rule))
    }
}

/// Chips laid out like words in a paragraph: along a line, then on to the
/// next. A chip wider than the line wraps its own words instead.
@available(iOS 16.0, *)
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    private func lines(_ width: CGFloat, _ subviews: Subviews) -> [(CGPoint, CGSize)] {
        var out: [(CGPoint, CGSize)] = []
        var x: CGFloat = 0, y: CGFloat = 0, tallest: CGFloat = 0
        for v in subviews {
            let size = v.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0 && x + size.width > width {
                x = 0
                y += tallest + spacing
                tallest = 0
            }
            out.append((CGPoint(x: x, y: y), size))
            x += size.width + spacing
            tallest = max(tallest, size.height)
        }
        return out
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let placed = lines(width, subviews)
        let w = placed.map { $0.0.x + $0.1.width }.max() ?? 0
        let h = placed.map { $0.0.y + $0.1.height }.max() ?? 0
        return CGSize(width: proposal.width ?? w, height: h)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (v, (at, size)) in zip(subviews, lines(bounds.width, subviews)) {
            v.place(at: CGPoint(x: bounds.minX + at.x, y: bounds.minY + at.y), anchor: .topLeading,
                    proposal: ProposedViewSize(width: size.width, height: size.height))
        }
    }
}
