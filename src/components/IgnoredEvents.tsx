import { Eye } from 'lucide-react'
import { useStore } from '../store/CalendarStore'

export function IgnoredEvents() {
  const { events, ignored, toggleIgnored } = useStore()
  const list = events.filter((event) => ignored.includes(event.id))
  if (!list.length) return null

  return (
    <div className="shared-section">
      <div className="shared-head">
        <Eye size={13} />
        <h4>Ignored for you</h4>
      </div>
      <p className="settings-note">
        These events stay in shared calendars for everyone else but are hidden from your views, Up next and
        reminders.
      </p>
      <div className="shared-list">
        {list.map((event) => (
          <div key={event.id} className="manager-row">
            <div className="manager-main">
              <span className="manager-title">{event.title}</span>
              <span className="manager-meta">
                {new Date(event.start).toLocaleDateString()}
              </span>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => toggleIgnored(event.id)}>
              <Eye size={12} /> Show again
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
