import { useMemo, useState } from 'react'
import {
  addDays,
  addMinutes,
  differenceInCalendarDays,
  endOfWeek,
  format,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { Plus } from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { formatTime, getMonthGrid, minutesSinceMidnight } from '../lib/date'
import { expandEvents } from '../lib/recurrence'
import { eventsForDay } from '../lib/date'
import type { DisplayEvent } from '../types'

export function MonthView() {
  const {
    cursor,
    settings,
    visibleEvents,
    calendars,
    openEditor,
    updateEvent,
    setCursor,
    setView,
    toast,
  } = useStore()
  const [dragOver, setDragOver] = useState<string | null>(null)
  const [dragging, setDragging] = useState<DisplayEvent | null>(null)
  const isMobile = useMediaQuery('(max-width: 640px)')
  const [selectedKey, setSelectedKey] = useState(() => format(new Date(), 'yyyy-MM-dd'))

  const days = useMemo(() => getMonthGrid(cursor, settings.weekStartsOn), [cursor, settings.weekStartsOn])
  const maxChips = days.length <= 35 ? 4 : 3
  const rangeStart = startOfWeek(startOfMonth(cursor), { weekStartsOn: settings.weekStartsOn })
  const rangeEnd = addDays(endOfWeek(days[days.length - 1], { weekStartsOn: settings.weekStartsOn }), 1)

  const occurrences = useMemo(
    () => expandEvents(visibleEvents, rangeStart, rangeEnd),
    [visibleEvents, rangeStart, rangeEnd],
  )

  const eventsByDay = useMemo(() => {
    const map = new Map<string, DisplayEvent[]>()
    for (const day of days) {
      map.set(format(day, 'yyyy-MM-dd'), eventsForDay(occurrences, day))
    }
    return map
  }, [days, occurrences])

  const calendarColor = (id: string) => calendars.find((c) => c.id === id)?.color || '#c8f169'
  const selectedDate = parseISO(selectedKey)
  const selectedEvents = eventsByDay.get(selectedKey) || []

  const createOnDay = (day: Date) => {
    const start = new Date(day)
    start.setHours(9, 0, 0, 0)
    if (isToday(day) && start < new Date()) {
      const next = new Date()
      next.setMinutes(next.getMinutes() < 30 ? 30 : 60, 0, 0)
      start.setTime(next.getTime())
    }
    openEditor(null, {
      start: start.toISOString(),
      end: addMinutes(start, 60).toISOString(),
      allDay: false,
      calendarId: calendars[0]?.id,
    })
  }

  const handleDrop = (day: Date) => {
    setDragOver(null)
    const ev = dragging
    setDragging(null)
    if (!ev) return
    const targetStart = new Date(ev.start)
    const targetEnd = new Date(ev.end)
    const currentStart = parseISO(ev.occurrenceStart)
    const delta = differenceInCalendarDays(day, currentStart)
    if (delta === 0) return
    updateEvent(ev.id, {
      start: addDays(targetStart, delta).toISOString(),
      end: addDays(targetEnd, delta).toISOString(),
    })
    if (ev.recurrence) toast('Recurring series moved')
  }

  return (
    <div className="view-pad">
      <div className="month">
        <div className="month-scroll">
          <div className="month-head">
            {days.slice(0, 7).map((day) => {
              const weekend = day.getDay() === 0 || day.getDay() === 6
              return (
                <div key={day.toISOString()} className={`month-weekday${weekend ? ' weekend' : ''}`}>
                  {format(day, 'EEE')}
                </div>
              )
            })}
          </div>
          <div className="month-grid">
            {days.map((day) => {
              const key = format(day, 'yyyy-MM-dd')
              const dayEvents = eventsByDay.get(key) || []
              const outside = day.getMonth() !== cursor.getMonth()
              const weekend = day.getDay() === 0 || day.getDay() === 6
              const visibleChips = dayEvents.slice(0, maxChips)
              const hidden = dayEvents.length - visibleChips.length
              return (
                <div
                  key={key}
                  className={`month-cell${outside ? ' outside' : ''}${isToday(day) ? ' today' : ''}${weekend ? ' weekend' : ''}${isMobile && selectedKey === key ? ' selected' : ''}${dragOver === key ? ' drag-over' : ''}`}
                  onClick={() => (isMobile ? setSelectedKey(key) : createOnDay(day))}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (dragOver !== key) setDragOver(key)
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget === e.target) setDragOver((prev) => (prev === key ? null : prev))
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    handleDrop(day)
                  }}
                >
                  <div className="month-cell-head">
                    <button
                      className="day-num"
                      onClick={(e) => {
                        e.stopPropagation()
                        setCursor(day)
                        setView('day')
                      }}
                      aria-label={`Open ${format(day, 'EEEE, MMMM d')}`}
                    >
                      {format(day, 'd')}
                    </button>
                    <button
                      className="month-add-btn"
                      aria-label={`Add event on ${format(day, 'MMMM d')}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        createOnDay(day)
                      }}
                    >
                      <Plus size={12} />
                    </button>
                  </div>

                  <div className="cell-events">
                    {visibleChips.map((ev) => (
                      <button
                        key={ev.occurrenceKey}
                        className={`chip${ev.allDay ? ' allday' : ''}${ev.done ? ' done' : ''}${dragging?.occurrenceKey === ev.occurrenceKey ? ' dim' : ''}`}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', ev.occurrenceKey)
                          e.dataTransfer.effectAllowed = 'move'
                          setDragging(ev)
                        }}
                        onDragEnd={() => {
                          setDragging(null)
                          setDragOver(null)
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          openEditor(ev)
                        }}
                        style={{ ['--cal-color' as string]: calendarColor(ev.calendarId) }}
                        title={`${ev.title}${ev.location ? ` · ${ev.location}` : ''}`}
                      >
                        <span className="dot" />
                        {!ev.allDay && (
                          <span className="chip-time">
                            {formatTime(parseISO(ev.occurrenceStart), settings.timeFormat).replace(':00', '')}
                          </span>
                        )}
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {ev.title}
                        </span>
                      </button>
                    ))}
                    {hidden > 0 && (
                      <button
                        className="more-events"
                        onClick={(e) => {
                          e.stopPropagation()
                          setCursor(day)
                          setView('day')
                        }}
                      >
                        +{hidden} more
                      </button>
                    )}
                  </div>

                  <div className="cell-dots">
                    {dayEvents.slice(0, 4).map((ev) => (
                      <span key={ev.occurrenceKey} style={{ ['--cal-color' as string]: calendarColor(ev.calendarId) }} />
                    ))}
                    {dayEvents.length > 4 && (
                      <span style={{ width: 10, height: 5, borderRadius: 9, background: 'var(--text-3)' }} />
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {isMobile && (
            <div className="month-day-panel">
              <div className="mdp-head">
                <div className="mdp-heading">
                  <span className="mdp-day">{format(selectedDate, 'EEEE')}</span>
                  <span className="mdp-date">{format(selectedDate, 'MMMM d')}</span>
                </div>
                <button className="mdp-add" onClick={() => createOnDay(selectedDate)}>
                  <Plus size={13} />
                  Add
                </button>
              </div>

              {selectedEvents.length === 0 ? (
                <div className="mdp-empty">Nothing planned. Tap Add to put something here.</div>
              ) : (
                <div className="mdp-list">
                  {selectedEvents.map((ev) => (
                    <button key={ev.occurrenceKey} className="mdp-event" onClick={() => openEditor(ev)}>
                      <span
                        className="mdp-bar"
                        style={{ background: calendarColor(ev.calendarId) }}
                      />
                      <span className="mdp-time">
                        {ev.allDay ? 'All day' : formatTime(parseISO(ev.occurrenceStart), settings.timeFormat)}
                      </span>
                      <span className="mdp-title">{ev.title}</span>
                      {ev.location && <span className="mdp-loc">{ev.location}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
