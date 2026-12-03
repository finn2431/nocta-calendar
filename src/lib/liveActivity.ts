import { useEffect, useRef, useState } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { expandEvents } from './recurrence'
import type { CalEvent, Calendar, Settings } from '../types'

/**
 * Keeps an iOS Live Activity in sync with the next event and the open homework
 * count. The activity itself is rendered by the widget extension; starting it
 * here needs no App Group because the state is passed with the activity.
 */
export function useLiveActivity(
  events: CalEvent[],
  calendars: Calendar[],
  settings: Settings,
  openHomework: number,
): void {
  const startedRef = useRef(false)
  const [bridgeTick, setBridgeTick] = useState(0)

  useEffect(() => {
    const ready = () => setBridgeTick((value) => value + 1)
    window.addEventListener('nocta:bridge-ready', ready)
    return () => window.removeEventListener('nocta:bridge-ready', ready)
  }, [])

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.noctaNative : undefined
    if (!bridge?.startLiveActivity) return

    const now = new Date()
    const timetableIds = new Set(
      calendars
        .filter((calendar) => calendar.name.trim().toLowerCase() === 'timetable')
        .map((calendar) => calendar.id),
    )
    const next = expandEvents(events, now, addDays(now, 14)).find(
      (event) =>
        !event.allDay &&
        !event.done &&
        !event.schoolLessonId &&
        !timetableIds.has(event.calendarId) &&
        parseISO(event.occurrenceStart) > now,
    )
    const payload = JSON.stringify({
      title: next ? next.title : 'Nocta',
      subtitle: next
        ? `${format(parseISO(next.occurrenceStart), 'EEE HH:mm')}${next.location ? ` · ${next.location}` : ''}`
        : 'Nothing coming up',
      homework: openHomework,
      recording: false,
    })

    if (!startedRef.current) {
      startedRef.current = true
      bridge.startLiveActivity(payload)
    } else {
      bridge.updateLiveActivity?.(payload)
    }
  }, [events, calendars, settings.timeFormat, openHomework, bridgeTick])
}
