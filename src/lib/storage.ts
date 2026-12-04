import { DEFAULT_AI, DEFAULT_SETTINGS, upgradeAISettings } from './config'
import { createInitialData, stripDemoEvents } from './initial'
import { migrateCalendars } from './migrations'
import type { AppData } from '../types'

const STORAGE_KEY = 'nocta.calendar.v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function loadData(): AppData {
  if (typeof localStorage === 'undefined') return createInitialData()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return createInitialData()
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed) || !Array.isArray(parsed.events) || !Array.isArray(parsed.calendars)) {
      return createInitialData()
    }
    const settings = isRecord(parsed.settings) ? parsed.settings : {}
    const ai = isRecord(settings.ai) ? settings.ai : {}
    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      ai: upgradeAISettings({ ...DEFAULT_AI, ...ai }),
    } as AppData['settings']
    const rawSchool = isRecord(parsed.school) ? parsed.school : {}
    const timetable = Array.isArray(rawSchool.timetable) ? (rawSchool.timetable as AppData['school']['timetable']) : []
    return migrateCalendars({
      version: 1,
      calendars: parsed.calendars as AppData['calendars'],
      events: stripDemoEvents(parsed.events as AppData['events']),
      settings: mergedSettings,
      ignored: Array.isArray(parsed.ignored) ? (parsed.ignored as string[]) : [],
      school: {
        timetable,
        yearEnd: typeof rawSchool.yearEnd === 'string' ? rawSchool.yearEnd : undefined,
        importedAt: typeof rawSchool.importedAt === 'string' ? rawSchool.importedAt : undefined,
      },
      view: (parsed.view as AppData['view']) || 'month',
      cursor: typeof parsed.cursor === 'string' ? parsed.cursor : new Date().toISOString(),
    })
  } catch {
    return createInitialData()
  }
}

export function saveData(data: AppData): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Storage can be full or disabled; the app still works in-memory.
  }
}

export function clearSavedData(): void {
  if (typeof localStorage === 'undefined') return
  localStorage.removeItem(STORAGE_KEY)
}
