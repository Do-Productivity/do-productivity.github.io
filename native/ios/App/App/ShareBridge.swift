import Foundation
import UIKit
import WebKit
import Capacitor

/// "Share a copy", as a PDF.
///
/// The page is built by the web layer as plain HTML (so the system's own
/// type does the Arabic and the emoji) and handed over as a string. Here it
/// is laid out on paper, written to a temporary file and offered to the
/// iPhone's share sheet. Nothing is sent anywhere by this code: where the
/// file goes is whatever the person picks on that sheet.
///
/// The HTML is drawn with JavaScript switched off. It is made of the
/// person's own words, escaped on the way in, and a page that only has to
/// be printed has no business running anything.
@objc(ShareBridgePlugin)
public class ShareBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShareBridgePlugin"
    public let jsName = "ShareBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "sharePdf", returnType: CAPPluginReturnPromise)
    ]

    private var job: PdfJob?

    @objc func sharePdf(_ call: CAPPluginCall) {
        let html = call.getString("html") ?? ""
        guard !html.isEmpty, html.utf8.count < 2_000_000 else {
            call.reject("There is nothing to put on the page.")
            return
        }
        let name = ShareBridgePlugin.fileName(call.getString("name"))
        Task { @MainActor [weak self] in
            guard let self = self,
                  self.job == nil,
                  let host = self.bridge?.viewController,
                  host.presentedViewController == nil,
                  let window = host.view.window
            else {
                call.reject("Another sheet is open.")
                return
            }
            let job = PdfJob(html: html) { [weak self, weak host] data in
                self?.job = nil
                guard let host = host, let data = data, !data.isEmpty else {
                    call.reject("The page could not be made.")
                    return
                }
                let url = FileManager.default.temporaryDirectory.appendingPathComponent(name + ".pdf")
                do {
                    try data.write(to: url, options: .atomic)
                } catch {
                    call.reject("The page could not be saved.")
                    return
                }
                let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                sheet.completionWithItemsHandler = { _, _, _, _ in
                    try? FileManager.default.removeItem(at: url)
                }
                // On the unfolded Duo and on iPad this is a popover and
                // must be told where it comes from, or it will not open.
                if let pop = sheet.popoverPresentationController {
                    pop.sourceView = host.view
                    pop.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
                    pop.permittedArrowDirections = []
                }
                host.present(sheet, animated: true)
                call.resolve(["ok": true, "bytes": data.count])
            }
            self.job = job
            job.start(in: window)
        }
    }

    /// A file name made from the list's name: letters and digits of any
    /// alphabet, spaces, dashes. Nothing that means something to a file
    /// system.
    static func fileName(_ raw: String?) -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: " -_"))
        let kept = String((raw ?? "").unicodeScalars.filter { allowed.contains($0) })
            .trimmingCharacters(in: .whitespaces)
        let short = String(kept.prefix(60)).trimmingCharacters(in: .whitespaces)
        return short.isEmpty ? "Do list" : short
    }
}

/// One page being made: load the HTML off screen, wait for it to settle,
/// print it to PDF pages, hand back the bytes. Always answers exactly once.
@MainActor
final class PdfJob: NSObject, WKNavigationDelegate {
    private let html: String
    private let done: (Data?) -> Void
    private let web: WKWebView
    private var answered = false

    init(html: String, done: @escaping (Data?) -> Void) {
        self.html = html
        self.done = done
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: CGRect(x: 0, y: 0, width: 595, height: 842), configuration: config)
        super.init()
    }

    func start(in window: UIWindow) {
        web.navigationDelegate = self
        web.isUserInteractionEnabled = false
        web.alpha = 0.01            // in the window so it lays out, behind everything so it is never seen
        window.insertSubview(web, at: 0)
        web.loadHTMLString(html, baseURL: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.finish(nil) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // One beat for fonts and layout before it is measured.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self = self, !self.answered else { return }
            self.finish(self.render())
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(nil) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(nil) }

    /// A page made here never needs to go anywhere else.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let scheme = navigationAction.request.url?.scheme ?? ""
        decisionHandler(scheme == "about" ? .allow : .cancel)
    }

    private func render() -> Data? {
        // Letter where letter is the paper people have; A4 everywhere else.
        let region = (Locale.current as NSLocale).object(forKey: .countryCode) as? String ?? ""
        let letter = ["US", "CA", "MX", "PH", "CL", "CO", "VE", "GT", "CR", "PA", "DO", "PR"].contains(region)
        let paper = letter ? CGRect(x: 0, y: 0, width: 612, height: 792) : CGRect(x: 0, y: 0, width: 595.2, height: 841.8)
        let printable = paper.insetBy(dx: 42, dy: 48)

        let renderer = UIPrintPageRenderer()
        renderer.addPrintFormatter(web.viewPrintFormatter(), startingAtPageAt: 0)
        renderer.setValue(paper, forKey: "paperRect")
        renderer.setValue(printable, forKey: "printableRect")

        let data = NSMutableData()
        UIGraphicsBeginPDFContextToData(data, paper, nil)
        let pages = max(1, min(renderer.numberOfPages, 200))
        for page in 0..<pages {
            UIGraphicsBeginPDFPage()
            renderer.drawPage(at: page, in: UIGraphicsGetPDFContextBounds())
        }
        UIGraphicsEndPDFContext()
        return data as Data
    }

    private func finish(_ data: Data?) {
        guard !answered else { return }
        answered = true
        web.navigationDelegate = nil
        web.removeFromSuperview()
        done(data)
    }
}
