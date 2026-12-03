import Cocoa

final class AppDelegate: NSObject, NSApplicationDelegate {
  private var controller: BrowserWindowController?

  func applicationDidFinishLaunching(_ notification: Notification) {
    buildMenu()
    let controller = BrowserWindowController()
    self.controller = controller
    controller.showWindow(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    true
  }

  // MARK: - Menu actions

  @objc private func reloadPage(_ sender: Any?) {
    controller?.reload()
  }

  @objc private func goHome(_ sender: Any?) {
    controller?.goHome()
  }

  @objc private func zoomIn(_ sender: Any?) {
    controller?.zoom(by: 1)
  }

  @objc private func zoomOut(_ sender: Any?) {
    controller?.zoom(by: -1)
  }

  @objc private func actualSize(_ sender: Any?) {
    controller?.resetZoom()
  }

  // MARK: - Menu

  private func buildMenu() {
    let mainMenu = NSMenu()

    // App
    let appItem = NSMenuItem()
    mainMenu.addItem(appItem)
    let appMenu = NSMenu()
    appItem.submenu = appMenu
    appMenu.addItem(
      withTitle: "About Nocta",
      action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
      keyEquivalent: ""
    )
    appMenu.addItem(.separator())
    appMenu.addItem(
      withTitle: "Hide Nocta",
      action: #selector(NSApplication.hide(_:)),
      keyEquivalent: "h"
    )
    let hideOthers = appMenu.addItem(
      withTitle: "Hide Others",
      action: #selector(NSApplication.hideOtherApplications(_:)),
      keyEquivalent: "h"
    )
    hideOthers.keyEquivalentModifierMask = [.command, .option]
    appMenu.addItem(
      withTitle: "Show All",
      action: #selector(NSApplication.unhideAllApplications(_:)),
      keyEquivalent: ""
    )
    appMenu.addItem(.separator())
    appMenu.addItem(
      withTitle: "Quit Nocta",
      action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q"
    )

    // Edit (needed for copy/paste inside the web view)
    let editItem = NSMenuItem()
    mainMenu.addItem(editItem)
    let editMenu = NSMenu(title: "Edit")
    editItem.submenu = editMenu
    editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
    let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
    redo.keyEquivalentModifierMask = [.command, .shift]
    editMenu.addItem(.separator())
    editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    editMenu.addItem(
      withTitle: "Select All",
      action: #selector(NSText.selectAll(_:)),
      keyEquivalent: "a"
    )

    // View
    let viewItem = NSMenuItem()
    mainMenu.addItem(viewItem)
    let viewMenu = NSMenu(title: "View")
    viewItem.submenu = viewMenu
    let reload = viewMenu.addItem(
      withTitle: "Reload",
      action: #selector(reloadPage(_:)),
      keyEquivalent: "r"
    )
    reload.target = self
    viewMenu.addItem(.separator())
    let home = viewMenu.addItem(
      withTitle: "Go to Nocta",
      action: #selector(goHome(_:)),
      keyEquivalent: ""
    )
    home.target = self
    viewMenu.addItem(.separator())
    let zoomInItem = viewMenu.addItem(
      withTitle: "Zoom In",
      action: #selector(zoomIn(_:)),
      keyEquivalent: "+"
    )
    zoomInItem.target = self
    let zoomOutItem = viewMenu.addItem(
      withTitle: "Zoom Out",
      action: #selector(zoomOut(_:)),
      keyEquivalent: "-"
    )
    zoomOutItem.target = self
    let actual = viewMenu.addItem(
      withTitle: "Actual Size",
      action: #selector(actualSize(_:)),
      keyEquivalent: "0"
    )
    actual.target = self
    actual.keyEquivalentModifierMask = [.command, .shift]
    viewMenu.addItem(.separator())
    let fullScreen = viewMenu.addItem(
      withTitle: "Toggle Full Screen",
      action: #selector(NSWindow.toggleFullScreen(_:)),
      keyEquivalent: "f"
    )
    fullScreen.keyEquivalentModifierMask = [.command, .control]

    // Window
    let windowItem = NSMenuItem()
    mainMenu.addItem(windowItem)
    let windowMenu = NSMenu(title: "Window")
    windowItem.submenu = windowMenu
    windowMenu.addItem(
      withTitle: "Minimize",
      action: #selector(NSWindow.performMiniaturize(_:)),
      keyEquivalent: "m"
    )
    windowMenu.addItem(
      withTitle: "Zoom",
      action: #selector(NSWindow.performZoom(_:)),
      keyEquivalent: ""
    )
    NSApp.windowsMenu = windowMenu

    NSApp.mainMenu = mainMenu
  }
}
