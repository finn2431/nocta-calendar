export interface PaperCalendar {
  name: string
  color?: string
}

export interface PaperEvent {
  calendar: string
  title: string
  start: Date
  end: Date
  allDay: boolean
  location?: string
  notes?: string
}

export interface ParsedPaper {
  calendars: PaperCalendar[]
  events: PaperEvent[]
  warnings: string[]
}

export const PAPER_IMPORT_PROMPT = `You convert photos of paper calendars into JSON for the Nocta calendar app.

Return ONLY valid JSON. No markdown, no comments, no explanation.

Schema:
{"calendars":[{"name":"Family","color":"#7cc4ff"}],"events":[{"calendar":"Family","title":"Dentist","date":"2026-03-04","start":"09:00","end":"10:00","location":"Main street 3","notes":"bring insurance card"}]}

Rules:
- If the page lists several people/columns, create one calendar per person and set "calendar" on each event.
- One object per entry. "date" is ISO yyyy-MM-dd. "start" and "end" are 24-hour HH:mm.
- For birthdays, holidays or entries without a time, set "allDay": true and omit start/end.
- For multi-day entries add "endDate": "yyyy-MM-dd".
- Keep titles as written. Put extra marks, colors or notes into "notes".
- Skip crossed-out or clearly cancelled entries. Do not invent events.`

const PALETTE = ['#7cc4ff', '#c8f169', '#ffb86b', '#c6a7ff', '#ff8fa3', '#6ee7c8', '#f5e663']

function extractJson(raw: string): unknown {
  let text = raw.trim()
  text = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const start = Math.min(
    ...[text.indexOf('{'), text.indexOf('[')].filter((index) => index >= 0),
  )
  if (!Number.isFinite(start) || start < 0) {
    throw new Error('No JSON found. Paste the complete JSON block from Gemini.')
  }
  const slice = text.slice(start)
  try {
    return JSON.parse(slice)
  } catch {
    const end = Math.max(slice.lastIndexOf('}'), slice.lastIndexOf(']'))
    if (end > 0) {
      try {
        return JSON.parse(slice.slice(0, end + 1))
      } catch {
        // fall through
      }
    }
    throw new Error('That JSON could not be parsed. Paste only the JSON block.')
  }
}

function clock(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const raw = String(value).trim()
  const match = raw.match(/^(\d{1,2})[:.](\d{2})/) || raw.match(/^(\d{1,2})$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = match[2] ? Number(match[2]) : 0
  if (hours > 23 || minutes > 59) return null
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function dateOnly(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null
}

function localDate(date: string, time = '00:00'): Date {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, h || 0, min || 0, 0, 0)
}

function normalizeHex(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : undefined
}

export function parsePaperCalendar(raw: string): ParsedPaper {
  const root = extractJson(raw)
  const warnings: string[] = []
  const records: Array<Record<string, unknown>> = []
  let calendarRecords: unknown[] = []

  if (Array.isArray(root)) {
    records.push(...(root as Array<Record<string, unknown>>))
  } else if (root && typeof root === 'object') {
    const object = root as Record<string, unknown>
    const events = object.events ?? object.entries ?? object.items
    if (Array.isArray(events)) records.push(...(events as Array<Record<string, unknown>>))
    if (Array.isArray(object.calendars)) calendarRecords = object.calendars as unknown[]
  }

  if (!records.length) {
    throw new Error('No events found. Expected { "calendars": […], "events": […] }.')
  }

  const calendars: PaperCalendar[] = []
  const seenCalendars = new Set<string>()
  const pushCalendar = (name: string, color?: string) => {
    const clean = name.trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (seenCalendars.has(key)) {
      const existing = calendars.find((calendar) => calendar.name.toLowerCase() === key)
      if (existing && !existing.color && color) existing.color = color
      return
    }
    seenCalendars.add(key)
    calendars.push({ name: clean, color })
  }

  calendarRecords.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return
    const object = entry as Record<string, unknown>
    const name = String(object.name ?? object.calendar ?? object.person ?? '').trim()
    if (!name) return
    pushCalendar(name, normalizeHex(object.color) || PALETTE[index % PALETTE.length])
  })

  const events: PaperEvent[] = []
  records.forEach((record, index) => {
    if (!record || typeof record !== 'object') return
    const title = String(record.title ?? record.summary ?? record.name ?? '').trim()
    const startRaw = record.start ?? record.date ?? record.begin
    const endRaw = record.end ?? record.endTime ?? record.finish
    const dateStr =
      dateOnly(record.date) ||
      dateOnly(startRaw) ||
      dateOnly(record.startDate) ||
      null

    if (!title) {
      warnings.push(`Entry ${index + 1} has no title and was skipped.`)
      return
    }
    if (!dateStr) {
      warnings.push(`“${title}” has no readable date and was skipped.`)
      return
    }

    const startClock =
      clock(record.startTime) ||
      clock(record.time) ||
      (typeof startRaw === 'string' && !startRaw.includes('T') ? clock(startRaw) : null) ||
      (typeof startRaw === 'string' && startRaw.includes('T') ? clock(startRaw.slice(11, 16)) : null)
    const endClock =
      clock(record.endTime) ||
      (typeof endRaw === 'string' && !endRaw.includes('T') ? clock(endRaw) : null) ||
      (typeof endRaw === 'string' && endRaw.includes('T') ? clock(endRaw.slice(11, 16)) : null)
    const allDay = Boolean(record.allDay ?? record.all_day) || !startClock

    let start: Date
    let end: Date
    if (allDay) {
      start = localDate(dateStr)
      const endDate = dateOnly(record.endDate) || dateOnly(endRaw) || dateStr
      const endDateObj = localDate(endDate)
      end = new Date(endDateObj)
      end.setDate(end.getDate() + 1)
      if (end <= start) end = new Date(start.getTime() + 86_400_000)
    } else {
      start = localDate(dateStr, startClock || '00:00')
      if (typeof endRaw === 'string' && endRaw.includes('T') && endClock) {
        end = localDate(dateStr, endClock)
      } else if (endClock) {
        end = localDate(dateOnly(record.endDate) || dateStr, endClock)
      } else {
        end = new Date(start.getTime() + 3_600_000)
      }
      if (end <= start) end = new Date(start.getTime() + 3_600_000)
    }

    const calendarName =
      String(record.calendar ?? record.calendarName ?? record.person ?? '').trim() || 'Imported'
    pushCalendar(calendarName)

    events.push({
      calendar: calendarName,
      title,
      start,
      end,
      allDay,
      location: typeof record.location === 'string' ? record.location : undefined,
      notes:
        typeof record.notes === 'string'
          ? record.notes
          : typeof record.description === 'string'
            ? record.description
            : undefined,
    })
  })

  if (!events.length) throw new Error('No events could be read from that JSON.')

  events.sort((a, b) => a.start.getTime() - b.start.getTime())
  return { calendars, events, warnings }
}
