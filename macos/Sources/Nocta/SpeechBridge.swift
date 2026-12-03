import AVFoundation
import Speech
import WebKit

/// On-device dictation exposed to the web app through `window.noctaNative`.
/// WKWebView has no Web Speech API on macOS, so the app owns the microphone and
/// Apple's recognizer instead.
final class SpeechBridge {
  weak var webView: WKWebView?

  private var engine: AVAudioEngine?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var tapInstalled = false
  private var running = false

  // New model (macOS 26+), same engine as the iPad app.
  private var modernSession: AnyObject?
  private var modernActive = false
  /// Increments on every start; stale transcriptions never post into a newer session.
  private var modernGeneration = 0

  // MARK: - Public API

  func start(locale: String) {
    if #available(macOS 26.0, *) {
      startModern(locale: locale)
      return
    }
    startLegacy(locale: locale)
  }

  func stop() {
    if #available(macOS 26.0, *), modernActive {
      stopModern()
      return
    }
    stopLegacy()
  }

  private func startLegacy(locale: String) {
    if running { return }
    SFSpeechRecognizer.requestAuthorization { [weak self] status in
      DispatchQueue.main.async {
        guard let self = self else { return }
        guard status == .authorized else {
          self.fail(
            "Speech recognition is turned off. Enable it in System Settings → Privacy & Security → Speech Recognition."
          )
          return
        }
        AVCaptureDevice.requestAccess(for: .audio) { granted in
          DispatchQueue.main.async {
            guard granted else {
              self.fail(
                "Microphone access was denied. Enable it in System Settings → Privacy & Security → Microphone."
              )
              return
            }
            self.begin(locale: locale)
          }
        }
      }
    }
  }

  private func stopLegacy() {
    guard running else { return }
    request?.endAudio()
    // Apple usually delivers a final result immediately; keep a hard stop as a
    // safety net so the UI can never stay stuck in "listening".
    DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
      self?.cleanup()
    }
  }

  // MARK: - Recognition

  private func begin(locale: String) {
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)) else {
      fail("This language is not available for dictation.")
      return
    }
    guard recognizer.isAvailable else {
      fail("Speech recognition is unavailable right now. Try again in a moment.")
      return
    }

    let engine = AVAudioEngine()
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.taskHint = .dictation

    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0 else {
      fail("No microphone is available.")
      return
    }

    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
      request.append(buffer)
    }
    tapInstalled = true

    engine.prepare()
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      tapInstalled = false
      fail("Could not start the microphone: \(error.localizedDescription)")
      return
    }

    self.engine = engine
    self.request = request
    running = true

    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      guard let self = self else { return }
      if let result = result {
        let text = result.bestTranscription.formattedString
        if result.isFinal {
          if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            self.post(["type": "final", "text": text])
          }
          self.cleanup()
          return
        }
        self.post(["type": "partial", "text": text])
      }
      if let error = error {
        let nsError = error as NSError
        // 216 = cancelled, 1110 = no speech detected.
        if nsError.code == 1110 {
          self.post([
            "type": "error",
            "message": "No speech detected. Try again a little closer to the mic.",
          ])
        } else if nsError.code != 216 && self.running {
          self.post([
            "type": "error",
            "message": "Speech recognition stopped: \(error.localizedDescription)",
          ])
        }
        self.cleanup()
      }
    }
  }


  @available(macOS 26.0, *)
  private func startModern(locale: String) {
    guard !modernActive else { return }
    modernGeneration += 1
    let generation = modernGeneration
    AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
      DispatchQueue.main.async {
        guard let self else { return }
        guard self.modernGeneration == generation else { return }
        guard granted else {
          self.post([
            "type": "error",
            "message": "Microphone access was denied. Enable it in System Settings → Privacy & Security → Microphone.",
          ])
          self.post(["type": "end"])
          return
        }
        do {
          let session = ModernSpeechSession()
          try session.start(localeIdentifier: locale)
          guard self.modernGeneration == generation else {
            session.cancel()
            return
          }
          self.modernSession = session
          self.modernActive = true
          self.post(["type": "ready"])
        } catch {
          self.post(["type": "error", "message": error.localizedDescription])
          self.post(["type": "end"])
        }
      }
    }
  }

  @available(macOS 26.0, *)
  private func stopModern() {
    guard modernActive, let session = modernSession as? ModernSpeechSession else { return }
    modernActive = false
    modernSession = nil
    let generation = modernGeneration
    Task { @MainActor in
      do {
        let text = try await session.finishAndTranscribe()
        guard self.modernGeneration == generation else { return }
        if text.isEmpty {
          self.post(["type": "error", "message": "No speech detected. Try again a little closer to the mic."])
        } else {
          self.post(["type": "final", "text": text])
        }
      } catch {
        guard self.modernGeneration == generation else { return }
        self.post(["type": "error", "message": error.localizedDescription])
      }
      guard self.modernGeneration == generation else { return }
      self.post(["type": "end"])
    }
  }

  private func cleanup() {
    DispatchQueue.main.async {
      guard self.running else { return }
      self.running = false
      self.task?.cancel()
      self.task = nil
      if let engine = self.engine {
        engine.stop()
        if self.tapInstalled {
          engine.inputNode.removeTap(onBus: 0)
          self.tapInstalled = false
        }
      }
      self.engine = nil
      self.request = nil
      self.post(["type": "end"])
    }
  }

  private func fail(_ message: String) {
    post(["type": "error", "message": message])
    post(["type": "end"])
  }

  private func post(_ payload: [String: Any]) {
    guard
      let data = try? JSONSerialization.data(withJSONObject: payload),
      let json = String(data: data, encoding: .utf8)
    else { return }
    DispatchQueue.main.async { [weak self] in
      self?.webView?.evaluateJavaScript(
        "window.__noctaSpeechEvent && window.__noctaSpeechEvent(\(json))",
        completionHandler: nil
      )
    }
  }
}
