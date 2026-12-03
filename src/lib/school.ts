import { addDays, format, startOfDay, startOfWeek } from 'date-fns'
import type { NewEventInput, SchoolLesson } from '../types'

export const DAY_LABELS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const

const DAY_ALIASES: Record<string, number> = {
  monday: 0, mon: 0, mo: 0, montag: 0,
  tuesday: 1, tue: 1, tues: 1, di: 1, die: 1, dienstag: 1, din: 1,
  wednesday: 2, wed: 2, weds: 2, mi: 2, mit: 2, mittwoch: 2,
  thursday: 3, thu: 3, thur: 3, thurs: 3, do: 3, don: 3, donnerstag: 3,
  friday: 4, fri: 4, fr: 4, freitag: 4,
  saturday: 5, sat: 5, sa: 5, samstag: 5,
  sunday: 6, sun: 6, su: 6, sonntag: 6,
}

/** Subject families so "Englisch" matches "English" and "Mathe" matches "Math". */
const SUBJECT_GROUPS: string[][] = [
  ['english', 'englisch', 'eng', 'e'],
  ['german', 'deutsch', 'ger', 'd'],
  ['math', 'maths', 'mathematics', 'mathe', 'mathematik', 'ma'],
  ['physics', 'physik', 'ph'],
  ['chemistry', 'chemie', 'ch'],
  ['biology', 'biologie', 'bio', 'bi'],
  ['history', 'geschichte', 'ge', 'hist'],
  ['geography', 'geografie', 'geographie', 'erdkunde', 'geo'],
  ['french', 'franzosisch', 'francais', 'fra'],
  ['spanish', 'spanisch', 'espanol', 'spa'],
  ['latin', 'latein', 'lat'],
  ['sport', 'sports', 'sportunterricht', 'pe'],
  ['music', 'musik', 'mu'],
  ['art', 'kunst', 'ku'],
  ['religion', 'religionslehre', 'ethik', 're'],
  ['computer science', 'informatik', 'informatics', 'cs', 'it'],
  ['economics', 'wirtschaft', 'wirtschaftslehre', 'wirt'],
  ['politics', 'politik', 'sozialkunde', 'po'],
  ['philosophy', 'philosophie', 'phil'],
  ['drama', 'theater', 'darstellendes spiel'],
  ['technology', 'technik', 'werkerziehung', 'werken'],
]

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

export function normalizeSubject(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function subjectKey(value: string): string {
  const normalized = normalizeSubject(value)
  if (!normalized) return ''
  const group = SUBJECT_GROUPS.find((aliases) => aliases.includes(normalized))
  return group ? group[0] : normalized
}

export function subjectsMatch(a: string, b: string): boolean {
  if (!a.trim() || !b.trim()) return false
  const keyA = subjectKey(a)
  const keyB = subjectKey(b)
  if (keyA === keyB) return true
  const normA = normalizeSubject(a)
  const normB = normalizeSubject(b)
  return normA.includes(normB) || normB.includes(normA)
}

export function prettySubject(value: string): string {
  const clean = value.trim()
  if (!clean) return 'Homework'
  if (/[A-ZÄÖÜ]/.test(clean)) return clean
  return clean
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ')
}

export function findSubjectName(lessons: SchoolLesson[], value: string): string | undefined {
  const match = lessons.find((lesson) => subjectsMatch(lesson.subject, value))
  return match?.subject
}

// ---------------------------------------------------------------------------
// Timetable parsing
// ---------------------------------------------------------------------------

function parseDay(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // 1 = Monday … 7 = Sunday (ISO). 0 is treated as Monday for AI output
    // that forgot the offset.
    if (value === 0) return 0
    if (value >= 1 && value <= 7) return Math.floor(value) - 1
    return null
  }
  if (typeof value !== 'string') return null
  const normalized = stripDiacritics(value).toLowerCase().trim()
  if (normalized in DAY_ALIASES) return DAY_ALIASES[normalized]
  const prefix = Object.keys(DAY_ALIASES).find((key) => key.length >= 3 && normalized.startsWith(key))
  return prefix ? DAY_ALIASES[prefix] : null
}

export function parseClock(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const raw = String(value).trim().toLowerCase()
  const match = raw.match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/) || raw.match(/^(\d{1,2})\s*(am|pm)$/)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = match[2] && /^\d{2}$/.test(match[2]) ? Number(match[2]) : 0
  const meridiem = (match[3] || match[2] || '').toString()
  if (meridiem === 'pm' && hours < 12) hours += 12
  if (meridiem === 'am' && hours === 12) hours = 0
  if (hours > 23 || minutes > 59) return null
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function splitTimeRange(value: unknown): { start?: string; end?: string } {
  if (typeof value !== 'string') return {}
  const parts = value.split(/\s*(?:-|–|—|to|bis)\s*/i).filter(Boolean)
  if (parts.length >= 2) {
    return { start: parseClock(parts[0]) || undefined, end: parseClock(parts[1]) || undefined }
  }
  return { start: parseClock(parts[0]) || undefined }
}

function addMinutesToClock(clock: string, minutes: number): string {
  const [h, m] = clock.split(':').map(Number)
  const total = h * 60 + m + minutes
  const wrapped = ((total % (24 * 60)) + 24 * 60) % (24 * 60)
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`
}

export interface ParsedTimetable {
  lessons: SchoolLesson[]
  warnings: string[]
  yearEnd?: string
}

function extractJson(raw: string): unknown {
  let text = raw.trim()
  text = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const objectStart = text.indexOf('{')
  const arrayStart = text.indexOf('[')
  let start = -1
  if (objectStart === -1 && arrayStart === -1) throw new Error('No JSON found. Paste the full JSON block.')
  if (objectStart === -1) start = arrayStart
  else if (arrayStart === -1) start = objectStart
  else start = Math.min(objectStart, arrayStart)
  const slice = text.slice(start)
  try {
    return JSON.parse(slice)
  } catch {
    // Some models wrap the JSON in prose; try the balanced last bracket.
    const last = Math.max(slice.lastIndexOf('}'), slice.lastIndexOf(']'))
    if (last > 0) {
      try {
        return JSON.parse(slice.slice(0, last + 1))
      } catch {
        // fall through
      }
    }
    throw new Error('That JSON could not be parsed. Make sure you pasted only the JSON block.')
  }
}

export function parseTimetable(raw: string): ParsedTimetable {
  const root = extractJson(raw)
  const warnings: string[] = []
  let rows: unknown[] = []
  let yearEnd: string | undefined

  if (Array.isArray(root)) {
    rows = root
  } else if (root && typeof root === 'object') {
    const record = root as Record<string, unknown>
    const candidate = record.lessons ?? record.timetable ?? record.schedule ?? record.entries
    if (Array.isArray(candidate)) rows = candidate
    if (typeof record.yearEnd === 'string') yearEnd = record.yearEnd
  }

  if (!rows.length) {
    throw new Error('No lessons found. Expected { "lessons": [ … ] } or a plain array.')
  }

  const lessons: SchoolLesson[] = []
  rows.forEach((row, index) => {
    if (!row || typeof row !== 'object') {
      warnings.push(`Lesson ${index + 1} is not an object and was skipped.`)
      return
    }
    const entry = row as Record<string, unknown>
    const subject = String(
      entry.subject ?? entry.name ?? entry.fach ?? entry.course ?? entry.module ?? '',
    ).trim()
    const day = parseDay(entry.day ?? entry.weekday ?? entry.dayOfWeek ?? entry.wochentag)
    const range = splitTimeRange(entry.time ?? entry.times ?? entry.slot ?? entry.period)
    const start =
      parseClock(entry.start ?? entry.from ?? entry.begin ?? entry.startTime) || range.start || null
    let end = parseClock(entry.end ?? entry.to ?? entry.finish ?? entry.endTime) || range.end || null

    if (!subject) {
      warnings.push(`Lesson ${index + 1} has no subject and was skipped.`)
      return
    }
    if (day === null) {
      warnings.push(`Lesson ${index + 1} (${subject}) has no readable weekday.`)
      return
    }
    if (!start) {
      warnings.push(`Lesson ${index + 1} (${subject}) has no readable start time.`)
      return
    }
    if (!end) end = addMinutesToClock(start, 45)

    lessons.push({
      id: `lesson_${index}_${Math.random().toString(36).slice(2, 7)}`,
      subject,
      day,
      start,
      end,
      room: typeof entry.room === 'string' ? entry.room : typeof entry.raum === 'string' ? entry.raum : undefined,
      teacher:
        typeof entry.teacher === 'string'
          ? entry.teacher
          : typeof entry.lehrer === 'string'
            ? entry.lehrer
            : undefined,
    })
  })

  if (!lessons.length) {
    throw new Error('No lessons could be read. Check that subject, day and start time are present.')
  }

  lessons.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start) || a.subject.localeCompare(b.subject))

  const seen = new Set<string>()
  const unique = lessons.filter((lesson) => {
    const key = `${lesson.day}:${lesson.start}:${lesson.subject.toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  return { lessons: unique, warnings, yearEnd }
}

// ---------------------------------------------------------------------------
// Lesson timing
// ---------------------------------------------------------------------------

export interface LessonSlot {
  lesson: SchoolLesson
  start: Date
  end: Date
}

function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7
}

function slotFor(lesson: SchoolLesson, day: Date): LessonSlot {
  const [sh, sm] = lesson.start.split(':').map(Number)
  const [eh, em] = lesson.end.split(':').map(Number)
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), sh || 0, sm || 0, 0, 0)
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), eh || 0, em || 0, 0, 0)
  if (end <= start) end.setTime(start.getTime() + 45 * 60_000)
  return { lesson, start, end }
}

export function lessonsOnDay(lessons: SchoolLesson[], dayIndex: number): SchoolLesson[] {
  return lessons
    .filter((lesson) => lesson.day === dayIndex)
    .sort((a, b) => a.start.localeCompare(b.start))
}

export function currentLesson(lessons: SchoolLesson[], now = new Date()): LessonSlot | null {
  const todays = lessonsOnDay(lessons, weekdayIndex(now))
  for (const lesson of todays) {
    const slot = slotFor(lesson, now)
    if (now >= slot.start && now < slot.end) return slot
  }
  return null
}

export function nextLessonForSubject(
  lessons: SchoolLesson[],
  subject: string,
  from: Date,
  includeCurrent = false,
): LessonSlot | null {
  const matching = lessons.filter((lesson) => subjectsMatch(lesson.subject, subject))
  if (!matching.length) return null
  const today = startOfDay(from)
  for (let offset = 0; offset < 21; offset++) {
    const day = addDays(today, offset)
    const slots = matching
      .filter((lesson) => lesson.day === weekdayIndex(day))
      .map((lesson) => slotFor(lesson, day))
      .sort((a, b) => a.start.getTime() - b.start.getTime())
    for (const slot of slots) {
      if (includeCurrent ? slot.end > from : slot.start > from) return slot
    }
  }
  return null
}

export function nextLesson(lessons: SchoolLesson[], from: Date): LessonSlot | null {
  const today = startOfDay(from)
  for (let offset = 0; offset < 21; offset++) {
    const day = addDays(today, offset)
    const slots = lessons
      .filter((lesson) => lesson.day === weekdayIndex(day))
      .map((lesson) => slotFor(lesson, day))
      .sort((a, b) => a.start.getTime() - b.start.getTime())
    for (const slot of slots) {
      if (slot.end > from) return slot
    }
  }
  return null
}

/**
 * "homework page 44" without a subject: use the lesson happening right now, or
 * the one coming up next, so the user does not have to repeat the subject.
 */
export function inferSubject(
  lessons: SchoolLesson[],
  now = new Date(),
): { subject: string; slot: LessonSlot | null; source: 'current' | 'next' } | null {
  const current = currentLesson(lessons, now)
  if (current) return { subject: current.lesson.subject, slot: current, source: 'current' }
  const upcoming = nextLesson(lessons, now)
  if (upcoming) return { subject: upcoming.lesson.subject, slot: upcoming, source: 'next' }
  return null
}

/** First concrete lesson of a subject on or after a given calendar day. */
export function lessonOnOrAfter(
  lessons: SchoolLesson[],
  subject: string,
  day: Date,
): LessonSlot | null {
  const start = startOfDay(day)
  return nextLessonForSubject(lessons, subject, new Date(start.getTime() - 1), true)
}

export function formatLessonRange(lesson: SchoolLesson): string {
  return `${lesson.start} – ${lesson.end}`
}

// ---------------------------------------------------------------------------
// Materialised calendar events
// ---------------------------------------------------------------------------

/** Weekly lesson events for the current week and the next 25 weeks. */
export function lessonEventInputs(
  lessons: SchoolLesson[],
  calendarId: string,
  from: Date,
): NewEventInput[] {
  const weekStart = startOfWeek(from, { weekStartsOn: 1 })
  return lessons.map((lesson) => {
    const day = addDays(weekStart, lesson.day)
    const [sh, sm] = lesson.start.split(':').map(Number)
    const [eh, em] = lesson.end.split(':').map(Number)
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), sh || 0, sm || 0, 0, 0)
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), eh || 0, em || 0, 0, 0)
    if (end <= start) end.setTime(start.getTime() + 45 * 60_000)
    return {
      title: lesson.subject,
      start,
      end,
      calendarId,
      location: lesson.room,
      notes: lesson.teacher ? `Teacher: ${lesson.teacher}` : undefined,
      recurrence: { freq: 'weekly', interval: 1, count: 26 },
      schoolLessonId: lesson.id,
    }
  })
}

export function schoolYearLabel(lessons: SchoolLesson[]): string {
  const days = new Set(lessons.map((lesson) => lesson.day))
  return `${lessons.length} lessons · ${days.size} days`
}

export function dayLabelFor(lesson: SchoolLesson): string {
  return DAY_LABELS[lesson.day] || 'Monday'
}

export const TIMETABLE_JSON_PROMPT = `You are converting a photo of my school timetable into JSON for the Nocta calendar app.

Return ONLY valid JSON. No markdown, no comments, no explanation.

Schema:
{"lessons":[{"subject":"English","day":"Monday","start":"08:00","end":"08:45","room":"B204","teacher":"Ms. Klein"}]}

Rules:
- One object per lesson cell, including double periods as separate entries.
- day must be the English weekday name: Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday.
- start and end must be 24-hour HH:mm. If the plan only shows period numbers, use the time row at the top of the timetable.
- Keep the subject exactly as written on the plan (German or English is fine).
- room and teacher are optional; omit them if you cannot read them.
- Do not invent lessons that are not visible. Do not include breaks.
- If the timetable uses week A/B alternating weeks, include both and add " (A)" / " (B)" to the subject.`

const SUBJECT_COLORS = [
  '#7cc4ff',
  '#c8f169',
  '#ffb86b',
  '#c6a7ff',
  '#ff8fa3',
  '#6ee7c8',
  '#f5e663',
  '#a3a8ff',
  '#f08fc0',
  '#8fd694',
]

/** Stable colour per subject so the timetable stays recognisable. */
export function subjectColor(subject: string): string {
  const key = subjectKey(subject) || 'subject'
  let hash = 0
  for (let index = 0; index < key.length; index++) {
    hash = (hash * 31 + key.charCodeAt(index)) % 100000
  }
  return SUBJECT_COLORS[hash % SUBJECT_COLORS.length]
}
