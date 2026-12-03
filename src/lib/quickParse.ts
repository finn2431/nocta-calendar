import {
  addDays,
  addHours,
  addMinutes,
  addMonths,
  addWeeks,
  format,
  setHours,
  setMinutes,
  startOfDay,
} from 'date-fns'

export interface ParsedQuickEvent {
  title: string
  start: Date
  end: Date
  allDay: boolean
}

interface DateMatch {
  date: Date
  explicit: boolean
  text: string
}

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
}

function atTime(base: Date, hour: number, minute = 0): Date {
  return setMinutes(setHours(startOfDay(base), hour), minute)
}

function nextHalfHour(date: Date): Date {
  const d = new Date(date)
  d.setSeconds(0, 0)
  const minutes = d.getMinutes()
  d.setMinutes(minutes < 30 ? 30 : 60)
  return d
}

function parseMeridiem(raw?: string): 'am' | 'pm' | null {
  if (!raw) return null
  const v = raw.toLowerCase().replace(/\./g, '')
  if (v.startsWith('a')) return 'am'
  if (v.startsWith('p')) return 'pm'
  return null
}

function hour24(hour: number, meridiem: 'am' | 'pm' | null): number {
  if (!meridiem) return hour
  const h = hour % 12
  return meridiem === 'pm' ? h + 12 : h
}

interface TimeMatch {
  startMinutes: number
  endMinutes?: number
  text: string
}

function extractTimeRange(input: string, now: Date): TimeMatch | null {
  const range = input.match(
    /\b(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
  )
  if (!range) return null
  const h1 = Number(range[1])
  const m1 = Number(range[2] || 0)
  const mer1 = parseMeridiem(range[3])
  const h2 = Number(range[4])
  const m2 = Number(range[5] || 0)
  const mer2 = parseMeridiem(range[6])
  if (h1 > 23 || h2 > 24) return null

  let endMer = mer2 || mer1
  let startMer = mer1 || mer2
  // "11-1pm" should mean 11am, not 11pm.
  if (!mer1 && mer2 === 'pm' && h1 > h2) startMer = 'am'
  // "3-5pm" inherits pm for the start.
  let startHour = hour24(h1, startMer)
  let endHour = hour24(h2, endMer)
  if (!mer1 && !mer2) {
    if (startHour < 8) startHour += 12
    if (endHour < 8) endHour += 12
  }
  let startMinutes = startHour * 60 + m1
  let endMinutes = endHour * 60 + m2
  if (endMinutes <= startMinutes) {
    if (endMinutes + 12 * 60 > startMinutes) endMinutes += 12 * 60
    else endMinutes += 24 * 60
  }
  return { startMinutes, endMinutes, text: range[0] }
}

function extractTime(input: string): TimeMatch | null {
  const word = input.match(/\b(noon|midnight|morning|afternoon|evening|tonight)\b/i)
  if (word) {
    const key = word[1].toLowerCase()
    const map: Record<string, number> = {
      noon: 12 * 60,
      midnight: 0,
      morning: 9 * 60,
      afternoon: 14 * 60,
      evening: 18 * 60,
      tonight: 20 * 60,
    }
    return { startMinutes: map[key], text: word[0] }
  }

  const explicit = input.match(/\b(?:at\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i)
  if (explicit) {
    const hour = Number(explicit[1])
    if (hour <= 12) {
      return {
        startMinutes: hour24(hour, parseMeridiem(explicit[3])) * 60 + Number(explicit[2] || 0),
        text: explicit[0],
      }
    }
  }

  const colon = input.match(/\b(\d{1,2}):(\d{2})\b/)
  if (colon) {
    const hour = Number(colon[1])
    const minute = Number(colon[2])
    if (hour <= 23 && minute <= 59) {
      return { startMinutes: hour * 60 + minute, text: colon[0] }
    }
  }

  const atPlain = input.match(/\b(?:at|@)\s+(\d{1,2})\b/i)
  if (atPlain) {
    const hour = Number(atPlain[1])
    if (hour <= 24) {
      const normalized = hour === 24 ? 0 : hour
      return { startMinutes: normalized * 60, text: atPlain[0] }
    }
  }
  return null
}

function extractDate(input: string, now: Date): DateMatch | null {
  const iso = input.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)
  if (iso) {
    const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    return { date, explicit: true, text: iso[0] }
  }

  const numeric = input.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/)
  if (numeric) {
    const yearRaw = numeric[3] ? Number(numeric[3]) : now.getFullYear()
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw
    const date = new Date(year, Number(numeric[1]) - 1, Number(numeric[2]))
    if (!Number.isNaN(date.getTime())) return { date, explicit: true, text: numeric[0] }
  }

  const monthName = input.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/i,
  )
  if (monthName) {
    const month = MONTHS[monthName[1].toLowerCase()]
    const year = monthName[3] ? Number(monthName[3]) : now.getFullYear()
    let date = new Date(year, month, Number(monthName[2]))
    if (!monthName[3] && date < startOfDay(now)) date = addMonths(date, 1)
    return { date, explicit: true, text: monthName[0] }
  }

  const inDays = input.match(/\bin\s+(\d+)\s+(days?|weeks?|months?)\b/i)
  if (inDays) {
    const amount = Number(inDays[1])
    const unit = inDays[2].toLowerCase()
    const date = unit.startsWith('day')
      ? addDays(now, amount)
      : unit.startsWith('week')
        ? addWeeks(now, amount)
        : addMonths(now, amount)
    return { date, explicit: true, text: inDays[0] }
  }

  const relative = input.match(/\b(today|tonight|tomorrow|day after tomorrow|next week|next month)\b/i)
  if (relative) {
    const key = relative[1].toLowerCase()
    let date = startOfDay(now)
    if (key === 'tomorrow') date = addDays(date, 1)
    else if (key === 'day after tomorrow') date = addDays(date, 2)
    else if (key === 'next week') date = addWeeks(date, 1)
    else if (key === 'next month') date = addMonths(date, 1)
    return { date, explicit: true, text: relative[0] }
  }

  const weekday = input.match(/\b(next|this|coming)?\s*(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)\b/i)
  if (weekday) {
    const modifier = (weekday[1] || '').toLowerCase()
    const target = WEEKDAYS[weekday[2].toLowerCase()]
    let delta = (target - now.getDay() + 7) % 7
    if (modifier === 'next') delta = delta === 0 ? 7 : delta
    if (!modifier && delta === 0) delta = 7
    const date = addDays(startOfDay(now), delta)
    return { date, explicit: true, text: weekday[0] }
  }

  const ordinal = input.match(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/i)
  if (ordinal) {
    const day = Number(ordinal[1])
    let date = new Date(now.getFullYear(), now.getMonth(), day)
    if (date < startOfDay(now)) date = addMonths(date, 1)
    return { date, explicit: true, text: ordinal[0] }
  }

  return null
}

function extractDuration(input: string): { minutes: number; text: string } | null {
  const half = input.match(/\bfor\s+half\s+an?\s+hour\b/i)
  if (half) return { minutes: 30, text: half[0] }
  const match = input.match(
    /\b(?:for|lasting|duration)\s+(?:an?\s+)?(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i,
  )
  if (!match) return null
  const amount = Number(match[1])
  const unit = match[2].toLowerCase()
  const minutes = unit.startsWith('h') ? Math.round(amount * 60) : Math.round(amount)
  if (minutes <= 0 || minutes > 24 * 60) return null
  return { minutes, text: match[0] }
}

function stripText(input: string, fragments: string[], allDay: boolean): string {
  let title = input
  for (const fragment of fragments) {
    if (fragment) title = title.replace(fragment, ' ')
  }
  if (allDay) title = title.replace(/\ball[\s-]?day\b/gi, ' ')
  title = title
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '')
    .replace(/\s+(?:at|on|for|from|by|the|this|next)$/i, '')
    .replace(/^(?:at|on|for|from|by)\s+/i, '')
    .replace(/\s*[-–—]\s*$/, '')
    .trim()
  if (!title) title = 'New event'
  return title.charAt(0).toUpperCase() + title.slice(1)
}

/**
 * Pragmatic natural-language quick-add parser. Handles the common phrasings
 * without trying to be a full NLP engine.
 */
export function parseQuickEvent(
  input: string,
  now = new Date(),
  defaults: { durationMinutes?: number } = {},
): ParsedQuickEvent {
  const raw = input.trim()
  const fragments: string[] = []
  const allDay = /\ball[\s-]?day\b/i.test(raw)
  if (allDay) fragments.push(raw.match(/\ball[\s-]?day\b/i)?.[0] || '')

  const duration = extractDuration(raw)
  if (duration) fragments.push(duration.text)

  const dateMatch = extractDate(raw, now)
  if (dateMatch) fragments.push(dateMatch.text)

  let time = extractTimeRange(raw, now)
  if (time) fragments.push(time.text)
  else {
    time = extractTime(raw)
    if (time) fragments.push(time.text)
  }

  const baseDate = dateMatch?.date || startOfDay(now)
  const defaultDuration = defaults.durationMinutes || 60
  const explicitDate = Boolean(dateMatch)

  let start: Date
  let end: Date

  if (allDay) {
    start = startOfDay(baseDate)
    const days = dateMatch && dateMatch.explicit && duration && duration.minutes >= 24 * 60 ? Math.round(duration.minutes / (24 * 60)) : 1
    end = addDays(start, Math.max(1, days))
  } else if (time) {
    start = addMinutes(startOfDay(baseDate), time.startMinutes)
    if (time.endMinutes != null) {
      const startOfDayMinutes = Math.floor(time.startMinutes / (24 * 60)) * 24 * 60
      end = addMinutes(startOfDay(baseDate), time.endMinutes)
      if (end <= start) end = addDays(end, 1)
      void startOfDayMinutes
    } else {
      end = addMinutes(start, duration?.minutes || defaultDuration)
    }
    if (!explicitDate && start <= now) {
      start = addDays(start, 1)
      end = addDays(end, 1)
    }
  } else if (explicitDate) {
    start = atTime(baseDate, 9)
    end = addMinutes(start, duration?.minutes || defaultDuration)
    if (start <= now && format(baseDate, 'yyyy-MM-dd') === format(now, 'yyyy-MM-dd')) {
      start = nextHalfHour(now)
      end = addMinutes(start, duration?.minutes || defaultDuration)
    }
  } else {
    start = nextHalfHour(now)
    end = addMinutes(start, duration?.minutes || defaultDuration)
  }

  if (start.getSeconds()) start.setSeconds(0, 0)
  if (end <= start) end = addHours(start, 1)

  return {
    title: stripText(raw, fragments, allDay),
    start,
    end: allDay ? end : end,
    allDay,
  }
}
