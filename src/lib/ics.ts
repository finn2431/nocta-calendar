import { format } from 'date-fns'
import type { CalEvent, Calendar, NewEventInput, Recurrence } from '../types'

function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
}

function unescapeText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
}

function fold(line: string): string {
  if (line.length <= 74) return line
  const chunks: string[] = []
  let rest = line
  while (rest.length > 74) {
    chunks.push(rest.slice(0, 74))
    rest = rest.slice(74)
  }
  chunks.push(rest)
  return chunks.join('\r\n ')
}

function stamp(date: Date): string {
  return `${format(date, "yyyyMMdd'T'HHmmss")}Z`
}

function exactDate(date: Date, allDay: boolean): string {
  if (allDay) return format(date, 'yyyyMMdd')
  return `${format(date, "yyyyMMdd'T'HHmmss")}Z`
}

function rrule(recurrence?: Recurrence): string {
  if (!recurrence) return ''
  const freq = recurrence.freq.toUpperCase()
  const parts = [`FREQ=${freq}`, `INTERVAL=${Math.max(1, recurrence.interval || 1)}`]
  if (recurrence.count) parts.push(`COUNT=${recurrence.count}`)
  if (recurrence.until) parts.push(`UNTIL=${stamp(new Date(recurrence.until))}`)
  return parts.join(';')
}

export function toIcs(events: CalEvent[], calendars: Calendar[]): string {
  const now = stamp(new Date())
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nocta//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Nocta',
  ]

  for (const event of events) {
    const calendar = calendars.find((c) => c.id === event.calendarId)
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${event.id}@nocta.local`)
    lines.push(`DTSTAMP:${now}`)
    lines.push(`DTSTART:${exactDate(new Date(event.start), event.allDay)}`)
    lines.push(`DTEND:${exactDate(new Date(event.end), event.allDay)}`)
    lines.push(`SUMMARY:${escapeText(event.title)}`)
    if (calendar) lines.push(`CATEGORIES:${escapeText(calendar.name)}`)
    if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`)
    if (event.notes) lines.push(`DESCRIPTION:${escapeText(event.notes)}`)
    if (event.recurrence) lines.push(`RRULE:${rrule(event.recurrence)}`)
    lines.push(`STATUS:CONFIRMED`)
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return `${lines.map(fold).join('\r\n')}\r\n`
}

function parseDateValue(value: string, params: string, endOfEvent: boolean): { date: Date; allDay: boolean } {
  const clean = value.trim()
  const isDateOnly = /VALUE=DATE(?!-TIME)/i.test(params) || /^\d{8}$/.test(clean)
  if (/^\d{8}$/.test(clean)) {
    const y = Number(clean.slice(0, 4))
    const m = Number(clean.slice(4, 6))
    const d = Number(clean.slice(6, 8))
    const date = new Date(y, m - 1, d, endOfEvent ? 0 : 0, 0, 0, 0)
    return { date, allDay: isDateOnly }
  }
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/)
  if (match) {
    const [, y, mo, d, h, mi, s, z] = match
    const date = z
      ? new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)))
      : new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s))
    return { date, allDay: false }
  }
  return { date: new Date(clean), allDay: isDateOnly }
}

function parseRRule(value: string): Recurrence | undefined {
  const fields = new Map<string, string>()
  for (const part of value.split(';')) {
    const [key, ...rest] = part.split('=')
    if (key) fields.set(key.toUpperCase(), rest.join('='))
  }
  const freqMap: Record<string, Recurrence['freq']> = {
    DAILY: 'daily',
    WEEKLY: 'weekly',
    MONTHLY: 'monthly',
  }
  const freq = freqMap[(fields.get('FREQ') || '').toUpperCase()]
  if (!freq) return undefined
  const recurrence: Recurrence = {
    freq,
    interval: Number(fields.get('INTERVAL') || 1) || 1,
  }
  if (fields.get('COUNT')) recurrence.count = Number(fields.get('COUNT'))
  const until = fields.get('UNTIL')
  if (until) {
    const parsed = parseDateValue(until, '', true)
    if (!Number.isNaN(parsed.date.getTime())) recurrence.until = parsed.date.toISOString()
  }
  return recurrence
}

interface RawProperty {
  key: string
  params: string
  value: string
}

function parseProperty(line: string): RawProperty | null {
  const colon = line.indexOf(':')
  if (colon === -1) return null
  const left = line.slice(0, colon)
  const value = line.slice(colon + 1)
  const [key, ...paramParts] = left.split(';')
  return { key: key.toUpperCase(), params: paramParts.join(';'), value }
}

/**
 * Small, dependency-free iCalendar importer. Supports the common single-event
 * fields and basic RRULEs. Timezones other than UTC are interpreted as local.
 */
export function parseIcs(text: string): NewEventInput[] {
  const unfolded = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '')
  const lines = unfolded.split(/\r?\n/)
  const events: NewEventInput[] = []
  let inEvent = false
  let props: RawProperty[] = []

  const flush = () => {
    if (!inEvent || !props.length) return
    const get = (key: string) => props.find((p) => p.key === key)
    const getValue = (key: string) => {
      const prop = get(key)
      return prop ? unescapeText(prop.value) : ''
    }
    const startProp = get('DTSTART')
    if (!startProp) return
    const startParsed = parseDateValue(startProp.value, startProp.params, false)
    const endProp = get('DTEND')
    let end: Date
    if (endProp) {
      end = parseDateValue(endProp.value, endProp.params, true).date
    } else {
      end = new Date(startParsed.date.getTime() + (startParsed.allDay ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000))
    }
    if (Number.isNaN(startParsed.date.getTime()) || Number.isNaN(end.getTime())) return
    if (end <= startParsed.date) {
      end = new Date(startParsed.date.getTime() + (startParsed.allDay ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000))
    }
    const rruleProp = get('RRULE')
    events.push({
      title: getValue('SUMMARY') || 'Imported event',
      start: startParsed.date.toISOString(),
      end: end.toISOString(),
      allDay: startParsed.allDay,
      location: getValue('LOCATION') || undefined,
      notes: getValue('DESCRIPTION') || undefined,
      recurrence: rruleProp ? parseRRule(rruleProp.value) : undefined,
      source: 'local',
    })
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    if (line === 'BEGIN:VEVENT') {
      inEvent = true
      props = []
      continue
    }
    if (line === 'END:VEVENT') {
      flush()
      inEvent = false
      props = []
      continue
    }
    if (!inEvent) continue
    const prop = parseProperty(line)
    if (prop) props.push(prop)
  }

  return events.slice(0, 500)
}
