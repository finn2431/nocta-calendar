import { addDays, addMonths, addWeeks, differenceInMinutes, parseISO } from 'date-fns'
import type { CalEvent, DisplayEvent, Recurrence } from '../types'

const MAX_OCCURRENCES = 600

function stepOccurrence(base: Date, recurrence: Recurrence, index: number): Date {
  const interval = Math.max(1, recurrence.interval || 1)
  if (recurrence.freq === 'daily') return addDays(base, index * interval)
  if (recurrence.freq === 'weekly') return addWeeks(base, index * interval)
  return addMonths(base, index * interval)
}

/**
 * Expand an event (possibly recurring) into concrete occurrences that overlap
 * the requested window. Recurrence exceptions are not supported yet.
 */
export function expandEvent(event: CalEvent, rangeStart: Date, rangeEnd: Date): DisplayEvent[] {
  const masterStart = parseISO(event.start)
  const masterEnd = parseISO(event.end)
  const durationMs = Math.max(0, masterEnd.getTime() - masterStart.getTime())

  if (!event.recurrence) {
    if (masterStart >= rangeEnd || masterEnd <= rangeStart) return []
    return [
      {
        ...event,
        occurrenceStart: event.start,
        occurrenceEnd: event.end,
        occurrenceKey: event.id,
      },
    ]
  }

  const until = event.recurrence.until ? parseISO(event.recurrence.until) : null
  const maxCount = event.recurrence.count ? Math.max(1, event.recurrence.count) : Infinity
  const out: DisplayEvent[] = []

  for (let i = 0; i < MAX_OCCURRENCES && i < maxCount; i++) {
    const occStart = stepOccurrence(masterStart, event.recurrence, i)
    if (until && occStart > until) break
    if (occStart > rangeEnd) break
    const occEnd = new Date(occStart.getTime() + durationMs)
    if (occEnd <= rangeStart) continue
    if (occStart < rangeStart && occEnd <= rangeStart) continue
    out.push({
      ...event,
      occurrenceStart: occStart.toISOString(),
      occurrenceEnd: occEnd.toISOString(),
      occurrenceKey: `${event.id}:${occStart.toISOString()}`,
    })
  }
  return out
}

export function expandEvents(events: CalEvent[], rangeStart: Date, rangeEnd: Date): DisplayEvent[] {
  const out = events.flatMap((ev) => expandEvent(ev, rangeStart, rangeEnd))
  return out.sort((a, b) => {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1
    return parseISO(a.occurrenceStart).getTime() - parseISO(b.occurrenceStart).getTime()
  })
}

export function eventDurationMinutes(event: CalEvent): number {
  return Math.max(15, differenceInMinutes(parseISO(event.end), parseISO(event.start)))
}

export interface PositionedEvent extends DisplayEvent {
  lane: number
  lanes: number
}

/**
 * Column layout for overlapping timed events in a day grid.
 */
export function layoutDayEvents(events: DisplayEvent[], day: Date): PositionedEvent[] {
  const dayStart = new Date(day)
  dayStart.setHours(0, 0, 0, 0)
  const timed = events
    .filter((ev) => !ev.allDay)
    .map((ev) => ({
      ev,
      start: parseISO(ev.occurrenceStart).getTime(),
      end: parseISO(ev.occurrenceEnd).getTime(),
    }))
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const positioned: PositionedEvent[] = []
  let cluster: typeof timed = []
  let clusterEnd = 0

  const flush = () => {
    if (!cluster.length) return
    const laneEnds: number[] = []
    const assigned = cluster.map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.start)
      if (lane === -1) {
        lane = laneEnds.length
        laneEnds.push(item.end)
      } else {
        laneEnds[lane] = item.end
      }
      return { ...item, lane }
    })
    const lanes = Math.max(1, laneEnds.length)
    for (const item of assigned) {
      positioned.push({ ...item.ev, lane: item.lane, lanes })
    }
    cluster = []
    clusterEnd = 0
  }

  for (const item of timed) {
    if (cluster.length && item.start >= clusterEnd) flush()
    cluster.push(item)
    clusterEnd = Math.max(clusterEnd, item.end)
  }
  flush()
  return positioned
}
