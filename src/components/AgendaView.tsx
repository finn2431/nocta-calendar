import { useMemo } from 'react'
import { addDays, format, isSameDay, isToday, parseISO, startOfDay } from 'date-fns'
import { CalendarPlus, Clock3 } from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { eventsForDay, formatTime, getAgendaRange, relativeDayLabel } from '../lib/date'
import { expandEvents } from '../lib/recurrence'
import type { DisplayEvent } from '../types'

export function AgendaView() {
  const {
    cursor,
    settings,
    visibleEvents,
    calendars,
    openEditor,
    setCursor,
    setView,
  } = useStore()
  const range = useMemo(() => getAgendaRange(cursor, 45), [cursor])
  const occurrences = useMemo(
    () => expandEvents(visibleEvents, range.start, range.end),
    [visibleEvents, range.start, range.end],
  )

  const groups = useMemo(() => {
    const list: Array<{ day: Date; events: DisplayEvent[] }> = []
    for (const day of range.days) {
      const events = eventsForDay(occurrences, day)
      if (events.length) list.push({ day, events })
    }
    return list
  }, [occurrences, range.days])

  const colorFor = (id: string) => calendars.find((c) => c.id === id)?.color || '#c8f169'
  const total = groups.reduce((acc, g) => acc + g.events.length, 0)

  return (
    <div className="agenda">
      <div className="agenda-inner">
        <div className="agenda-top">
          <div className="agenda-window">
            {format(range.start, 'MMM d')} – {format(addDays(range.end, -1), 'MMM d, yyyy')} · {total}{' '}
            {total === 1 ? 'event' : 'events'}
          </div>
          <button
            className="btn btn-sm"
            onClick={() =>
              openEditor(null, {
                calendarId: calendars[0]?.id,
                start: startOfDay(cursor).toISOString(),
                end: addDays(startOfDay(cursor), 1).toISOString(),
                allDay: true,
              })
            }
          >
            <CalendarPlus size={13} />
            Add
          </button>
        </div>

        {groups.length === 0 && (
          <div className="agenda-empty-state">
            <Clock3 size={26} style={{ opacity: 0.5 }} />
            <h3>Nothing on the horizon</h3>
            <p>
              Your next 45 days are clear. Add something worth looking forward to, or ask Nocta AI to plan your week.
            </p>
            <button className="btn btn-sm" onClick={() => openEditor(null)}>
              <CalendarPlus size={13} />
              Create an event
            </button>
          </div>
        )}

        {groups.map(({ day, events }) => (
          <div key={day.toISOString()} className={`agenda-day${isToday(day) ? ' agenda-today' : ''}`}>
            <button
              className="agenda-date"
              onClick={() => {
                setCursor(day)
                setView('day')
              }}
              style={{ textAlign: 'left' }}
            >
              <span className="agenda-num">{format(day, 'd')}</span>
              <span className="agenda-date-meta">
                <span className="agenda-weekday">{format(day, 'EEEE')}</span>
                <span className="agenda-rel">
                  {isToday(day) ? 'Today' : isSameDay(day, addDays(new Date(), 1)) ? 'Tomorrow' : format(day, 'MMM yyyy')}
                </span>
              </span>
            </button>
            <div className="agenda-events">
              {events.map((ev) => {
                const start = parseISO(ev.occurrenceStart)
                const end = parseISO(ev.occurrenceEnd)
                const calendar = calendars.find((c) => c.id === ev.calendarId)
                return (
                  <button
                    key={ev.occurrenceKey}
                    className={`agenda-event${ev.done ? ' done' : ''}`}
                    onClick={() => openEditor(ev)}
                    style={{ ['--cal-color' as string]: colorFor(ev.calendarId) }}
                  >
                    <span className="agenda-time">
                      {ev.allDay ? 'All day' : formatTime(start, settings.timeFormat)}
                    </span>
                    <span className="agenda-bar" />
                    <span className="agenda-body">
                      <span className="agenda-title">{ev.title}</span>
                      <span className="agenda-meta">
                        {!ev.allDay && (
                          <span>
                            {formatTime(start, settings.timeFormat)} – {formatTime(end, settings.timeFormat)}
                          </span>
                        )}
                        {ev.location && <span>{ev.location}</span>}
                        {calendar && <span className="agenda-cal">{calendar.name}</span>}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
