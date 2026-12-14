import UIKit
import Capacitor

/// Light, dark, or whatever the iPhone is set to (1.5).
///
/// The page draws itself in either set of colours from its own stylesheet.
/// What it cannot reach is drawn by iOS: the clock and battery above it, the
/// sheets the app shows natively (the plans), and the colour behind the page
/// when it bounces or before it has loaded. Telling the window which
/// appearance to use puts all of those in step with the Menu's choice.
///
/// The choice is also kept here, so the next launch starts in it before the
/// page has said anything.
@objc(AppearanceBridgePlugin)
public class AppearanceBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppearanceBridgePlugin"
    public let jsName = "AppearanceBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]

    static let key = "do.appearance"

    static func style(_ mode: String?) -> UIUserInterfaceStyle {
        switch mode {
        case "dark": return .dark
        case "light": return .light
        default: return .unspecified        // follow the iPhone
        }
    }

    /// At launch, before the page loads.
    static func applySaved(to window: UIWindow?) {
        window?.overrideUserInterfaceStyle = style(UserDefaults.standard.string(forKey: key))
    }

    @objc func set(_ call: CAPPluginCall) {
        let mode = call.getString("mode") ?? "auto"
        UserDefaults.standard.set(mode, forKey: Self.key)
        // the share card (1.7) is another process, and follows the same choice
        UserDefaults(suiteName: WidgetBridgePlugin.group)?.set(mode, forKey: Self.key)
        DispatchQueue.main.async { [weak self] in
            let window = self?.bridge?.viewController?.view.window
            if window?.overrideUserInterfaceStyle != Self.style(mode) {
                UIView.transition(with: window ?? UIView(), duration: 0.2, options: .transitionCrossDissolve) {
                    window?.overrideUserInterfaceStyle = Self.style(mode)
                }
            }
            call.resolve()
        }
    }
}

extension UIColor {
    /// One colour for light, another for dark; iOS picks as the appearance changes.
    static func paired(light: UInt32, dark: UInt32) -> UIColor {
        func make(_ hex: UInt32) -> UIColor {
            UIColor(red: CGFloat((hex >> 16) & 0xff) / 255,
                    green: CGFloat((hex >> 8) & 0xff) / 255,
                    blue: CGFloat(hex & 0xff) / 255, alpha: 1)
        }
        return UIColor { $0.userInterfaceStyle == .dark ? make(dark) : make(light) }
    }

    /// The page's paper, the same two values as --paper in the stylesheet.
    static let doPaper = UIColor.paired(light: 0xf7f3e9, dark: 0x1b1814)
}
