import { uid } from './initial'
import type { AppData, Calendar } from '../types'

/**
 * Keeps older snapshots in shape after the calendar split:
 * - timetable lessons move out of School/Personal into their own "Timetable"
 * - homework due entries move into "Homework" and get an exact reminder
 */
export function migrateCalendars(data: AppData): AppData {
  let calendars = data.calendars
  let events = data.events
  let changed = false
  const stamp = () => new Date().toISOString()

  const findByName = (name: string) =>
    calendars.find((calendar) => calendar.name.trim().toLowerCase() === name)

  if (events.some((event) => event.schoolLessonId)) {
    let timetable = findByName('timetable')
    if (!timetable) {
      timetable = { id: uid('cal'), name: 'Timetable', color: '#8a93a6', visible: true }
      calendars = [...calendars, timetable]
      changed = true
    }
    const timetableId = timetable.id
    events = events.map((event) =>
      event.schoolLessonId && event.calendarId !== timetableId
        ? { ...event, calendarId: timetableId, updatedAt: stamp() }
        : event,
    )
  }

  const legacyDue = events.filter(
    (event) =>
      !event.homework &&
      !event.schoolLessonId &&
      /^homework\s/i.test(event.title.trim()),
  )

  if (legacyDue.length) {
    let homework: Calendar | undefined = findByName('homework')
    if (!homework) {
      homework = { id: uid('cal'), name: 'Homework', color: '#f5a742', visible: true }
      calendars = [...calendars, homework]
      changed = true
    }
    const homeworkId = homework.id
    const ids = new Set(legacyDue.map((event) => event.id))
    events = events.map((event) =>
      ids.has(event.id)
        ? {
            ...event,
            calendarId: homeworkId,
            homeworkDue: true,
            reminders: event.reminders?.length ? event.reminders : [0],
            updatedAt: stamp(),
          }
        : event,
    )
  }

  if (!changed && events === data.events && calendars === data.calendars) return data
  return { ...data, calendars, events }
}
