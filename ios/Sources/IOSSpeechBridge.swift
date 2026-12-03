import AVFoundation
import Foundation
import WebKit

/// Native dictation for the iPad app. The page talks to it through
/// `window.noctaNative`, exactly like the macOS app.
@MainActor
final class IOSSpeechBridge: NSObject {
  weak var webView: WKWebView?

  private var session: AnyObject?
  private var localeIdentifier = "en-US"
  private var running = false
  private var finishTask: Task<Void, Never>?
  private var generation = 0

  func start(localeIdentifier: String) {
    guard !running else { return }
    self.localeIdentifier = localeIdentifier
    generation += 1
    let generation = generation

    AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
      Task { @MainActor in
        guard let self else { return }
        guard granted else {
          self.fail(
            "Microphone access was denied. Enable it in Settings → Privacy & Security → Microphone."
          )
          return
        }
        guard #available(iOS 26.0, *) else {
          self.fail("On-device dictation needs iOS 26 or newer.")
          return
        }
        guard self.generation == generation else { return }
        do {
          let session = ModernSpeechSession()
          try session.start(localeIdentifier: localeIdentifier)
          self.session = session
          self.running = true
          self.post(["type": "ready"])
        } catch {
          self.session = nil
          self.fail("Could not start dictation: \(error.localizedDescription)")
        }
      }
    }
  }

  func stop() {
    guard running else { return }
    running = false
    let generation = generation
    guard #available(iOS 26.0, *), let session = session as? ModernSpeechSession else {
      post(["type": "end"])
      return
    }
    self.session = nil
    finishTask?.cancel()
    finishTask = Task { @MainActor in
      do {
        let text = try await session.finishAndTranscribe()
        guard self.generation == generation else { return }
        if text.isEmpty {
          self.post(["type": "error", "message": "No speech detected. Try again a little closer to the mic."])
        } else {
          self.post(["type": "final", "text": text])
        }
      } catch {
        guard self.generation == generation else { return }
        let message = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        self.post(["type": "error", "message": message])
      }
      guard self.generation == generation else { return }
      self.post(["type": "end"])
    }
  }

  func cancel() {
    running = false
    finishTask?.cancel()
    finishTask = nil
    if #available(iOS 26.0, *), let session = session as? ModernSpeechSession {
      session.cancel()
    }
    session = nil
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
