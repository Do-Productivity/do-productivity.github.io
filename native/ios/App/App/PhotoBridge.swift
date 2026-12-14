import UIKit
import Capacitor
import PhotosUI
import ImageIO

/// A photo for a card. Apple's own picker runs outside the app: Do. never
/// sees the library, only the one photo that was tapped, so there is no
/// permission to ask for. The photo is made small here and written out
/// again, which also drops what the camera put in it (place, date).
@objc(PhotoBridgePlugin)
public class PhotoBridgePlugin: CAPPlugin, CAPBridgedPlugin, PHPickerViewControllerDelegate {
    public let identifier = "PhotoBridgePlugin"
    public let jsName = "PhotoBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise)
    ]
    private var waiting: CAPPluginCall?

    @objc func pick(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let host = self.bridge?.viewController else { call.reject("no screen"); return }
            self.waiting?.resolve([:])
            self.waiting = call
            var look = PHPickerConfiguration()
            look.filter = .images
            look.selectionLimit = 1
            let picker = PHPickerViewController(configuration: look)
            picker.delegate = self
            // swiping the sheet away is an answer too
            picker.presentationController?.delegate = self
            host.present(picker, animated: true)
        }
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let item = results.first?.itemProvider else { answer([:]); return }
        notifyListeners("reading", data: [:])
        _ = item.loadDataRepresentation(forTypeIdentifier: "public.image") { [weak self] data, _ in
            let out = data.flatMap { Self.small($0) }
            DispatchQueue.main.async {
                if let out = out { self?.answer(["data": out.base64EncodedString()]) } else { self?.fail() }
            }
        }
    }

    private static func small(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 1800
              ] as CFDictionary) else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.88)
    }

    private func answer(_ data: [String: Any]) { waiting?.resolve(data); waiting = nil }
    private func fail() { waiting?.reject("The photo could not be read"); waiting = nil }
}

extension PhotoBridgePlugin: UIAdaptivePresentationControllerDelegate {
    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { answer([:]) }
}
