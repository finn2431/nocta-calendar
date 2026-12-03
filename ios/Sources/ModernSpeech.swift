import AVFoundation
import Speech

enum ModernSpeechError: LocalizedError {
  case noMicrophone
  case unsupportedLocale(String)
  case emptyAudio

  var errorDescription: String? {
    switch self {
    case .noMicrophone:
      return "No microphone is available."
    case .unsupportedLocale(let id):
      return "On-device dictation does not support \(id) yet."
    case .emptyAudio:
      return "No audio was recorded."
    }
  }
}

/// Records the microphone to a temporary file and transcribes it with Apple's
/// new SpeechAnalyzer model (iOS 26 / macOS 26). This is the same engine on the
/// iPad app and the Mac app, and it is a big step up from the old dictation API.
@available(iOS 26.0, macOS 26.0, *)
final class ModernSpeechSession {
  private var engine: AVAudioEngine?
  private var audioFile: AVAudioFile?
  private var fileURL: URL?
  private var recording = false
  private(set) var localeIdentifier = "en-US"

  func start(localeIdentifier: String) throws {
    self.localeIdentifier = localeIdentifier
    #if os(iOS)
    // Without an explicit session the second recording in one app session can
    // start with a dead input tap.
    let audioSession = AVAudioSession.sharedInstance()
    try? audioSession.setCategory(.record, mode: .measurement, options: [])
    try? audioSession.setActive(true, options: .notifyOthersOnDeactivation)
    #endif
    let engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw ModernSpeechError.noMicrophone
    }

    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("nocta-\(UUID().uuidString).caf")
    let file = try AVAudioFile(forWriting: url, settings: format.settings)

    input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
      try? file.write(from: buffer)
    }
    engine.prepare()
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      throw error
    }

    self.engine = engine
    self.audioFile = file
    self.fileURL = url
    self.recording = true
  }

  func finishAndTranscribe() async throws -> String {
    stopRecording()
    guard let url = fileURL else { throw ModernSpeechError.emptyAudio }
    defer {
      try? FileManager.default.removeItem(at: url)
      fileURL = nil
    }
    return try await ModernSpeech.transcribe(url: url, localeIdentifier: localeIdentifier)
  }

  func cancel() {
    stopRecording()
    if let fileURL {
      try? FileManager.default.removeItem(at: fileURL)
    }
    fileURL = nil
  }

  private func stopRecording() {
    guard recording else { return }
    recording = false
    engine?.stop()
    engine?.inputNode.removeTap(onBus: 0)
    engine = nil
    audioFile = nil
    #if os(iOS)
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    #endif
  }
}

@available(iOS 26.0, macOS 26.0, *)
enum ModernSpeech {
  static func transcribe(url: URL, localeIdentifier: String) async throws -> String {
    let locale = Locale(identifier: localeIdentifier)
    guard let supported = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else {
      throw ModernSpeechError.unsupportedLocale(localeIdentifier)
    }

    let transcriber = SpeechTranscriber(locale: supported, preset: .transcription)
    let status = await AssetInventory.status(forModules: [transcriber])
    if status != .installed {
      if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
        try await request.downloadAndInstall()
      }
    }

    let audioFile = try AVAudioFile(forReading: url)
    let analyzer = try await SpeechAnalyzer(
      inputAudioFile: audioFile,
      modules: [transcriber],
      finishAfterFile: true
    )

    var segments: [String] = []
    for try await result in transcriber.results {
      let text = String(result.text.characters)
      if !text.isEmpty { segments.append(text) }
    }
    _ = analyzer

    return segments
      .joined(separator: " ")
      .replacingOccurrences(of: "  ", with: " ")
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }
}
