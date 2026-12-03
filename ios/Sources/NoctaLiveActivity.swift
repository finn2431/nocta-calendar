import ActivityKit
import Foundation

enum NoctaLiveActivity {
  private struct Payload {
    let title: String
    let subtitle: String
    let homework: Int
    let recording: Bool

    init?(json: String) {
      guard
        let data = json.data(using: .utf8),
        let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      else { return nil }
      title = object["title"] as? String ?? "Nocta"
      subtitle = object["subtitle"] as? String ?? ""
      homework = object["homework"] as? Int ?? 0
      recording = object["recording"] as? Bool ?? false
    }
  }

  static func start(json: String) {
    guard #available(iOS 16.1, *), let payload = Payload(json: json) else { return }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

    Task {
      for activity in Activity<NoctaActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
      let attributes = NoctaActivityAttributes(startedAt: Date())
      let state = NoctaActivityAttributes.ContentState(
        title: payload.title,
        subtitle: payload.subtitle,
        homework: payload.homework,
        recording: payload.recording
      )
      _ = try? Activity.request(
        attributes: attributes,
        content: .init(state: state, staleDate: nil)
      )
    }
  }

  static func update(json: String) {
    guard #available(iOS 16.1, *), let payload = Payload(json: json) else { return }
    Task {
      for activity in Activity<NoctaActivityAttributes>.activities {
        let state = NoctaActivityAttributes.ContentState(
          title: payload.title,
          subtitle: payload.subtitle,
          homework: payload.homework,
          recording: payload.recording
        )
        await activity.update(.init(state: state, staleDate: nil))
      }
    }
  }

  static func end() {
    guard #available(iOS 16.1, *) else { return }
    Task {
      for activity in Activity<NoctaActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
  }
}
