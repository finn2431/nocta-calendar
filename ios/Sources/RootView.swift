import SwiftUI
import WebKit

private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
  weak var target: WKScriptMessageHandler?

  init(target: WKScriptMessageHandler) {
    self.target = target
  }

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    target?.userContentController(userContentController, didReceive: message)
  }
}

struct RootView: UIViewRepresentable {
  func makeUIView(context: Context) -> WKWebView {
    Browser.shared.webView
  }

  func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// One shared web view so the page keeps its state when SwiftUI re-renders.
@MainActor
final class Browser: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
  static let shared = Browser()
  static let appURL = URL(string: "https://nocta-calendar.nocta-calendar.workers.dev/")!

  let webView: WKWebView
  private let speech = IOSSpeechBridge()
  private var pendingListen = false
  private(set) var showingError = false

  /// Same contract as the macOS app, so the web app can prefer native dictation.
  private static let bridgeScript = """
    (function () {
      if (window.noctaNative) return;
      var send = function (payload) {
        try { window.webkit.messageHandlers.noctaSpeech.postMessage(payload); } catch (error) {}
      };
      window.noctaNative = {
        version: '1.0',
        platform: 'ios',
        speechStart: function (lang) { send({ action: 'start', lang: lang || 'en-US' }); },
        speechStop: function () { send({ action: 'stop' }); },
        scheduleNotifications: function (json) { send({ action: 'notifications', payload: json }); },
        startLiveActivity: function (json) { send({ action: 'liveStart', payload: json }); },
        updateLiveActivity: function (json) { send({ action: 'liveUpdate', payload: json }); },
        endLiveActivity: function () { send({ action: 'liveEnd' }); }
      };
    })();
    """


  /// Injected before the page loads so holding a button is inert even while the
  /// app CSS is still downloading. Text fields opt back in.
  private static let noSelectScript = """
    (function () {
      var css = [
        '*, *::before, *::after {',
        '  -webkit-user-select: none !important;',
        '  user-select: none !important;',
        '  -webkit-touch-callout: none !important;',
        '  -webkit-tap-highlight-color: transparent !important;',
        '}',
        'input, textarea, select, [contenteditable="true"], [contenteditable=""] {',
        '  -webkit-user-select: text !important;',
        '  user-select: text !important;',
        '  -webkit-touch-callout: default !important;',
        '}'
      ].join('\\n');
      var style = document.createElement('style');
      style.textContent = css;
      function host() {
        return document.head || document.documentElement;
      }
      if (host()) host().appendChild(style);
      document.addEventListener('DOMContentLoaded', function () {
        if (!style.parentNode && host()) host().appendChild(style);
      });
      function editable(target) {
        return !!(target && target.closest && target.closest('input, textarea, select, [contenteditable]'));
      }
      function block(event) {
        if (!editable(event.target)) event.preventDefault();
      }
      document.addEventListener('selectstart', block, true);
      document.addEventListener('contextmenu', block, true);
      document.addEventListener('dragstart', block, true);
      document.addEventListener('selectionchange', function () {
        var selection = window.getSelection();
        if (!selection || selection.isCollapsed) return;
        var node = selection.anchorNode;
        var element = node && node.nodeType === 1 ? node : (node && node.parentElement);
        if (element && element.closest && element.closest('input, textarea, select, [contenteditable]')) return;
        selection.removeAllRanges();
      });
    })();
    """

  private override init() {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .default()
    configuration.allowsInlineMediaPlayback = true
    configuration.mediaTypesRequiringUserActionForPlayback = []
    configuration.defaultWebpagePreferences.allowsContentJavaScript = true
    configuration.preferences.isElementFullscreenEnabled = true
    configuration.userContentController.addUserScript(
      WKUserScript(
        source: Self.noSelectScript,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true
      )
    )
    configuration.userContentController.addUserScript(
      WKUserScript(
        source: Self.bridgeScript,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true
      )
    )

    webView = WKWebView(frame: .zero, configuration: configuration)
    super.init()

    let background = UIColor(red: 0.039, green: 0.043, blue: 0.051, alpha: 1)
    webView.isOpaque = false
    webView.backgroundColor = background
    webView.scrollView.backgroundColor = background
    webView.allowsBackForwardNavigationGestures = false
    webView.navigationDelegate = self
    webView.uiDelegate = self
    speech.webView = webView
    configuration.userContentController.add(
      WeakScriptHandler(target: self),
      name: "noctaSpeech"
    )
    webView.load(URLRequest(url: Self.appURL))
  }

  /// Called by the Live Activity deep link: open the AI bar and start dictation.
  func beginListening() {
    if webView.isLoading {
      pendingListen = true
      return
    }
    pendingListen = false
    webView.evaluateJavaScript(
      "window.dispatchEvent(new Event('nocta:listen'))",
      completionHandler: nil
    )
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    if pendingListen {
      beginListening()
    }
  }

  func reload() {
    if showingError {
      webView.load(URLRequest(url: Self.appURL))
    } else {
      webView.reload()
    }
  }

  // MARK: - Navigation

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = navigationAction.request.url else {
      decisionHandler(.allow)
      return
    }
    if let scheme = url.scheme?.lowercased(), scheme != "http", scheme != "https" {
      UIApplication.shared.open(url)
      decisionHandler(.cancel)
      return
    }
    if navigationAction.navigationType == .linkActivated, url.host != Self.appURL.host {
      UIApplication.shared.open(url)
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    showOfflinePage(error)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    showOfflinePage(error)
  }

  private func showOfflinePage(_ error: Error) {
    showingError = true
    let html = """
      <!doctype html><html><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
      <style>
        :root { color-scheme: dark; }
        body {
          margin: 0; min-height: 100vh; display: grid; place-items: center;
          background: #0a0b0d; color: #e6e6e9; padding: 32px;
          font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif;
        }
        .card { max-width: 420px; text-align: center; }
        .mark { width: 56px; height: 56px; margin: 0 auto 22px; border-radius: 16px;
          border: 1px solid #2a2b30; background: #141519; display: grid; place-items: center; }
        .ring { width: 26px; height: 26px; border-radius: 50%; border: 2px solid #c8f169; position: relative; }
        .ring::after { content: ''; position: absolute; right: -4px; top: -2px; width: 8px; height: 8px;
          border-radius: 50%; background: #c8f169; }
        h1 { font-size: 18px; font-weight: 600; margin: 0 0 8px; }
        p { font-size: 14px; line-height: 1.5; color: #8b8b93; margin: 0 0 22px; }
        button { font: inherit; font-size: 14px; padding: 10px 20px; border-radius: 10px;
          border: 1px solid #34353b; background: #1b1c20; color: #fff; }
      </style></head><body>
      <div class="card">
        <div class="mark"><div class="ring"></div></div>
        <h1>Nocta can’t reach the server</h1>
        <p>Check your Wi-Fi and try again. Your calendars are in the cloud and are not lost.</p>
        <button onclick="location.href='\(Self.appURL.absoluteString)'">Try again</button>
      </div></body></html>
      """
    webView.loadHTMLString(html, baseURL: nil)
  }

  // MARK: - WKUIDelegate

  func webView(
    _ webView: WKWebView,
    requestMediaCapturePermissionFor origin: WKSecurityOrigin,
    initiatedByFrame frame: WKFrameInfo,
    type: WKMediaCaptureType,
    decisionHandler: @escaping (WKPermissionDecision) -> Void
  ) {
    decisionHandler(.grant)
  }

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    guard message.name == "noctaSpeech",
      let body = message.body as? [String: Any],
      let action = body["action"] as? String
    else { return }

    switch action {
    case "start":
      speech.start(localeIdentifier: body["lang"] as? String ?? "en-US")
    case "stop":
      speech.stop()
    case "notifications":
      if let payload = body["payload"] as? String {
        IOSNotifications.shared.sync(json: payload)
      }
    case "liveStart":
      if let payload = body["payload"] as? String {
        NoctaLiveActivity.start(json: payload)
      }
    case "liveUpdate":
      if let payload = body["payload"] as? String {
        NoctaLiveActivity.update(json: payload)
      }
    case "liveEnd":
      NoctaLiveActivity.end()
    default:
      break
    }
  }

  func webView(
    _ webView: WKWebView,
    runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping (Bool) -> Void
  ) {
    guard let controller = webView.window?.rootViewController,
      controller.presentedViewController == nil
    else {
      completionHandler(false)
      return
    }
    let alert = UIAlertController(title: "Nocta", message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
    alert.addAction(UIAlertAction(title: "Allow", style: .default) { _ in completionHandler(true) })
    controller.present(alert, animated: true)
  }

  func webView(
    _ webView: WKWebView,
    runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping () -> Void
  ) {
    guard let controller = webView.window?.rootViewController,
      controller.presentedViewController == nil
    else {
      completionHandler()
      return
    }
    let alert = UIAlertController(title: "Nocta", message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
    controller.present(alert, animated: true)
  }

  func webView(
    _ webView: WKWebView,
    createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = navigationAction.request.url {
      UIApplication.shared.open(url)
    }
    return nil
  }
}
