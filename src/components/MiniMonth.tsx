import { useEffect, useMemo, useState } from 'react'
import {
  addDays,
  addMonths,
  endOfMonth,
  format,
  isSameDay,
  isToday,
  parseISO,
  startOfMonth,
} from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { dateKey, getMonthGrid, startOfWeekLocal } from '../lib/date'
import { expandEvents } from '../lib/recurrence'

export function MiniMonth() {
  const { cursor, settings, visibleEvents, setCursor } = useStore()
  const [month, setMonth] = useState(() => startOfMonth(cursor))

  useEffect(() => {
    if (startOfMonth(month).getTime() !== startOfMonth(cursor).getTime()) {
      setMonth(startOfMonth(cursor))
    }
  }, [cursor, month])

  const days = useMemo(() => getMonthGrid(month, settings.weekStartsOn), [month, settings.weekStartsOn])
  const monthStart = startOfWeekLocal(startOfMonth(month), settings.weekStartsOn)
  const rangeEnd = endOfMonth(addMonths(month, 1))
  const occurrences = useMemo(
    () => expandEvents(visibleEvents, monthStart, addDays(rangeEnd, 14)),
    [visibleEvents, monthStart, rangeEnd],
  )
  const daysWithEvents = useMemo(() => {
    const set = new Set<string>()
    for (const ev of occurrences) set.add(dateKey(parseISO(ev.occurrenceStart)))
    return set
  }, [occurrences])

  const weekdays = useMemo(() => {
    const start = startOfWeekLocal(new Date(), settings.weekStartsOn)
    return Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'EEEEE'))
  }, [settings.weekStartsOn])

  return (
    <div className="mini">
      <div className="mini-head">
        <div className="mini-month">{format(month, 'MMMM yyyy')}</div>
        <button
          className="mini-nav"
          aria-label="Previous month"
          onClick={() => setMonth((m) => addMonths(m, -1))}
        >
          <ChevronLeft size={13} />
        </button>
        <button className="mini-nav" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}>
          <ChevronRight size={13} />
        </button>
      </div>
      <div className="mini-grid">
        {weekdays.map((d, i) => (
          <div className="mini-weekday" key={`${d}-${i}`}>
            {d}
          </div>
        ))}
        {days.map((day) => {
          const outside = day.getMonth() !== month.getMonth()
          const selected = isSameDay(day, cursor)
          const today = isToday(day)
          const hasEvents = daysWithEvents.has(dateKey(day))
          return (
            <button
              key={day.toISOString()}
              className={`mini-day${outside ? ' outside' : ''}${selected ? ' selected' : ''}${today ? ' today' : ''}`}
              onClick={() => setCursor(day)}
              aria-label={format(day, 'EEEE, MMMM d')}
              aria-current={selected ? 'date' : undefined}
            >
              {format(day, 'd')}
              {hasEvents && <span className="mini-dot" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
