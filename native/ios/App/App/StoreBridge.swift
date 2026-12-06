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
/// on the preview below, which cannot be tapped and disappears the day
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
    /// is not said at all.
    static func worth(yearly: Double, monthly: Double) -> String? {
        guard monthly > 0, yearly > monthly, yearly < monthly * 12 else { return nil }
        let ratio = yearly / monthly
        let whole = ratio.rounded(.up)
        return whole == ratio ? "A year for the price of \(Int(whole)) months"
                              : "A year for less than \(Int(whole)) months of the monthly plan"
    }
}

// MARK: - The fourteen free days

/// The fourteen days start the first time the app runs and are counted from
/// a date in the Keychain, which survives deleting the app; a date in
/// localStorage would hand out a fresh trial to anyone who reinstalled.
///
/// A second value keeps the latest moment the app has ever seen. The trial
/// is measured from whichever is later, that or the clock, so winding the
/// phone's date back does not wind the trial back with it.
enum TrialClock {
    static let days = 14
    private static let service = "io.github.do-productivity.do.entitlement"
    private static let startedKey = "trial_started_v1"
    private static let seenKey = "latest_seen_v1"

    private static func read(_ account: String) -> Double? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess,
              let data = out as? Data, let s = String(data: data, encoding: .utf8) else { return nil }
        return Double(s)
    }

    private static func write(_ account: String, _ value: Double) {
        let match: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(match as CFDictionary)
        var add = match
        add[kSecValueData as String] = String(value).data(using: .utf8)!
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        add[kSecAttrSynchronizable as String] = false
        SecItemAdd(add as CFDictionary, nil)
    }

    /// The moment to measure from: never earlier than anything already seen.
    static func now() -> Date {
        let clock = Date().timeIntervalSince1970
        let seen = read(seenKey) ?? 0
        // write at most once a minute; this is called on every status check
        if clock > seen + 60 { write(seenKey, clock) }
        return Date(timeIntervalSince1970: max(clock, seen))
    }

    static func started() -> Date {
        if let s = read(startedKey) { return Date(timeIntervalSince1970: s) }
        let t = Date().timeIntervalSince1970
        write(startedKey, t)
        return Date(timeIntervalSince1970: t)
    }

    static func ends() -> Date {
        started().addingTimeInterval(Double(days) * 86_400)
    }
}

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

    /// The one switch. While this is false nothing is ever locked: the trial
    /// is counted and the plans can be shown, but running out changes
    /// nothing. It becomes true in the release that ships with the products
    /// live in App Store Connect, and not before — an enforced paywall with
    /// nothing purchasable behind it is a locked door with no key.
    ///
    /// A test build (installed over the cable, or run in the simulator) is
    /// never locked. It talks to Apple's test store, which knows nothing of
    /// what was bought or redeemed in the real one, so a founding member's
    /// own phone showed "Your 14 free days have ended" the day the trial
    /// date passed. The build that goes to Apple is a Release build and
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
        let now = TrialClock.now()
        let ends = TrialClock.ends()
        let left = max(0, Int(ceil(ends.timeIntervalSince(now) / 86_400)))
        let state: String
        if owned.contains(Plan.lifetime) { state = "lifetime" }
        else if !owned.isDisjoint(with: Plan.forSale.union(Plan.team)) { state = "subscribed" }
        else if now < ends { state = "trial" }
        else { state = "expired" }
        return [
            "state": state,
            "plan": owned.contains(Plan.lifetime) ? "founding"
                : owned.contains(Plan.teamYearly) ? "team-yearly"
                : owned.contains(Plan.teamMonthly) ? "team-monthly"
                : owned.contains(Plan.yearly) ? "yearly" : owned.contains(Plan.monthly) ? "monthly" : "",
            "entitled": state != "expired" || !Store.enforced,
            // May this person share a list with people as its owner (1.3)?
            // A team plan or a founding seat. Test builds are never held back.
            "team": hasTeam || !Store.enforced,
            "teamUntil": teamCover(),
            "teamReady": !teamProducts.isEmpty,
            "enforced": Store.enforced,
            "trialDaysLeft": left,
            "trialDays": TrialClock.days,
            "trialEndsAt": ends.timeIntervalSince1970 * 1000,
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
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise)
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
            Store.shared.start()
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
        Task { @MainActor in
            Store.shared.referral = (ref?.isEmpty == false) ? ref : nil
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
/// in Do.: tapping a plan hands over to Apple's payment sheet.
struct PlansView: View {
    @ObservedObject var store: Store
    /// Which plans are on the screen: the personal ones, or the team ones.
    @State private var team: Bool
    let close: () -> Void

    init(store: Store, team: Bool = false, close: @escaping () -> Void) {
        self.store = store
        self._team = State(initialValue: team)
        self.close = close
    }

    private var status: [String: Any] { store.status() }
    private var state: String { status["state"] as? String ?? "trial" }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Spacer()
                    Button(action: close) {
                        Text("Close")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundColor(Palette.ink)
                            .padding(.horizontal, 16).padding(.vertical, 9)
                            .background(Capsule().fill(Palette.ink.opacity(0.08)))
                    }
                }
                .padding(.top, 18)

                (Text("Do").foregroundColor(Palette.ink) + Text(".").foregroundColor(Palette.red))
                    .font(.system(size: 54, weight: .bold, design: .serif))
                    .padding(.top, 6)

                Text(headline)
                    .font(.system(size: 21, weight: .regular, design: .serif))
                    .italic()
                    .foregroundColor(Palette.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)

                VStack(alignment: .leading, spacing: 13) {
                    if team {
                        point("Share a list with the people you work or live with")
                        point("The people you invite join free")
                        point("Give a task to someone, and see who has what")
                        point("Each shared list has its own key, made on your iPhone")
                        point("Everything in the personal plan is included")
                    } else {
                        point("Three columns, side by side, on the open iPhone Duo")
                        point("Every list, note and scheduled task")
                        point("Your calendar beside the things you owe it")
                        point("Sync across your devices, reminders that ring")
                        point("Widgets on the Home and Lock Screen")
                    }
                }
                .padding(.top, 26)

                if team {
                    teamPlans.padding(.top, 22)
                } else {
                    referralLine.padding(.top, 22)
                    plans.padding(.top, 18)
                }

                // One way across, each way: the other pair of plans.
                if !store.owned.contains(Plan.lifetime) {
                    Button {
                        store.note = nil
                        team.toggle()
                    } label: {
                        Text(team ? "Only for yourself? See the personal plan"
                                  : "Sharing lists with people? See the team plan")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(Palette.ink)
                            .underline()
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 10)
                    }
                    .padding(.top, 8)
                    .disabled(store.busy != nil)
                }

                if let note = store.note {
                    Text(note)
                        .font(.system(size: 14))
                        .foregroundColor(Palette.red)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 14)
                }

                Button {
                    Task { await store.restore() }
                } label: {
                    HStack(spacing: 8) {
                        if store.busy == "restore" { ProgressView() }
                        Text("Restore purchases")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundColor(Palette.ink)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                }
                .padding(.top, 10)
                .disabled(store.busy != nil)

                Text("Your lists are yours either way. If you never pay, everything you have written stays readable and can be exported. Both plans renew automatically, each month or each year, until you cancel, which you can do at any time in Settings › Apple Account › Subscriptions. Payment is taken by Apple; Do. never sees a card.")
                    .font(.system(size: 12))
                    .foregroundColor(Palette.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)

                // A subscription screen has to carry these two, where they can be opened.
                HStack(spacing: 18) {
                    Link("Terms of Use", destination: URL(string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")!)
                    Link("Privacy Policy", destination: URL(string: "https://do-productivity.github.io/privacy/")!)
                }
                .font(.system(size: 12, weight: .semibold))
                .tint(Palette.ink)
                .padding(.top, 10)
                .padding(.bottom, 30)
            }
            .padding(.horizontal, 24)
        }
        .background(Palette.paper.ignoresSafeArea())
    }

    /// A friend's code, entered in Do., shows here so the person knows it
    /// will apply; without one, a way to enter it (it is entered in the
    /// app, not here, because the code box belongs with the sharing card).
    @ViewBuilder private var referralLine: some View {
        if let code = store.referral {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "gift").foregroundColor(Palette.green)
                Text("Referral code \(code) applied. Subscribe below and your free month appears in Do. straight after.")
                    .font(.system(size: 14))
                    .foregroundColor(Palette.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 12).fill(Palette.green.opacity(0.10)))
        } else if state == "trial" || state == "expired" {
            Button {
                close()
                store.askReferral?()
            } label: {
                Text("Have a referral code?")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(Palette.ink)
                    .underline()
            }
        }
    }

    private var headline: String {
        if team {
            if state == "lifetime" { return "Founding member. Sharing with people is included." }
            if !store.owned.isDisjoint(with: Plan.team) { return "You have the team plan. Thank you." }
            return "Share a list with your people. They join free."
        }
        switch state {
        case "lifetime": return "Founding member. Yours for good. Thank you."
        case "subscribed": return "You are subscribed. Thank you."
        case "expired": return "Your \(TrialClock.days) free days have ended."
        default:
            let d = status["trialDaysLeft"] as? Int ?? 0
            return d == 1 ? "One day left of your \(TrialClock.days) free days."
                          : "\(d) days left of your \(TrialClock.days) free days."
        }
    }

    private func point(_ text: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Circle().fill(Palette.red).frame(width: 7, height: 7).offset(y: -2)
            Text(text)
                .font(.system(size: 16))
                .foregroundColor(Palette.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var plans: some View {
        switch store.load {
        case .loading:
            HStack { Spacer(); ProgressView(); Spacer() }.padding(.vertical, 30)
        case .unavailable:
            if Store.enforced {
                notice("The plans could not be loaded.",
                       "Check the connection and open this screen again. Everything you have written is still here.")
            } else {
                // Before the products exist in App Store Connect: the two
                // plans as they will be, to look at and not to tap.
                VStack(alignment: .leading, spacing: 12) {
                    card(yearly: true, price: Intended.yearly.text,
                         worth: Intended.worth(yearly: Intended.yearly.value, monthly: Intended.monthly.value),
                         mine: false, busy: false, action: nil)
                    card(yearly: false, price: Intended.monthly.text, worth: nil,
                         mine: false, busy: false, action: nil)
                    Text("These open with the App Store release. Until then nothing is locked and nothing can be bought.")
                        .font(.system(size: 13))
                        .foregroundColor(Palette.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        case .ready:
            if store.owned.contains(Plan.lifetime) {
                notice("You are a founding member.",
                       "Do. is yours for good, so there is nothing here to buy.")
            } else if !store.owned.isDisjoint(with: Plan.team) {
                notice("You have the team plan.",
                       "It includes everything in the personal plan, so there is nothing more here to buy.")
            } else {
                VStack(spacing: 12) {
                    ForEach(store.products, id: \.id) { product in
                        card(yearly: product.id == Plan.yearly,
                             price: product.displayPrice,
                             worth: product.id == Plan.yearly ? worth : nil,
                             mine: store.owned.contains(product.id),
                             busy: store.busy == product.id) {
                            Task { await store.buy(product) }
                        }
                    }
                }
            }
        }
    }

    /// The team plans. A founding seat already includes them. Before the two
    /// products exist in App Store Connect a test build draws them as they
    /// will be, and a released build says they could not be loaded.
    @ViewBuilder private var teamPlans: some View {
        if store.owned.contains(Plan.lifetime) {
            notice("You are a founding member.",
                   "Sharing lists with people is part of your seat, so there is nothing here to buy.")
        } else if store.load == .loading {
            HStack { Spacer(); ProgressView(); Spacer() }.padding(.vertical, 30)
        } else if store.teamProducts.isEmpty {
            if Store.enforced {
                notice("The team plan could not be loaded.",
                       "Check the connection and open this screen again. Everything you have written is still here.")
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    card(yearly: true, team: true, price: Intended.teamYearly.text,
                         worth: Intended.worth(yearly: Intended.teamYearly.value, monthly: Intended.teamMonthly.value),
                         mine: false, busy: false, action: nil)
                    card(yearly: false, team: true, price: Intended.teamMonthly.text, worth: nil,
                         mine: false, busy: false, action: nil)
                    Text("These open with the App Store release. In this test build sharing with people already works and nothing can be bought.")
                        .font(.system(size: 13))
                        .foregroundColor(Palette.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        } else {
            VStack(spacing: 12) {
                ForEach(store.teamProducts, id: \.id) { product in
                    card(yearly: product.id == Plan.teamYearly, team: true,
                         price: product.displayPrice,
                         worth: product.id == Plan.teamYearly ? teamWorth : nil,
                         mine: store.owned.contains(product.id),
                         busy: store.busy == product.id) {
                        Task { await store.buy(product) }
                    }
                }
            }
        }
    }

    /// The yearly price measured in months of the monthly one, from the
    /// prices StoreKit gave for this storefront.
    private var worth: String? { worth(of: store.products, yearly: Plan.yearly, monthly: Plan.monthly) }
    private var teamWorth: String? { worth(of: store.teamProducts, yearly: Plan.teamYearly, monthly: Plan.teamMonthly) }

    private func worth(of list: [Product], yearly: String, monthly: String) -> String? {
        guard let year = list.first(where: { $0.id == yearly }),
              let month = list.first(where: { $0.id == monthly }) else { return nil }
        return Intended.worth(yearly: NSDecimalNumber(decimal: year.price).doubleValue,
                              monthly: NSDecimalNumber(decimal: month.price).doubleValue)
    }

    private func notice(_ title: String, _ body: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.system(size: 17, weight: .semibold, design: .serif))
                .foregroundColor(Palette.ink)
            Text(body)
                .font(.system(size: 14))
                .foregroundColor(Palette.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 16).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Palette.rule))
    }

    /// One plan. With an action it is a button that hands over to Apple's
    /// payment sheet; without one it is a picture of a plan and nothing more.
    @ViewBuilder
    private func card(yearly: Bool, team: Bool = false, price: String, worth: String?, mine: Bool, busy: Bool,
                      action: (() -> Void)?) -> some View {
        let face = HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                if worth != nil {
                    Text("BEST VALUE")
                        .font(.system(size: 10, weight: .heavy))
                        .kerning(0.6)
                        .foregroundColor(Palette.card)
                        .padding(.horizontal, 7).padding(.vertical, 3)
                        .background(Capsule().fill(Palette.red))
                        .padding(.bottom, 3)
                }
                Text(team ? (yearly ? "Team, yearly" : "Team, monthly") : (yearly ? "Yearly" : "Monthly"))
                    .font(.system(size: 19, weight: .bold, design: .serif))
                Text(yearly ? "Renews each year. Cancel any time."
                            : "Renews each month. Cancel any time.")
                    .font(.system(size: 13))
                    .opacity(0.8)
                    .fixedSize(horizontal: false, vertical: true)
                if let worth {
                    Text(worth)
                        .font(.system(size: 13, weight: .semibold))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            // inside a button a wrapped line centres itself unless told otherwise
            .multilineTextAlignment(.leading)
            Spacer(minLength: 8)
            if busy {
                ProgressView().tint(yearly ? Palette.card : Palette.ink)
            } else if mine {
                Text("Yours").font(.system(size: 15, weight: .bold))
            } else {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(price)
                        .font(.system(size: 21, weight: .bold, design: .rounded))
                        .lineLimit(1)
                        .fixedSize()
                    Text(yearly ? "a year" : "a month").font(.system(size: 11)).opacity(0.75)
                }
            }
        }
        .foregroundColor(yearly ? Palette.card : Palette.ink)
        .padding(.horizontal, 18).padding(.vertical, 17)
        .frame(maxWidth: .infinity)
        .background(
            RoundedRectangle(cornerRadius: 18)
                .fill(yearly ? Palette.ink : Palette.card)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 18)
                .stroke(yearly ? Color.clear : Palette.rule)
        )
        if let action {
            Button(action: action) { face }
                .disabled(store.busy != nil || mine)
        } else {
            face
        }
    }
}
