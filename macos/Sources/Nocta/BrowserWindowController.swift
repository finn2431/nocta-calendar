import Cocoa
import WebKit

/// Keeps the content controller from retaining the window controller.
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

final class BrowserWindowController: NSWindowController, WKNavigationDelegate, WKUIDelegate,
  WKScriptMessageHandler
{
  static let appURL = URL(string: "https://nocta-calendar.nocta-calendar.workers.dev/")!

  private let webView: WKWebView
  private let speech = SpeechBridge()
  private var isShowingError = false

  /// Exposed to the web app so it can prefer on-device dictation inside the app.
  private static let bridgeScript = """
    (function () {
      if (window.noctaNative) return;
      var send = function (payload) {
        try { window.webkit.messageHandlers.noctaSpeech.postMessage(payload); } catch (error) {}
      };
      window.noctaNative = {
        version: '1.0',
        platform: 'macos',
        speechStart: function (lang) { send({ action: 'start', lang: lang || 'en-US' }); },
        speechStop: function () { send({ action: 'stop' }); }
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

  init() {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .default()
    configuration.mediaTypesRequiringUserActionForPlayback = []
    configuration.defaultWebpagePreferences.allowsContentJavaScript = true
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

    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1320, height: 900),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered,
      defer: false
    )
    window.title = "Nocta"
    window.appearance = NSAppearance(named: .darkAqua)
    window.backgroundColor = NSColor(red: 0.039, green: 0.043, blue: 0.051, alpha: 1)
    window.minSize = NSSize(width: 960, height: 620)
    window.setFrameAutosaveName("NoctaMainWindow")
    window.tabbingMode = .disallowed
    window.center()

    let webView = WKWebView(frame: window.contentView?.bounds ?? .zero, configuration: configuration)
    webView.autoresizingMask = [.width, .height]
    webView.allowsBackForwardNavigationGestures = false
    webView.setValue(false, forKey: "drawsBackground")
    webView.underPageBackgroundColor = NSColor(red: 0.039, green: 0.043, blue: 0.051, alpha: 1)
    webView.isInspectable = true
    window.contentView?.addSubview(webView)

    self.webView = webView
    super.init(window: window)

    webView.navigationDelegate = self
    webView.uiDelegate = self
    speech.webView = webView
    configuration.userContentController.add(
      WeakScriptHandler(target: self),
      name: "noctaSpeech"
    )

    loadApp()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  // MARK: - Navigation

  private func loadApp() {
    isShowingError = false
    webView.load(URLRequest(url: Self.appURL))
  }

  func goHome() {
    loadApp()
  }

  func reload() {
    if isShowingError {
      loadApp()
    } else {
      webView.reload()
    }
  }

  func zoom(by delta: CGFloat) {
    let next = min(max(webView.pageZoom + delta * 0.1, 0.6), 2.0)
    webView.pageZoom = next
  }

  func resetZoom() {
    webView.pageZoom = 1
  }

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
      NSWorkspace.shared.open(url)
      decisionHandler(.cancel)
      return
    }
    let isInternal = url.host == Self.appURL.host
    if navigationAction.navigationType == .linkActivated && !isInternal {
      NSWorkspace.shared.open(url)
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }

  /// `NOCTA_SELFTEST=1` loads the app, reports what the web view actually
  /// rendered, and quits. Used to verify a build without a screen capture.
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard ProcessInfo.processInfo.environment["NOCTA_SELFTEST"] == "1" else { return }
    isShowingError = false
    runSelfTest(webView, attempt: 0)
  }

  private func runSelfTest(_ webView: WKWebView, attempt: Int) {
    let script = """
      JSON.stringify({
        title: document.title,
        ready: document.readyState,
        url: location.href,
        bridge: !!window.noctaNative,
        speechStart: typeof (window.noctaNative && window.noctaNative.speechStart),
        hasRoot: !!(document.getElementById('root') && document.getElementById('root').children.length),
        authScreen: !!document.querySelector('.auth-screen'),
        appShell: !!document.querySelector('.sidebar') || !!document.querySelector('.topbar'),
        buttonSelectGuard: (function () {
          var el = document.querySelector('button');
          if (!el) return null;
          var style = getComputedStyle(el);
          return style.getPropertyValue('-webkit-user-select') + ' | ' + style.touchAction;
        })()
      })
      """
    webView.evaluateJavaScript(script) { value, error in
      let json = value as? String ?? "nil"
      let rendered = json.contains("\"hasRoot\":true")
      if rendered || attempt >= 24 {
        print("[selftest]", json, error?.localizedDescription ?? "")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { NSApp.terminate(nil) }
        return
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
        self.runSelfTest(webView, attempt: attempt + 1)
      }
    }
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    showOfflinePage(error)
    if ProcessInfo.processInfo.environment["NOCTA_SELFTEST"] == "1" {
      print("[selftest] failed:", error.localizedDescription)
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { NSApp.terminate(nil) }
    }
  }

  func webView(
    _ webView: WKWebView,
    didFail navigation: WKNavigation!,
    withError error: Error
  ) {
    showOfflinePage(error)
  }

  private func showOfflinePage(_ error: Error) {
    isShowingError = true
    let html = """
      <!doctype html><html><head><meta charset="utf-8">
      <style>
        :root { color-scheme: dark; }
        body {
          margin: 0; height: 100vh; display: grid; place-items: center;
          background: #0a0b0d; color: #e6e6e9;
          font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif;
        }
        .card { max-width: 420px; padding: 36px; text-align: center; }
        .mark {
          width: 54px; height: 54px; margin: 0 auto 22px; border-radius: 16px;
          border: 1px solid #2a2b30; background: #141519;
          display: grid; place-items: center;
        }
        .ring { width: 26px; height: 26px; border-radius: 50%; border: 2px solid #c8f169; position: relative; }
        .ring::after {
          content: ''; position: absolute; right: -4px; top: -2px; width: 8px; height: 8px;
          border-radius: 50%; background: #c8f169;
        }
        h1 { font-size: 17px; font-weight: 550; margin: 0 0 8px; letter-spacing: -0.01em; }
        p { font-size: 13px; line-height: 1.55; color: #8b8b93; margin: 0 0 22px; }
        button {
          font: inherit; font-size: 13px; padding: 9px 18px; border-radius: 9px;
          border: 1px solid #34353b; background: #1b1c20; color: #fff; cursor: pointer;
        }
        code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: #6f7078; }
      </style></head><body>
      <div class="card">
        <div class="mark"><div class="ring"></div></div>
        <h1>Nocta can’t reach the server</h1>
        <p>Check your internet connection and try again. Your calendars stay in the cloud and are not lost.</p>
        <button onclick="location.href='\(Self.appURL.absoluteString)'">Try again</button>
        <p style="margin-top:22px"><code>\(error.localizedDescription.replacingOccurrences(of: "<", with: "&lt;"))</code></p>
      </div>
      </body></html>
      """
    webView.loadHTMLString(html, baseURL: nil)
  }

  // MARK: - WKUIDelegate

  func webView(
    _ webView: WKWebView,
    requestMediaCapturePermissionFor origin: WKSecurityOrigin,
    initiatedByFrame frame: WKFrameInfo,
    type: WKMediaCaptureType,
    decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void
  ) {
    decisionHandler(.grant)
  }

  func webView(
    _ webView: WKWebView,
    runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping (Bool) -> Void
  ) {
    let alert = NSAlert()
    alert.messageText = "Nocta"
    alert.informativeText = message
    alert.alertStyle = .warning
    alert.addButton(withTitle: "Allow")
    alert.addButton(withTitle: "Cancel")
    if let window = webView.window {
      alert.beginSheetModal(for: window) { response in
        completionHandler(response == .alertFirstButtonReturn)
      }
    } else {
      completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }
  }

  func webView(
    _ webView: WKWebView,
    runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping () -> Void
  ) {
    let alert = NSAlert()
    alert.messageText = "Nocta"
    alert.informativeText = message
    alert.addButton(withTitle: "OK")
    if let window = webView.window {
      alert.beginSheetModal(for: window) { _ in completionHandler() }
    } else {
      alert.runModal()
      completionHandler()
    }
  }

  func webView(
    _ webView: WKWebView,
    createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = navigationAction.request.url {
      NSWorkspace.shared.open(url)
    }
    return nil
  }

  // MARK: - WKScriptMessageHandler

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
      let lang = body["lang"] as? String ?? "en-US"
      speech.start(locale: lang)
    case "stop":
      speech.stop()
    default:
      break
    }
  }
}
