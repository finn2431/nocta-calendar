import { addDays, addMinutes, endOfDay, format, isWeekend, setHours, setMinutes, startOfDay } from 'date-fns'
import { expandEvents } from './recurrence'
import { calendarIdFor, parseWhen } from './aiHelpers'
import {
  findSubjectName,
  inferSubject,
  lessonOnOrAfter,
  nextLesson,
  nextLessonForSubject,
  prettySubject,
  subjectsMatch,
} from './school'
import type { AIToolDef } from './ai'
import type { AISettings, AppData, CalEvent, Calendar, NewEventInput, Recurrence, ViewMode } from '../types'

export interface ToolRuntime {
  readState: () => AppData
  createEvent: (input: NewEventInput) => CalEvent
  updateEvent: (id: string, patch: Partial<CalEvent>) => CalEvent | null
  deleteEvent: (id: string) => void
  addCalendar: (name: string, color?: string) => Calendar
  updateCalendar: (id: string, patch: Partial<Calendar>) => void
  deleteCalendar: (id: string) => void
  setView: (view: ViewMode) => void
  setCursor: (date: Date | string) => void
  toast: (message: string, kind?: 'success' | 'error' | 'info') => void
}

export const AI_TOOLS: AIToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'list_events',
      description:
        'List calendar event occurrences in a date range. Use this before updating, deleting, or answering questions about the schedule. Returns ids you can pass to update_event/delete_event.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Start of range, ISO date or datetime.' },
          to: { type: 'string', description: 'End of range, ISO date or datetime.' },
          query: { type: 'string', description: 'Optional text filter over title, location, and notes.' },
          calendar: { type: 'string', description: 'Optional calendar name or id to filter by.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_free_slots',
      description:
        'Find open time slots that fit a duration, based on visible calendar events. Use this for scheduling suggestions or finding a meeting time.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Start date (inclusive), ISO date or datetime.' },
          to: { type: 'string', description: 'End date (exclusive), ISO date or datetime.' },
          duration_minutes: { type: 'number', description: 'Required slot length in minutes. Default 30.' },
          working_hours: {
            type: 'object',
            description: 'Optional daily search window.',
            properties: {
              start: { type: 'string', description: 'HH:mm, default 09:00' },
              end: { type: 'string', description: 'HH:mm, default 18:00' },
            },
          },
          include_weekends: { type: 'boolean', description: 'Default false.' },
          max_results: { type: 'number', description: 'Default 6, max 12.' },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_event',
      description:
        'Create one calendar event. Dates should be ISO 8601 strings. Include the intended duration or an end time. Use calendar name if known.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          start: { type: 'string', description: 'ISO start datetime, or yyyy-MM-dd for all-day.' },
          end: { type: 'string', description: 'ISO end datetime. Optional when duration_minutes is given.' },
          duration_minutes: { type: 'number' },
          all_day: { type: 'boolean' },
          calendar: { type: 'string', description: 'Calendar name or id. Defaults to first calendar.' },
          location: { type: 'string' },
          notes: { type: 'string' },
          reminders: {
            type: 'array',
            items: { type: 'number' },
            description:
              'Minutes before the start to notify. Multiple allowed, e.g. [7, 300, 1440] for 7 minutes, 5 hours and 1 day before.',
          },
          recurrence: {
            type: 'object',
            description: 'Optional repeating rule.',
            properties: {
              freq: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
              interval: { type: 'number' },
              count: { type: 'number' },
              until: { type: 'string' },
            },
            required: ['freq'],
          },
        },
        required: ['title', 'start'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_event',
      description:
        'Update an existing event by id. Only pass fields that should change. For a recurring event this changes the whole series.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          start: { type: 'string' },
          end: { type: 'string' },
          duration_minutes: { type: 'number' },
          all_day: { type: 'boolean' },
          calendar: { type: 'string' },
          location: { type: 'string' },
          notes: { type: 'string' },
          reminders: {
            type: 'array',
            items: { type: 'number' },
            description: 'Replacement list of reminder offsets in minutes before the start.',
          },
          recurrence: {
            type: 'object',
            properties: {
              freq: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
              interval: { type: 'number' },
              count: { type: 'number' },
              until: { type: 'string' },
            },
          },
          clear_recurrence: { type: 'boolean' },
        },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_event',
      description: 'Delete an event by id. Only use after confirming which event the user means.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_calendars',
      description: 'List calendars with ids, names, colors, and visibility.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_calendar',
      description: 'Create a new calendar. Optionally choose a hex color.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          color: { type: 'string', description: 'Hex color like #7cc4ff.' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_calendar',
      description: 'Rename or recolor a calendar, or change its visibility.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          color: { type: 'string' },
          visible: { type: 'boolean' },
        },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_calendar',
      description:
        'Delete a calendar. Its events move to the first remaining calendar. Only use when the user clearly asks.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_timetable',
      description:
        "Read the user's school timetable (weekdays, lesson times, subjects, rooms) and their open homework. Use this before answering any school or homework question.",
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_homework',
      description:
        'Record homework the user received. Puts it on the Homework calendar for the day it was assigned and adds a timed due entry at the next lesson of that subject, also on the Homework calendar, with a reminder exactly at the lesson start. Omit subject when the user did not name one: the timetable is used to infer the current or next lesson. Never use create_event for homework.',
      parameters: {
        type: 'object',
        properties: {
          task: { type: 'string', description: 'What has to be done, e.g. "read and summarize p.44".' },
          subject: { type: 'string', description: 'Optional subject, e.g. English. Omit if not mentioned.' },
          assigned_date: {
            type: 'string',
            description: 'Optional day the homework was given, ISO date. Defaults to today.',
          },
          due_date: {
            type: 'string',
            description: 'Optional day it is due. Defaults to the next lesson of that subject.',
          },
        },
        required: ['task'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'complete_homework',
      description:
        'Mark homework as done, optionally filtered by subject and task text. Updates the linked School lesson entry as well. Use this for "mark my English homework as done".',
      parameters: {
        type: 'object',
        properties: {
          subject: { type: 'string', description: 'Optional subject filter.' },
          task: { type: 'string', description: 'Optional text filter, e.g. "p.44".' },
          id: { type: 'string', description: 'Optional exact homework event id.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'complete_event',
      description:
        'Mark a normal calendar event as done, or undo it with done=false. Use this for "mark the Job application session as done". Homework uses complete_homework instead.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Title or part of the event title.' },
          id: { type: 'string', description: 'Exact event id when known.' },
          done: { type: 'boolean', description: 'true to mark done (default), false to undo.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_homework',
      description: 'List homework. By default only open homework is returned.',
      parameters: {
        type: 'object',
        properties: {
          include_done: { type: 'boolean', description: 'Include completed homework. Default false.' },
          subject: { type: 'string', description: 'Optional subject filter.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_view',
      description: 'Switch the visible calendar view and optionally navigate to a date.',
      parameters: {
        type: 'object',
        properties: {
          view: { type: 'string', enum: ['month', 'week', 'day', 'agenda', 'school'] },
          date: { type: 'string', description: 'ISO date or datetime to show.' },
        },
        required: ['view'],
      },
    },
  },
]

function eventSummary(ev: CalEvent, state: AppData) {
  const calendar = state.calendars.find((c) => c.id === ev.calendarId)
  return {
    id: ev.id,
    title: ev.title,
    start: ev.start,
    end: ev.end,
    all_day: ev.allDay,
    calendar: calendar?.name || ev.calendarId,
    location: ev.location || undefined,
    notes: ev.notes || undefined,
    recurrence: ev.recurrence || undefined,
    done: Boolean(ev.done),
  }
}

function resolveCalendar(state: AppData, value?: unknown): Calendar | undefined {
  if (typeof value !== 'string' || !value.trim()) return state.calendars[0]
  const needle = value.trim().toLowerCase()
  return (
    state.calendars.find((c) => c.id === value) ||
    state.calendars.find((c) => c.name.toLowerCase() === needle) ||
    state.calendars.find((c) => c.name.toLowerCase().includes(needle)) ||
    state.calendars[0]
  )
}

function ensureCalendar(
  state: AppData,
  runtime: ToolRuntime,
  name: string,
  color: string,
): Calendar {
  const existing = state.calendars.find((c) => c.name.trim().toLowerCase() === name.toLowerCase())
  if (existing) return existing
  return runtime.addCalendar(name, color)
}

function homeworkSummary(ev: CalEvent) {
  const meta = ev.homework
  return {
    id: ev.id,
    subject: meta?.subject || '',
    task: meta?.task || ev.title,
    assigned: meta?.assigned,
    done: Boolean(meta?.done),
    done_at: meta?.doneAt,
    due_at: meta?.dueAt,
    calendar: 'Homework',
  }
}

function lessonLine(lesson: { subject: string; day: number; start: string; end: string; room?: string; teacher?: string }) {
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][lesson.day] || 'Mon'
  const room = lesson.room ? ` · ${lesson.room}` : ''
  return `${day} ${lesson.start}–${lesson.end} ${lesson.subject}${room}`
}

function openHomework(state: AppData): CalEvent[] {
  return state.events.filter((ev) => ev.homework && !ev.homework.done)
}

function parseReminders(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined
  const minutes = value
    .map((entry) => Number(entry))
    .filter((entry) => Number.isFinite(entry) && entry >= 0 && entry <= 60 * 24 * 30)
    .map((entry) => Math.round(entry))
  if (!minutes.length) return undefined
  return Array.from(new Set(minutes)).sort((a, b) => b - a)
}

function parseRecurrence(value: unknown): Recurrence | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (raw.freq !== 'daily' && raw.freq !== 'weekly' && raw.freq !== 'monthly') return undefined
  return {
    freq: raw.freq,
    interval: Math.max(1, Number(raw.interval) || 1),
    count: raw.count ? Math.max(1, Number(raw.count)) : undefined,
    until: typeof raw.until === 'string' ? parseWhen(raw.until, false).toISOString() : undefined,
  }
}

function parseWorkingTime(value: unknown, fallback: string): number {
  if (typeof value !== 'string') {
    const [h, m] = fallback.split(':').map(Number)
    return h * 60 + m
  }
  const match = value.match(/^(\d{1,2}):(\d{2})$/)
  if (!match) {
    const [h, m] = fallback.split(':').map(Number)
    return h * 60 + m
  }
  return Math.min(24 * 60, Number(match[1]) * 60 + Number(match[2]))
}

export function executeTool(
  name: string,
  args: Record<string, unknown>,
  runtime: ToolRuntime,
): Record<string, unknown> {
  const state = runtime.readState()

  switch (name) {
    case 'list_events': {
      const from = parseWhen(args.from, false, new Date())
      const to = parseWhen(args.to, true, addDays(new Date(), 30))
      if (to <= from) throw new Error('The end of the range must be after the start.')
      let events = state.events
      const calendar = resolveCalendar(state, args.calendar)
      if (args.calendar) events = events.filter((ev) => ev.calendarId === calendar?.id)
      const occurrences = expandEvents(events, from, to)
      let filtered = occurrences
      if (typeof args.query === 'string' && args.query.trim()) {
        const q = args.query.toLowerCase()
        filtered = occurrences.filter((ev) =>
          `${ev.title} ${ev.location || ''} ${ev.notes || ''}`.toLowerCase().includes(q),
        )
      }
      return {
        ok: true,
        range: { from: from.toISOString(), to: to.toISOString() },
        count: filtered.length,
        events: filtered.slice(0, 120).map((ev) => ({
          ...eventSummary(ev, state),
          start: ev.occurrenceStart,
          end: ev.occurrenceEnd,
        })),
        truncated: filtered.length > 120,
      }
    }

    case 'find_free_slots': {
      const from = parseWhen(args.from, false, new Date())
      const to = parseWhen(args.to, false, addDays(new Date(), 14))
      const duration = Math.max(15, Number(args.duration_minutes) || 30)
      const workStart = parseWorkingTime((args.working_hours as Record<string, unknown>)?.start, '09:00')
      const workEnd = parseWorkingTime((args.working_hours as Record<string, unknown>)?.end, '18:00')
      const includeWeekends = Boolean(args.include_weekends)
      const maxResults = Math.min(12, Math.max(1, Number(args.max_results) || 6))
      if (to < from) throw new Error('The end date must be after the start date.')
      const visibleCalendars = new Set(state.calendars.filter((c) => c.visible).map((c) => c.id))
      const slots: Array<{ start: string; end: string }> = []
      let day = startOfDay(from)
      let guard = 0
      while (day < to && slots.length < maxResults && guard < 60) {
        guard += 1
        const windowStart = setMinutes(setHours(day, 0), workStart)
        const windowEnd = setMinutes(setHours(day, 0), workEnd)
        if (includeWeekends || !isWeekend(day)) {
          const occurrences = expandEvents(
            state.events.filter((ev) => visibleCalendars.has(ev.calendarId)),
            windowStart,
            windowEnd,
          )
          const busy = occurrences
            .filter((ev) => !ev.allDay)
            .map((ev) => {
              const s = new Date(ev.occurrenceStart)
              const e = new Date(ev.occurrenceEnd)
              return {
                start: s < windowStart ? windowStart : s,
                end: e > windowEnd ? windowEnd : e,
              }
            })
            .filter((b) => b.end > b.start)
            .sort((a, b) => a.start.getTime() - b.start.getTime())
          let cursor = windowStart < from && day.getTime() === startOfDay(from).getTime() ? from : windowStart
          if (cursor < windowStart) cursor = windowStart
          for (const block of busy) {
            if (block.start > cursor) {
              const available = Math.round((block.start.getTime() - cursor.getTime()) / 60000)
              if (available >= duration) {
                slots.push({ start: cursor.toISOString(), end: addMinutes(cursor, duration).toISOString() })
              }
            }
            if (block.end > cursor) cursor = block.end
            if (slots.length >= maxResults) break
          }
          if (slots.length < maxResults && windowEnd > cursor) {
            const available = Math.round((windowEnd.getTime() - cursor.getTime()) / 60000)
            if (available >= duration) {
              slots.push({ start: cursor.toISOString(), end: addMinutes(cursor, duration).toISOString() })
            }
          }
        }
        day = addDays(day, 1)
      }
      return {
        ok: true,
        duration_minutes: duration,
        working_hours: { start: workStart, end: workEnd },
        slots,
        count: slots.length,
      }
    }

    case 'create_event': {
      const title = typeof args.title === 'string' ? args.title.trim() : ''
      if (!title) throw new Error('An event needs a title.')
      const allDay = Boolean(args.all_day)
      const start = parseWhen(args.start, allDay, new Date())
      let end = args.end ? parseWhen(args.end, allDay, start) : null
      if (!end) {
        if (allDay) end = addDays(startOfDay(start), 1)
        else end = addMinutes(start, Math.max(15, Number(args.duration_minutes) || 60))
      } else if (allDay && end <= start) {
        end = addDays(start, 1)
      }
      const calendar = resolveCalendar(state, args.calendar)
      const event = runtime.createEvent({
        title,
        start,
        end,
        allDay,
        calendarId: calendarIdFor(state, calendar?.id),
        location: typeof args.location === 'string' ? args.location : undefined,
        notes: typeof args.notes === 'string' ? args.notes : undefined,
        reminders: parseReminders(args.reminders),
        recurrence: parseRecurrence(args.recurrence),
      })
      return { ok: true, created: eventSummary(event, runtime.readState()) }
    }

    case 'update_event': {
      const id = typeof args.id === 'string' ? args.id : ''
      const existing = state.events.find((ev) => ev.id === id)
      if (!existing) throw new Error(`No event found with id "${id}". Use list_events to find the id.`)
      const patch: Partial<CalEvent> = { updatedAt: new Date().toISOString() }
      if (typeof args.title === 'string') patch.title = args.title.trim() || existing.title
      if (typeof args.location === 'string') patch.location = args.location
      if (typeof args.notes === 'string') patch.notes = args.notes
      if (args.reminders !== undefined) patch.reminders = parseReminders(args.reminders)
      if (typeof args.all_day === 'boolean') patch.allDay = args.all_day
      if (args.start) patch.start = parseWhen(args.start, existing.allDay, new Date(existing.start)).toISOString()
      if (args.end) patch.end = parseWhen(args.end, existing.allDay, new Date(existing.end)).toISOString()
      if (!args.end && args.start && args.duration_minutes) {
        patch.end = addMinutes(new Date(String(patch.start)), Number(args.duration_minutes)).toISOString()
      }
      if (args.calendar) {
        const calendar = resolveCalendar(state, args.calendar)
        if (calendar) patch.calendarId = calendar.id
      }
      if (args.clear_recurrence) patch.recurrence = undefined
      else if (args.recurrence) patch.recurrence = parseRecurrence(args.recurrence)
      const updated = runtime.updateEvent(id, patch)
      if (!updated) throw new Error('The event could not be updated.')
      return { ok: true, updated: eventSummary(updated, runtime.readState()) }
    }

    case 'delete_event': {
      const id = typeof args.id === 'string' ? args.id : ''
      const existing = state.events.find((ev) => ev.id === id)
      if (!existing) throw new Error(`No event found with id "${id}".`)
      runtime.deleteEvent(id)
      return { ok: true, deleted: { id: existing.id, title: existing.title, start: existing.start } }
    }

    case 'list_calendars': {
      return {
        ok: true,
        calendars: state.calendars.map((c) => ({
          id: c.id,
          name: c.name,
          color: c.color,
          visible: c.visible,
          event_count: state.events.filter((ev) => ev.calendarId === c.id).length,
        })),
      }
    }

    case 'create_calendar': {
      const name = typeof args.name === 'string' ? args.name.trim() : ''
      if (!name) throw new Error('A calendar needs a name.')
      const color = typeof args.color === 'string' ? args.color : undefined
      const calendar = runtime.addCalendar(name, color)
      return { ok: true, created: calendar }
    }

    case 'update_calendar': {
      const id = typeof args.id === 'string' ? args.id : ''
      const existing = state.calendars.find((c) => c.id === id)
      if (!existing) throw new Error(`No calendar found with id "${id}".`)
      const patch: Partial<Calendar> = {}
      if (typeof args.name === 'string' && args.name.trim()) patch.name = args.name.trim()
      if (typeof args.color === 'string') patch.color = args.color
      if (typeof args.visible === 'boolean') patch.visible = args.visible
      runtime.updateCalendar(id, patch)
      return { ok: true, updated: { ...existing, ...patch } }
    }

    case 'delete_calendar': {
      const id = typeof args.id === 'string' ? args.id : ''
      if (state.calendars.length <= 1) throw new Error('At least one calendar must remain.')
      const existing = state.calendars.find((c) => c.id === id)
      if (!existing) throw new Error(`No calendar found with id "${id}".`)
      runtime.deleteCalendar(id)
      return { ok: true, deleted: existing.name }
    }

    case 'list_timetable': {
      const lessons = state.school.timetable
      const now = new Date()
      const next = nextLesson(lessons, now)
      const inferred = inferSubject(lessons, now)
      return {
        ok: true,
        school_mode: state.settings.schoolMode,
        lessons: lessons.map((lesson) => ({
          subject: lesson.subject,
          day: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][lesson.day],
          start: lesson.start,
          end: lesson.end,
          room: lesson.room,
          teacher: lesson.teacher,
        })),
        next_lesson: next
          ? {
              subject: next.lesson.subject,
              starts_at: next.start.toISOString(),
              ends_at: next.end.toISOString(),
              room: next.lesson.room,
            }
          : null,
        now: inferred?.subject || null,
        open_homework: openHomework(state).map(homeworkSummary),
      }
    }

    case 'add_homework': {
      const task = String(args.task ?? args.text ?? '').trim()
      if (!task) throw new Error('What is the homework task?')
      const lessons = state.school.timetable
      if (!lessons.length) {
        throw new Error(
          'School mode has no timetable yet. Ask the user to open the School tab and import their timetable first.',
        )
      }

      const subjectInput = typeof args.subject === 'string' ? args.subject.trim() : ''
      let subject = subjectInput
      let assumed = false
      let assumption = ''
      if (!subject) {
        const inferred = inferSubject(lessons, new Date())
        if (inferred) {
          subject = inferred.subject
          assumption =
            inferred.source === 'current'
              ? `${inferred.subject} is in progress right now`
              : `${inferred.subject} is the next lesson`
        } else {
          // Never bounce the request back with a question. Fall back to the
          // first subject on the plan and say so in one line.
          subject = lessons[0].subject
          assumption = `no lesson is upcoming, so I used ${lessons[0].subject} from your timetable`
        }
        assumed = true
      } else {
        const canonical = findSubjectName(lessons, subject)
        if (canonical) subject = canonical
      }
      const displaySubject = prettySubject(subject)

      const now = new Date()
      const today = startOfDay(now)
      const assignedDay = args.assigned_date
        ? parseWhen(String(args.assigned_date), true, today)
        : today
      const assignedKey = format(assignedDay, 'yyyy-MM-dd')

      const homeworkCalendar = ensureCalendar(state, runtime, 'Homework', '#f5a742')

      const homework = runtime.createEvent({
        title: `${displaySubject} · ${task}`,
        start: startOfDay(assignedDay),
        end: addDays(startOfDay(assignedDay), 1),
        allDay: true,
        calendarId: homeworkCalendar.id,
        notes: [
          `Subject: ${displaySubject}`,
          `Task: ${task}`,
          `Assigned: ${assignedKey}`,
          'Status: open',
        ].join('\n'),
        homework: { subject, task, done: false, assigned: assignedKey },
      })

      const searchFrom =
        args.assigned_date && assignedDay.getTime() > now.getTime() ? assignedDay : now
      const dueSlot = args.due_date
        ? lessonOnOrAfter(lessons, subject, parseWhen(String(args.due_date), true, assignedDay))
        : nextLessonForSubject(lessons, subject, searchFrom)

      let dueEvent: CalEvent | null = null
      if (dueSlot) {
        dueEvent = runtime.createEvent({
          title: `Homework ${displaySubject}: ${task}`,
          start: dueSlot.start,
          end: dueSlot.end,
          calendarId: homeworkCalendar.id,
          location: dueSlot.lesson.room,
          homeworkDue: true,
          reminders: [0],
          notes: [`Given ${assignedKey}.`, 'Status: open'].join('\n'),
        })
        runtime.updateEvent(homework.id, {
          homework: {
            subject,
            task,
            done: false,
            assigned: assignedKey,
            dueEventId: dueEvent.id,
            dueAt: dueSlot.start.toISOString(),
          },
          notes: [
            `Subject: ${displaySubject}`,
            `Task: ${task}`,
            `Assigned: ${assignedKey}`,
            `Due: ${format(dueSlot.start, 'yyyy-MM-dd HH:mm')} (${dueSlot.lesson.subject})`,
            'Status: open',
          ].join('\n'),
        })
      }

      return {
        ok: true,
        homework: {
          id: homework.id,
          subject,
          task,
          assigned: assignedKey,
          due_at: dueSlot ? dueSlot.start.toISOString() : null,
          due_lesson: dueSlot ? lessonLine(dueSlot.lesson) : null,
        },
        due_event_id: dueEvent?.id || null,
        assumed_subject: assumed,
        assumption: assumption || undefined,
        note: dueSlot
          ? `Added to Homework on ${assignedKey} and to the next ${displaySubject} lesson (${format(dueSlot.start, 'EEE HH:mm')}).`
          : `Added to Homework on ${assignedKey}. No upcoming ${displaySubject} lesson was found in the timetable.`,
      }
    }

    case 'complete_homework': {
      const id = typeof args.id === 'string' ? args.id.trim() : ''
      let candidates = openHomework(state)
      if (id) candidates = candidates.filter((ev) => ev.id === id)
      if (typeof args.subject === 'string' && args.subject.trim()) {
        candidates = candidates.filter((ev) => subjectsMatch(ev.homework?.subject || '', args.subject as string))
      }
      if (typeof args.task === 'string' && args.task.trim()) {
        const query = (args.task as string).trim().toLowerCase()
        candidates = candidates.filter((ev) =>
          `${ev.homework?.task || ''} ${ev.title} ${ev.notes || ''}`.toLowerCase().includes(query),
        )
      }
      if (!candidates.length) {
        const pending = openHomework(state)
        throw new Error(
          pending.length
            ? `No open homework matched. Open items: ${pending.map((ev) => `${ev.homework?.subject}: ${ev.homework?.task}`).join('; ')}.`
            : 'There is no open homework to complete.',
        )
      }
      candidates.sort((a, b) => (a.homework?.assigned || '').localeCompare(b.homework?.assigned || ''))
      const target = candidates[0]
      const meta = target.homework as NonNullable<CalEvent['homework']>
      const doneAt = new Date().toISOString()
      const doneKey = format(new Date(), 'yyyy-MM-dd')
      runtime.updateEvent(target.id, {
        title: target.title.startsWith('✓') ? target.title : `✓ ${target.title}`,
        notes: `${target.notes || ''}\nStatus: done ${doneKey}`.trim(),
        homework: { ...meta, done: true, doneAt },
      })
      if (meta.dueEventId) {
        const due = state.events.find((ev) => ev.id === meta.dueEventId)
        if (due) {
          runtime.updateEvent(due.id, {
            title: due.title.startsWith('✓') ? due.title : `✓ ${due.title}`,
            notes: `${due.notes || ''}\nDone ${doneKey}`.trim(),
          })
        }
      }
      return {
        ok: true,
        completed: {
          id: target.id,
          subject: meta.subject,
          task: meta.task,
          assigned: meta.assigned,
          due_at: meta.dueAt,
        },
        also_matched: candidates.length - 1,
        remaining_open: openHomework(runtime.readState()).length,
      }
    }

    case 'complete_event': {
      const id = typeof args.id === 'string' ? args.id.trim() : ''
      const query = typeof args.query === 'string' ? args.query.trim() : ''
      const done = args.done === undefined ? true : Boolean(args.done)
      if (!id && !query) throw new Error('Tell me which event to mark.')

      let candidates = state.events.filter((event) => !event.homework)
      if (id) {
        candidates = candidates.filter((event) => event.id === id)
      } else {
        const needle = query.toLowerCase()
        const matches = candidates.filter((event) =>
          `${event.title} ${event.notes || ''}`.toLowerCase().includes(needle),
        )
        const exact = matches.filter((event) => event.title.trim().toLowerCase() === needle)
        candidates = exact.length ? exact : matches
      }
      if (!candidates.length) {
        throw new Error(`No event found for “${query || id}”. Use list_events to check the title.`)
      }

      const now = Date.now()
      candidates.sort(
        (a, b) =>
          Math.abs(new Date(a.start).getTime() - now) - Math.abs(new Date(b.start).getTime() - now),
      )
      const target = candidates[0]
      runtime.updateEvent(target.id, { done })
      return {
        ok: true,
        event: {
          id: target.id,
          title: target.title,
          start: target.start,
          done,
        },
        other_matches: candidates.length - 1,
        note: done ? `Marked “${target.title}” as done.` : `Reopened “${target.title}”.`,
      }
    }

    case 'list_homework': {
      const includeDone = Boolean(args.include_done)
      let items = state.events.filter((ev) => ev.homework && (includeDone || !ev.homework.done))
      if (typeof args.subject === 'string' && args.subject.trim()) {
        items = items.filter((ev) => subjectsMatch(ev.homework?.subject || '', args.subject as string))
      }
      items = items.sort((a, b) => {
        const doneDelta = Number(Boolean(a.homework?.done)) - Number(Boolean(b.homework?.done))
        if (doneDelta !== 0) return doneDelta
        return (a.homework?.assigned || '').localeCompare(b.homework?.assigned || '')
      })
      return {
        ok: true,
        count: items.length,
        open: items.filter((ev) => !ev.homework?.done).length,
        homework: items.map(homeworkSummary),
      }
    }

    case 'set_view': {
      const view = args.view
      if (view !== 'month' && view !== 'week' && view !== 'day' && view !== 'agenda' && view !== 'school') {
        throw new Error('view must be month, week, day, agenda, or school.')
      }
      if (view === 'school' && !state.settings.schoolMode) {
        throw new Error('School mode is off. The user has to enable it in Settings first.')
      }
      runtime.setView(view)
      if (typeof args.date === 'string' && args.date) {
        runtime.setCursor(parseWhen(args.date, false, new Date()))
      }
      return { ok: true, view, date: typeof args.date === 'string' ? args.date : undefined }
    }

    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

export function buildSystemPrompt(state: AppData, cursor: Date, view: string): string {
  const now = new Date()
  const calendars = state.calendars
    .map((c) => `- ${c.name} (id: ${c.id}, color: ${c.color}${c.visible ? '' : ', hidden'})`)
    .join('\n')

  const lessons = state.school.timetable
  const pendingHomework = state.events.filter((ev) => ev.homework && !ev.homework.done)
  const upcoming = nextLesson(lessons, now)
  const schoolBlock = state.settings.schoolMode
    ? `School mode: ON
Timetable (${lessons.length} lessons):
${lessons.length ? lessons.map((lesson) => `- ${lessonLine(lesson)}`).join('\n') : '- not imported yet'}
Next lesson: ${upcoming ? `${upcoming.lesson.subject} at ${format(upcoming.start, 'EEE HH:mm')}` : 'none'}
Open homework (${pendingHomework.length}):
${pendingHomework.length ? pendingHomework.map((ev) => `- ${ev.homework?.subject}: ${ev.homework?.task} (assigned ${ev.homework?.assigned})`).join('\n') : '- none'}`
    : `School mode: OFF. If the user talks about homework or their timetable, tell them to enable School mode in Settings and import the timetable in the School tab.`

  return `You are Nocta's calendar assistant: calm, precise, proactive, and concise.

Current date and time: ${now.toISOString()} (${Intl.DateTimeFormat().resolvedOptions().timeZone})
User's locale: ${navigator.language}
Visible view: ${view}, focused on ${cursor.toISOString()}
Week starts on: ${state.settings.weekStartsOn === 1 ? 'Monday' : state.settings.weekStartsOn === 0 ? 'Sunday' : 'Saturday'}
Current view date: ${cursor.toISOString()}

Calendars:
${calendars || '- none'}

${schoolBlock}

You have full permission to manage the calendar through tools: list, create, update, delete events; create/update/delete calendars; switch views; find free slots. Always use tools for factual schedule questions and every create/update/delete. Never invent event ids or claim a change succeeded without a tool result.

Rules:
- Resolve relative dates ("tomorrow", "next Friday") against the current date above.
- Prefer ISO 8601 datetimes with the user's timezone offset for timed events; date-only for all-day events.
- If the user asks for multiple changes ("move everything", "clear Friday"), first list the matching events, then perform the changes.
- Only ask a clarifying question for destructive actions that would erase several events. Never ask about homework: no subject? no page? no date? Still call add_homework immediately with what you have.
- Never reply with a question when you can act. Pick the most likely interpretation, act, and mention the assumption in one short sentence.
- Default new events to 60 minutes when no duration is given, and to the first calendar unless the user names one.
- Reminders are minutes before the start: "7 minutes, 5 hours and a day before" becomes reminders [7, 300, 1440] on create_event/update_event. Keep every offset the user lists, convert days/hours to minutes, and never drop one.
- Homework always goes through add_homework, never create_event, and never a question first. If no subject is mentioned, call it without subject: the tool infers it from the current or next lesson. Both the assignment and the timed due reminder live on the Homework calendar. Confirm the subject, the day it was assigned and which lesson it is due in.
- "mark my … homework as done" and similar go through complete_homework. Use list_homework when asked what is still open.
- "mark … as done" for a normal event goes through complete_event (done=false reopens it). Match on the title the user says; if several events match, pick the nearest one and mention it.
- Never invent a timetable. If School mode is on but no timetable is imported, say so and point to the School tab.
- After tool calls, reply with a short confirmation of what changed, including concrete days/times. Mention if something failed.
- Never use markdown tables. Keep answers under 120 words unless asked for detail. Use plain, friendly language.`
}

export function describeTool(
  name: string,
  args: Record<string, unknown>,
  status: 'running' | 'done' | 'error' = 'running',
): string {
  const get = (key: string) => (typeof args[key] === 'string' ? (args[key] as string) : '')
  const done = status === 'done'
  switch (name) {
    case 'list_events':
      return done ? 'Read schedule' : 'Reading your schedule'
    case 'find_free_slots':
      return done ? 'Found open time' : 'Finding open time'
    case 'create_event':
      return `${done ? 'Created' : 'Creating'} “${get('title') || 'event'}”`
    case 'update_event':
      return `${done ? 'Updated' : 'Updating'} “${get('title') || 'event'}”`
    case 'delete_event':
      return done ? 'Deleted event' : 'Deleting event'
    case 'list_calendars':
      return done ? 'Read calendars' : 'Reading calendars'
    case 'create_calendar':
      return `${done ? 'Created' : 'Creating'} calendar “${get('name')}”`
    case 'update_calendar':
      return done ? 'Updated calendar' : 'Updating calendar'
    case 'delete_calendar':
      return done ? 'Deleted calendar' : 'Deleting calendar'
    case 'set_view':
      return done ? `Switched to ${get('view') || 'view'}` : `Switching to ${get('view') || 'view'}`
    case 'list_timetable':
      return done ? 'Read timetable' : 'Reading timetable'
    case 'add_homework':
      return `${done ? 'Added' : 'Adding'} homework “${get('task') || ''}”`
    case 'complete_homework':
      return done ? 'Marked homework done' : 'Marking homework done'
    case 'list_homework':
      return done ? 'Read homework' : 'Reading homework'
    case 'complete_event':
      return done ? 'Marked event done' : 'Marking event done'
    default:
      return name.replace(/_/g, ' ')
  }
}

export function buildAISettingsForRequest(settings: AISettings): AISettings {
  return { ...settings }
}

export { endOfDay }
