import Foundation
import UIKit
import Capacitor
import Speech
import AVFoundation

/// Adding a task by saying it (1.3).
///
/// The person taps the microphone, speaks, and the words come back to the
/// web layer as text: "meeting with Sam tomorrow at 5 pm in Personal". What
/// the words mean (the day, the time, which list) is worked out there, the
/// same way typed words are, and shown before anything is added.
///
/// The one rule this file exists to keep: the sound and the words stay on
/// the iPhone. Apple's speech recognition can run on the device or on
/// Apple's servers; here it is only ever asked to run on the device
/// (`requiresOnDeviceRecognition`). If the iPhone has no on-device
/// recognition for a language the person uses, Do. says so and does not
/// listen at all. Nothing is recorded to a file, and nothing is kept once
/// the words have been handed over.
@objc(VoiceBridgePlugin)
public class VoiceBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VoiceBridgePlugin"
    public let jsName = "VoiceBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var heard = ""
    private var running = false
    /// Which go this is. An answer that arrives from an earlier one is dropped.
    private var turn = 0
    private var quiet: Timer?
    private var limit: Timer?

    /// How long a pause ends it once something has been said, how long it
    /// waits for a first word, and the longest it will listen at all.
    private static let pause: TimeInterval = 1.8
    private static let patience: TimeInterval = 8
    private static let longest: TimeInterval = 30

    override public func load() {
        // Leaving the app ends the listening: a microphone left open behind
        // another app is exactly what nobody wants from a to-do list.
        NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification,
                                               object: nil, queue: .main) { [weak self] _ in
            self?.finish("stopped")
        }
    }

    /// A recogniser that works on the device, for the first of the person's
    /// languages that has one, then English.
    private static func pick() -> SFSpeechRecognizer? {
        var tried = Set<String>()
        for id in Locale.preferredLanguages + [Locale.current.identifier, "en-US"] {
            guard tried.insert(id).inserted,
                  let r = SFSpeechRecognizer(locale: Locale(identifier: id)) else { continue }
            if r.supportsOnDeviceRecognition && r.isAvailable { return r }
        }
        return nil
    }

    @objc func available(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let r = Self.pick()
            call.resolve(["available": r != nil, "language": r?.locale.identifier ?? ""])
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard !self.running else { call.reject("Already listening.", "busy"); return }
            guard let recognizer = Self.pick() else {
                call.reject("This iPhone cannot turn speech into words by itself for your language.", "no-ondevice")
                return
            }
            SFSpeechRecognizer.requestAuthorization { status in
                DispatchQueue.main.async {
                    guard status == .authorized else {
                        call.reject("Speech recognition is switched off for Do.", "denied-speech")
                        return
                    }
                    self.askMicrophone { allowed in
                        guard allowed else {
                            call.reject("The microphone is switched off for Do.", "denied-mic")
                            return
                        }
                        guard !self.running else { call.reject("Already listening.", "busy"); return }
                        do {
                            try self.begin(recognizer)
                            call.resolve(["language": recognizer.locale.identifier])
                        } catch {
                            self.running = true        // so that finish() tidies up what did start
                            self.finish("failed", tell: false)
                            call.reject("The microphone could not be started.", "failed")
                        }
                    }
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finish(self.heard.isEmpty ? "nothing" : "done")
            call.resolve()
        }
    }

    private func askMicrophone(_ then: @escaping (Bool) -> Void) {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission { ok in DispatchQueue.main.async { then(ok) } }
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { ok in DispatchQueue.main.async { then(ok) } }
        }
    }

    private func begin(_ recognizer: SFSpeechRecognizer) throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.requiresOnDeviceRecognition = true      // the words never leave the iPhone
        req.taskHint = .dictation
        if #available(iOS 16.0, *) { req.addsPunctuation = false }

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw NSError(domain: "VoiceBridge", code: 1)
        }
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak req] buffer, _ in
            req?.append(buffer)
        }
        engine.prepare()
        try engine.start()

        turn += 1
        let mine = turn
        heard = ""
        request = req
        running = true
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self, self.running, self.turn == mine else { return }
                if let result = result {
                    self.heard = result.bestTranscription.formattedString
                    self.notifyListeners("partial", data: ["text": self.heard])
                    if result.isFinal { self.finish("done"); return }
                    self.wait(Self.pause)
                }
                if error != nil { self.finish(self.heard.isEmpty ? "nothing" : "done") }
            }
        }
        wait(Self.patience)
        limit = Timer.scheduledTimer(withTimeInterval: Self.longest, repeats: false) { [weak self] _ in
            guard let self = self else { return }
            self.finish(self.heard.isEmpty ? "nothing" : "done")
        }
    }

    /// Ends the listening if nothing more is said for this long.
    private func wait(_ seconds: TimeInterval) {
        quiet?.invalidate()
        quiet = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in
            guard let self = self else { return }
            self.finish(self.heard.isEmpty ? "nothing" : "done")
        }
    }

    /// Closes the microphone and hands over what was heard. Safe to call twice.
    private func finish(_ reason: String, tell: Bool = true) {
        guard running else { return }
        running = false
        quiet?.invalidate(); quiet = nil
        limit?.invalidate(); limit = nil
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.cancel()
        request = nil
        task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        let text = heard
        heard = ""
        if tell { notifyListeners("end", data: ["text": text, "reason": reason]) }
    }
}
