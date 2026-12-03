import { useMemo } from 'react'
import { addDays, format, isToday, parseISO } from 'date-fns'
import { useStore } from '../store/CalendarStore'
import { dateKey, getMonthGrid, startOfWeekLocal } from '../lib/date'
import { expandEvents } from '../lib/recurrence'
import type { DisplayEvent } from '../types'

interface DayInfo {
  count: number
  colors: string[]
}

export function YearView() {
  const { cursor, settings, visibleEvents, calendars, setCursor, setView, openEditor } = useStore()
  const year = cursor.getFullYear()

  const occurrences = useMemo(
    () => expandEvents(visibleEvents, new Date(year, 0, 1), new Date(year + 1, 0, 1)),
    [visibleEvents, year],
  )

  const byDay = useMemo(() => {
    const map = new Map<string, DayInfo>()
    for (const ev of occurrences) {
      const key = dateKey(parseISO(ev.occurrenceStart))
      const entry = map.get(key) || { count: 0, colors: [] }
      entry.count += 1
      const color = calendars.find((c) => c.id === ev.calendarId)?.color
      if (color && !entry.colors.includes(color) && entry.colors.length < 4) entry.colors.push(color)
      map.set(key, entry)
    }
    return map
  }, [occurrences, calendars])

  const weekdays = useMemo(() => {
    const start = startOfWeekLocal(new Date(year, 0, 4), settings.weekStartsOn)
    return Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'EEEEE'))
  }, [year, settings.weekStartsOn])

  const months = Array.from({ length: 12 }, (_, i) => new Date(year, i, 1))
  const total = occurrences.length

  return (
    <div className="year-view">
      <div className="year-head">
        <div>
          <div className="year-kicker">YEAR OVERVIEW</div>
          <div className="year-summary">
            {total} {total === 1 ? 'event' : 'events'} across {year}
          </div>
        </div>
        <button className="btn btn-sm" onClick={() => setCursor(new Date())}>
          Jump to {new Date().getFullYear() === year ? 'today' : year}
        </button>
      </div>
      <div className="year-grid">
        {months.map((month) => {
          const days = getMonthGrid(month, settings.weekStartsOn)
          const count = occurrences.filter(
            (ev) => parseISO(ev.occurrenceStart).getMonth() === month.getMonth(),
          ).length
          return (
            <section className="year-month" key={month.toISOString()}>
              <div className="year-month-head">
                <button
                  className="year-month-name"
                  onClick={() => {
                    setCursor(month)
                    setView('month')
                  }}
                  title={`Open ${format(month, 'MMMM yyyy')}`}
                >
                  {format(month, 'MMMM')}
                </button>
                <span className="year-month-count">{count || '—'}</span>
              </div>
              <div className="year-weekdays">
                {weekdays.map((d, i) => (
                  <span key={`${d}-${i}`}>{d}</span>
                ))}
              </div>
              <div className="year-days">
                {days.map((day) => {
                  const outside = day.getMonth() !== month.getMonth()
                  const info = byDay.get(dateKey(day))
                  const classes = [
                    'year-day',
                    outside ? 'outside' : '',
                    isToday(day) ? 'today' : '',
                    info ? 'busy' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')
                  return (
                    <button
                      key={day.toISOString()}
                      className={classes}
                      onClick={() => {
                        setCursor(day)
                        setView('day')
                      }}
                      onDoubleClick={() => {
                        setCursor(day)
                        openEditor(null, {
                          start: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9).toISOString(),
                          end: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10).toISOString(),
                        })
                      }}
                      title={`${format(day, 'EEEE, MMMM d')}${info ? ` · ${info.count} event${info.count === 1 ? '' : 's'}` : ''}`}
                    >
                      <span className="year-day-num">{format(day, 'd')}</span>
                      {info && (
                        <span className="year-dots">
                          {info.colors.slice(0, 3).map((color) => (
                            <i key={color} style={{ background: color }} />
                          ))}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
