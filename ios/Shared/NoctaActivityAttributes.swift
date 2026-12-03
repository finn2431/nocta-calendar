import ActivityKit
import Foundation

struct NoctaActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    var title: String
    var subtitle: String
    var homework: Int
    var recording: Bool
  }

  var startedAt: Date
}
