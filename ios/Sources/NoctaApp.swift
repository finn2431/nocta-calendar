import SwiftUI

@main
struct NoctaApp: App {
  var body: some Scene {
    WindowGroup {
      RootView()
        .preferredColorScheme(.dark)
        .statusBarHidden(false)
        .onOpenURL { url in
          if url.scheme?.lowercased() == "nocta", url.host == "listen" {
            Browser.shared.beginListening()
          }
        }
    }
  }
}
