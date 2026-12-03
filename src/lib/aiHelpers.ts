import { endOfDay, startOfDay } from 'date-fns'

/**
 * Parse model-supplied dates. Date-only values are treated as local dates,
 * optionally snapped to the end of that day, instead of UTC midnight.
 */
export function parseWhen(value: unknown, endOfDayValue = false, fallback = new Date()): Date {
  if (value instanceof Date) return value
  if (typeof value !== 'string' || !value.trim()) return fallback
  const raw = value.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number)
    const date = new Date(y, m - 1, d, endOfDayValue ? 23 : 0, endOfDayValue ? 59 : 0, 0, 0)
    return date
  }
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return fallback
  if (endOfDayValue && /^\d{4}-\d{2}-\d{2}T00:00/.test(raw)) return endOfDay(parsed)
  return parsed
}

export function calendarIdFor(state: { calendars: Array<{ id: string }> }, id?: string): string {
  return id || state.calendars[0]?.id || 'cal_personal'
}

export function dateOnly(value: string | Date): Date {
  const d = value instanceof Date ? value : new Date(value)
  return startOfDay(d)
}
