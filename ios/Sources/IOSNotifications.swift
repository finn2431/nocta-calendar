import Foundation
import UserNotifications

/// Schedules local notifications for every reminder offset of every occurrence,
/// so reminders fire even when the app is closed.
final class IOSNotifications {
  static let shared = IOSNotifications()

  private let center = UNUserNotificationCenter.current()
  private let prefix = "nocta.event."
  private let formatter: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
  }()
  private let plainFormatter = ISO8601DateFormatter()

  private var authorized = false
  private var asked = false

  func sync(json: String) {
    guard let data = json.data(using: .utf8),
      let items = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
    else { return }

    requestAuthorizationIfNeeded { [weak self] granted in
      guard let self, granted else { return }
      self.replace(items)
    }
  }

  private func requestAuthorizationIfNeeded(completion: @escaping (Bool) -> Void) {
    if authorized {
      completion(true)
      return
    }
    center.getNotificationSettings { [weak self] settings in
      guard let self else { return }
      if settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional {
        self.authorized = true
        completion(true)
        return
      }
      if settings.authorizationStatus == .denied {
        completion(false)
        return
      }
      guard !self.asked else {
        completion(false)
        return
      }
      self.asked = true
      self.center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
        self.authorized = granted
        completion(granted)
      }
    }
  }

  private func replace(_ items: [[String: Any]]) {
    center.getPendingNotificationRequests { [weak self] pending in
      guard let self else { return }
      let stale = pending.map(\.identifier).filter { $0.hasPrefix(self.prefix) }
      self.center.removePendingNotificationRequests(withIdentifiers: stale)

      for item in items {
        self.schedule(item)
      }
    }
  }

  private func schedule(_ item: [String: Any]) {
    guard
      let id = item["id"] as? String,
      let title = item["title"] as? String,
      let startRaw = item["start"] as? String,
      let start = formatter.date(from: startRaw) ?? plainFormatter.date(from: startRaw)
    else { return }

    let body = item["body"] as? String ?? ""
    let offsets = (item["reminders"] as? [NSNumber])?.map { $0.intValue } ?? []

    for minutes in offsets {
      let fireDate = start.addingTimeInterval(-Double(minutes) * 60)
      if fireDate <= Date() { continue }
      let components = Calendar.current.dateComponents(
        [.year, .month, .day, .hour, .minute],
        from: fireDate
      )
      let content = UNMutableNotificationContent()
      content.title = title
      content.body = body
      content.sound = .default
      content.threadIdentifier = "nocta.events"
      let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
      let request = UNNotificationRequest(
        identifier: "\(prefix)\(id).\(minutes)",
        content: content,
        trigger: trigger
      )
      center.add(request)
    }
  }
}
