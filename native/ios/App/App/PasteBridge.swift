import UIKit
import Capacitor
import UniformTypeIdentifiers

/// "Add what you copied?" (1.7): for apps that offer Copy for highlighted
/// words but not Share.
///
/// When Do. comes back on screen and something new has been copied in the
/// meantime, the page is told that there is text, never what it says: asking
/// whether there is text, and whether the clipboard changed, reads nothing.
/// The page then asks for a bar with Apple's own Paste button. A tap on that
/// button is the permission, so iOS asks nothing more, and only then are the
/// words handed over.
///
/// What Do. copied itself (an invitation, a code) is not offered back: the
/// clipboard's counter is noted each time Do. leaves the screen.
@objc(PasteBridgePlugin)
public class PasteBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PasteBridgePlugin"
    public let jsName = "PasteBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise)
    ]

    private static let seenKey = "do.paste.seen"
    private var bar: UIView?
    private var hiding: DispatchWorkItem?

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(left), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(back), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func left() {
        UserDefaults.standard.set(UIPasteboard.general.changeCount, forKey: Self.seenKey)
        takeAway()
    }

    @objc private func back() {
        guard #available(iOS 16.0, *) else { return }
        let count = UIPasteboard.general.changeCount
        let seen = UserDefaults.standard.object(forKey: Self.seenKey) as? Int
        UserDefaults.standard.set(count, forKey: Self.seenKey)
        // the very first time there is nothing to compare with
        guard let seen = seen, seen != count, UIPasteboard.general.hasStrings else { return }
        notifyListeners("copied", data: [:], retainUntilConsumed: true)
    }

    @objc func show(_ call: CAPPluginCall) {
        let label = call.getString("label") ?? "Add what you copied?"
        let close = call.getString("close") ?? "Close"
        DispatchQueue.main.async { [weak self] in
            if #available(iOS 16.0, *) { self?.putUp(label, close) }
            call.resolve()
        }
    }

    @objc func hide(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.takeAway()
            call.resolve()
        }
    }

    @available(iOS 16.0, *)
    private func putUp(_ label: String, _ close: String) {
        takeAway()
        guard let host = bridge?.viewController?.view else { return }
        let target = PasteTarget { [weak self] text in
            self?.takeAway()
            if !text.isEmpty { self?.notifyListeners("pasted", data: ["text": text]) }
        }
        target.backgroundColor = .paired(light: 0xfffdf7, dark: 0x24201b)
        target.layer.cornerRadius = 18
        target.layer.borderWidth = 1
        target.layer.borderColor = UIColor.paired(light: 0xd9d2c2, dark: 0x3e3830)
            .resolvedColor(with: host.traitCollection).cgColor
        target.layer.shadowColor = UIColor.black.cgColor
        target.layer.shadowOpacity = 0.18
        target.layer.shadowRadius = 14
        target.layer.shadowOffset = CGSize(width: 0, height: 6)
        target.accessibilityIdentifier = "copied-bar"

        let words = UILabel()
        words.text = label
        words.font = .preferredFont(forTextStyle: .subheadline)
        words.adjustsFontForContentSizeCategory = true
        words.numberOfLines = 2
        words.textColor = .paired(light: 0x2b2620, dark: 0xede6d9)

        let look = UIPasteControl.Configuration()
        look.baseBackgroundColor = .paired(light: 0xc8553d, dark: 0xc8553d)
        look.baseForegroundColor = .white
        look.cornerStyle = .capsule
        look.displayMode = .labelOnly
        let paste = UIPasteControl(configuration: look)
        paste.target = target

        let shut = UIButton(type: .system, primaryAction: UIAction(image: UIImage(systemName: "xmark")) { [weak self] _ in
            self?.takeAway()
        })
        shut.tintColor = .paired(light: 0x6b6259, dark: 0xb4aa9b)
        shut.accessibilityLabel = close

        let row = UIStackView(arrangedSubviews: [words, paste, shut])
        row.spacing = 10
        row.alignment = .center
        row.translatesAutoresizingMaskIntoConstraints = false
        target.translatesAutoresizingMaskIntoConstraints = false
        target.addSubview(row)
        host.addSubview(target)
        words.setContentHuggingPriority(.defaultLow, for: .horizontal)
        words.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        paste.setContentCompressionResistancePriority(.required, for: .horizontal)
        let wide = target.widthAnchor.constraint(equalTo: host.safeAreaLayoutGuide.widthAnchor, constant: -24)
        wide.priority = .defaultHigh
        NSLayoutConstraint.activate([
            shut.widthAnchor.constraint(equalToConstant: 44),
            shut.heightAnchor.constraint(equalToConstant: 44),
            row.leadingAnchor.constraint(equalTo: target.leadingAnchor, constant: 16),
            row.trailingAnchor.constraint(equalTo: target.trailingAnchor, constant: -4),
            row.topAnchor.constraint(equalTo: target.topAnchor, constant: 6),
            row.bottomAnchor.constraint(equalTo: target.bottomAnchor, constant: -6),
            target.centerXAnchor.constraint(equalTo: host.safeAreaLayoutGuide.centerXAnchor),
            target.bottomAnchor.constraint(equalTo: host.safeAreaLayoutGuide.bottomAnchor, constant: -12),
            target.widthAnchor.constraint(lessThanOrEqualToConstant: 460),
            wide
        ])
        bar = target
        target.alpha = 0
        UIView.animate(withDuration: 0.25) { target.alpha = 1 }
        UIAccessibility.post(notification: .layoutChanged, argument: words)
        // An offer, not a question: it leaves by itself.
        let go = DispatchWorkItem { [weak self] in self?.takeAway() }
        hiding = go
        DispatchQueue.main.asyncAfter(deadline: .now() + (UIAccessibility.isVoiceOverRunning ? 60 : 15), execute: go)
    }

    private func takeAway() {
        hiding?.cancel()
        hiding = nil
        guard let old = bar else { return }
        bar = nil
        UIView.animate(withDuration: 0.2, animations: { old.alpha = 0 }) { _ in old.removeFromSuperview() }
    }
}

/// What the Paste button hands the words to.
private final class PasteTarget: UIView {
    private let done: (String) -> Void

    init(done: @escaping (String) -> Void) {
        self.done = done
        super.init(frame: .zero)
        pasteConfiguration = UIPasteConfiguration(acceptableTypeIdentifiers: [UTType.plainText.identifier, UTType.url.identifier])
    }
    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func paste(itemProviders: [NSItemProvider]) {
        guard let first = itemProviders.first(where: { $0.canLoadObject(ofClass: NSString.self) }) else { done(""); return }
        _ = first.loadObject(ofClass: NSString.self) { [weak self] text, _ in
            let words = (text as? String) ?? ""
            DispatchQueue.main.async { self?.done(words) }
        }
    }
}
