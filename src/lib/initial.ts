import { DEFAULT_SETTINGS } from './config'
import type { AppData, Calendar } from '../types'

export function uid(prefix = 'evt'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${random}`
}

/**
 * A new account starts with empty calendars and no example events. Demo data is
 * intentionally never seeded into cloud accounts.
 */
export function createInitialData(now = new Date()): AppData {
  const calendars: Calendar[] = [
    { id: 'cal_personal', name: 'Personal', color: '#ecb081', visible: true },
    { id: 'cal_work', name: 'Work', color: '#6ba1e6', visible: true },
    { id: 'cal_focus', name: 'Focus', color: '#a383e2', visible: true },
  ]

  return {
    version: 1,
    calendars,
    events: [],
    settings: DEFAULT_SETTINGS,
    school: { timetable: [] },
    ignored: [],
    view: 'month',
    cursor: now.toISOString(),
  }
}

export function stripDemoEvents<T extends { id: string }>(events: T[]): T[] {
  return events.filter((event) => !event.id.startsWith('seed_'))
}
