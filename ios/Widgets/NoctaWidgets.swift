import ActivityKit
import SwiftUI
import WidgetKit

private enum Theme {
  static let background = Color(red: 0.039, green: 0.043, blue: 0.051)
  static let surface = Color(red: 0.07, green: 0.075, blue: 0.086)
  static let lime = Color(red: 0.784, green: 0.945, blue: 0.412)
  static let text = Color(red: 0.93, green: 0.93, blue: 0.94)
  static let muted = Color(red: 0.55, green: 0.55, blue: 0.58)
}

@main
struct NoctaWidgets: WidgetBundle {
  var body: some Widget {
    NoctaLiveActivityWidget()
  }
}

struct NoctaLiveActivityWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: NoctaActivityAttributes.self) { context in
      NoctaLiveCard(state: context.state)
        .activityBackgroundTint(Theme.background)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 5) {
            Circle().fill(Theme.lime).frame(width: 6, height: 6)
            Text("NOCTA")
              .font(.system(size: 9, weight: .semibold, design: .rounded))
              .tracking(1.1)
              .foregroundStyle(Theme.muted)
          }
        }
        DynamicIslandExpandedRegion(.trailing) {
          if context.state.homework > 0 {
            Text("\(context.state.homework) homework")
              .font(.system(size: 10, weight: .medium))
              .foregroundStyle(Theme.lime)
          }
        }
        DynamicIslandExpandedRegion(.center) {
          VStack(spacing: 2) {
            Text(context.state.title)
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(Theme.text)
              .lineLimit(1)
            Text(context.state.subtitle)
              .font(.system(size: 10))
              .foregroundStyle(Theme.muted)
              .lineLimit(1)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          Link(destination: URL(string: "nocta://listen")!) {
            HStack(spacing: 6) {
              Image(systemName: "mic.fill")
              Text("Hold to record")
            }
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(Theme.background)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 7)
            .background(Theme.lime, in: Capsule())
          }
        }
      } compactLeading: {
        Image(systemName: "calendar").foregroundStyle(Theme.lime)
      } compactTrailing: {
        Image(systemName: "mic.fill").foregroundStyle(Theme.text)
      } minimal: {
        Image(systemName: "mic.fill").foregroundStyle(Theme.lime)
      }
    }
  }
}

private struct NoctaLiveCard: View {
  let state: NoctaActivityAttributes.ContentState

  var body: some View {
    HStack(alignment: .center, spacing: 14) {
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 5) {
          Circle().fill(Theme.lime).frame(width: 5, height: 5)
          Text(state.recording ? "LISTENING" : "UP NEXT")
            .font(.system(size: 8.5, weight: .semibold))
            .tracking(1.2)
            .foregroundStyle(Theme.muted)
        }
        Text(state.title)
          .font(.system(size: 14, weight: .semibold))
          .foregroundStyle(Theme.text)
          .lineLimit(1)
        Text(state.subtitle)
          .font(.system(size: 10.5))
          .foregroundStyle(Theme.muted)
          .lineLimit(1)
        if state.homework > 0 {
          Text("\(state.homework) open homework")
            .font(.system(size: 9.5, weight: .medium))
            .foregroundStyle(Theme.lime)
        }
      }

      Spacer(minLength: 8)

      Link(destination: URL(string: "nocta://listen")!) {
        VStack(spacing: 4) {
          Image(systemName: "mic.fill")
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(Theme.background)
            .frame(width: 40, height: 40)
            .background(Theme.lime, in: Circle())
          Text("hold")
            .font(.system(size: 8, weight: .medium))
            .foregroundStyle(Theme.muted)
        }
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
    .background(Theme.background)
  }
}
