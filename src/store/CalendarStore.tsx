import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { addDays, addMinutes, differenceInMinutes, parseISO } from 'date-fns'
import { DEFAULT_SETTINGS, upgradeAISettings } from '../lib/config'
import { createInitialData, stripDemoEvents, uid } from '../lib/initial'
import { lessonEventInputs } from '../lib/school'
import { migrateCalendars } from '../lib/migrations'
import {
  createSharedCalendarApi,
  deleteSharedCalendarApi,
  deleteSharedEvent,
  eventFromSharedRow,
  insertSharedEvent,
  joinSharedCalendarApi,
  leaveSharedCalendarApi,
  logSharedHistory,
  notifySharedChanged,
  updateSharedEvent,
  type SharedCalendarInfo,
  type SharedCalendarRow,
  type SharedEventRow,
} from '../lib/shared'
import { clearSavedData, loadData, saveData } from '../lib/storage'
import type {
  AISettings,
  AppData,
  CalEvent,
  Calendar,
  EditorDraft,
  EditorState,
  EventPatch,
  NewEventInput,
  SchoolData,
  SchoolLesson,
  Settings,
  Toast,
  ToastKind,
  UIData,
  ViewMode,
} from '../types'

interface StoreValue {
  events: CalEvent[]
  calendars: Calendar[]
  settings: Settings
  school: SchoolData
  view: ViewMode
  cursor: Date
  ignored: string[]
  ui: UIData
  toasts: Toast[]
  visibleEvents: CalEvent[]
  readState: () => AppData
  getCalendar: (id: string) => Calendar | undefined
  setView: (view: ViewMode) => void
  setCursor: (date: Date | string) => void
  goToday: () => void
  toggleCalendar: (id: string) => void
  addCalendar: (name: string, color?: string) => Calendar
  updateCalendar: (id: string, patch: Partial<Omit<Calendar, 'id'>>) => void
  deleteCalendar: (id: string) => void
  createEvent: (input: NewEventInput) => CalEvent
  updateEvent: (id: string, patch: EventPatch) => CalEvent | null
  deleteEvent: (id: string) => void
  updateSettings: (patch: Partial<Settings>) => void
  updateAI: (patch: Partial<AISettings>) => void
  openEditor: (event?: CalEvent | null, draft?: EditorDraft) => void
  closeEditor: () => void
  setSettingsOpen: (open: boolean) => void
  setPaletteOpen: (open: boolean) => void
  setAiOpen: (open: boolean) => void
  setAIVoiceHolding: (holding: boolean) => void
  setShortcutsOpen: (open: boolean) => void
  setAIPrompt: (prompt: string | null) => void
  askAI: (prompt: string) => void
  toast: (message: string, kind?: ToastKind) => void
  dismissToast: (id: string) => void
  clearCalendarData: () => void
  importData: (data: Partial<AppData>) => void
  toggleIgnored: (id: string) => void
  updateSchool: (patch: Partial<SchoolData>) => void
  importTimetable: (lessons: SchoolLesson[]) => { created: number }
  completeHomework: (id: string) => boolean
  setEventDone: (id: string, done: boolean) => void
  applyShared: (
    calendars: SharedCalendarRow[],
    events: SharedEventRow[],
    memberships: Array<{ calendar_id: string; user_id: string; role: 'owner' | 'editor' | 'viewer' }>,
    userId: string,
  ) => void
  createSharedCalendar: (name: string) => Promise<SharedCalendarInfo>
  joinSharedCalendar: (code: string) => Promise<SharedCalendarInfo>
  leaveSharedCalendar: (id: string) => Promise<void>
}

const StoreContext = createContext<StoreValue | null>(null)

const emptyUI: UIData = {
  editor: null,
  settingsOpen: false,
  paletteOpen: false,
  aiOpen: false,
  aiVoiceHolding: false,
  shortcutsOpen: false,
  aiPrompt: null,
}

function normalizeEvent(input: NewEventInput, calendars: Calendar[], fallbackCalendarId: string): CalEvent {
  const now = new Date().toISOString()
  const allDay = Boolean(input.allDay)
  let start = input.start instanceof Date ? input.start : new Date(input.start)
  let end = input.end instanceof Date ? input.end : new Date(input.end)
  if (Number.isNaN(start.getTime())) start = new Date()
  if (Number.isNaN(end.getTime())) end = addMinutes(start, allDay ? 24 * 60 : 60)
  if (end <= start) end = addMinutes(start, allDay ? 24 * 60 : 60)
  const calendarId = calendars.some((c) => c.id === input.calendarId)
    ? (input.calendarId as string)
    : fallbackCalendarId
  return {
    id: uid('evt'),
    calendarId,
    title: input.title.trim() || 'Untitled event',
    start: start.toISOString(),
    end: end.toISOString(),
    allDay,
    location: input.location?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    recurrence: input.recurrence,
    reminders: Array.isArray(input.reminders)
      ? Array.from(new Set(input.reminders.map((m) => Math.max(0, Math.round(m))))).sort((a, b) => b - a)
      : undefined,
    homework: input.homework,
    homeworkDue: input.homeworkDue,
    done: input.done,
    schoolLessonId: input.schoolLessonId,
    externalId: input.externalId,
    externalUpdatedAt: input.externalUpdatedAt,
    source: input.source,
    createdAt: now,
    updatedAt: now,
  }
}

function applyPatch(event: CalEvent, patch: EventPatch): CalEvent {
  let start = patch.start ? new Date(patch.start) : parseISO(event.start)
  let end = patch.end ? new Date(patch.end) : parseISO(event.end)
  if (Number.isNaN(start.getTime())) start = parseISO(event.start)
  if (Number.isNaN(end.getTime())) end = parseISO(event.end)
  if (end <= start) end = addMinutes(start, event.allDay ? 24 * 60 : 60)
  return {
    ...event,
    ...patch,
    start: start.toISOString(),
    end: end.toISOString(),
    title: patch.title !== undefined ? patch.title.trim() || 'Untitled event' : event.title,
    updatedAt: new Date().toISOString(),
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(() => loadData())
  const [ui, setUI] = useState<UIData>(emptyUI)
  const [toasts, setToasts] = useState<Toast[]>([])
  const dataRef = useRef(data)
  dataRef.current = data

  useEffect(() => {
    saveData(data)
  }, [data])

  const mutate = useCallback((updater: (prev: AppData) => AppData) => {
    // Keep the ref in sync immediately so chained AI tool calls see each change.
    const next = updater(dataRef.current)
    dataRef.current = next
    setData(next)
  }, [])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const toast = useCallback(
    (message: string, kind: ToastKind = 'success') => {
      const id = uid('toast')
      setToasts((prev) => [...prev.slice(-3), { id, message, kind }])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      }, 4200)
    },
    [],
  )

  const readState = useCallback(() => dataRef.current, [])

  const getCalendar = useCallback(
    (id: string) => dataRef.current.calendars.find((c) => c.id === id),
    [],
  )

  const setView = useCallback((view: ViewMode) => {
    mutate((prev) => ({ ...prev, view }))
  }, [mutate])

  const setCursor = useCallback((date: Date | string) => {
    const next = date instanceof Date ? date : new Date(date)
    if (Number.isNaN(next.getTime())) return
    mutate((prev) => ({ ...prev, cursor: next.toISOString() }))
  }, [mutate])

  const goToday = useCallback(() => {
    mutate((prev) => ({ ...prev, cursor: new Date().toISOString() }))
  }, [mutate])

  const toggleCalendar = useCallback((id: string) => {
    mutate((prev) => ({
      ...prev,
      calendars: prev.calendars.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c)),
    }))
  }, [mutate])

  const addCalendar = useCallback((name: string, color?: string) => {
    const palette = ['#c8f169', '#7cc4ff', '#c6a7ff', '#ffb86b', '#ff8fa3', '#6ee7c8', '#f5e663', '#a3a8ff']
    const current = dataRef.current.calendars
    const calendar: Calendar = {
      id: uid('cal'),
      name: name.trim() || 'New calendar',
      color: color || palette[current.length % palette.length],
      visible: true,
    }
    mutate((prev) => ({ ...prev, calendars: [...prev.calendars, calendar] }))
    return calendar
  }, [mutate])

  const updateCalendar = useCallback((id: string, patch: Partial<Omit<Calendar, 'id'>>) => {
    mutate((prev) => ({
      ...prev,
      calendars: prev.calendars.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }))
  }, [mutate])

  const deleteCalendar = useCallback((id: string) => {
    const existing = dataRef.current.calendars.find((calendar) => calendar.id === id)
    if (existing?.shared) {
      mutate((prev) => ({
        ...prev,
        calendars: prev.calendars.filter((calendar) => calendar.id !== id),
        events: prev.events.filter((event) => event.calendarId !== id),
      }))
      const request = existing.owner
        ? deleteSharedCalendarApi(id)
        : leaveSharedCalendarApi(id)
      void request
        .then(() => notifySharedChanged())
        .catch((error) => toast(error?.message || 'Could not update the shared calendar', 'error'))
      return
    }

    mutate((prev) => {
      if (prev.calendars.length <= 1) return prev
      const remaining = prev.calendars.filter((c) => c.id !== id)
      const fallback = remaining[0].id
      return {
        ...prev,
        calendars: remaining,
        events: prev.events.map((ev) =>
          ev.calendarId === id ? { ...ev, calendarId: fallback, updatedAt: new Date().toISOString() } : ev,
        ),
      }
    })
  }, [mutate])

  const notifyCollision = useCallback((event: CalEvent) => {
    if (event.allDay || event.done) return
    const start = new Date(event.start).getTime()
    const end = new Date(event.end).getTime()
    const clash = dataRef.current.events.find(
      (other) =>
        other.id !== event.id &&
        !other.allDay &&
        !other.done &&
        new Date(other.start).getTime() < end &&
        new Date(other.end).getTime() > start,
    )
    if (clash) toast(`Overlaps with “${clash.title}”`, 'info')
  }, [toast])

  const createEvent = useCallback((input: NewEventInput) => {
    const state = dataRef.current
    const fallback = state.calendars[0]?.id || 'cal_personal'
    const calendar = state.calendars.find((item) => item.id === input.calendarId)
    if (calendar?.shared && calendar.role === 'viewer') {
      throw new Error('This shared calendar is read-only for you.')
    }
    const event = normalizeEvent(input, state.calendars, fallback)

    if (calendar?.shared) {
      const optimistic = { ...event, id: uid('evt'), shared: true }
      mutate((prev) => ({ ...prev, events: [...prev.events, optimistic] }))
      void insertSharedEvent(optimistic)
        .then((row) => {
          const mapped = eventFromSharedRow(row)
          mutate((prev) => ({
            ...prev,
            events: prev.events.map((item) => (item.id === optimistic.id ? mapped : item)),
          }))
          void logSharedHistory(calendar.id, 'created', {
            eventId: mapped.id,
            title: mapped.title,
            after: row,
          }).catch(() => undefined)
          notifyCollision(mapped)
        })
        .catch((error) => {
          mutate((prev) => ({
            ...prev,
            events: prev.events.filter((item) => item.id !== optimistic.id),
          }))
          toast(error?.message || 'Could not save the shared event', 'error')
        })
      return optimistic
    }

    mutate((prev) => ({ ...prev, events: [...prev.events, event] }))
    notifyCollision(event)
    return event
  }, [mutate, notifyCollision, toast])

  const updateEvent = useCallback((id: string, patch: EventPatch) => {
    const existing = dataRef.current.events.find((ev) => ev.id === id)
    if (!existing) return null
    const calendar = dataRef.current.calendars.find((item) => item.id === existing.calendarId)
    if (calendar?.shared && calendar.role === 'viewer') {
      throw new Error('This shared calendar is read-only for you.')
    }
    const next = applyPatch(existing, patch)
    if (patch.done !== undefined && patch.done !== existing.done) {
      next.doneAt = patch.done ? new Date().toISOString() : undefined
    }
    mutate((prev) => ({ ...prev, events: prev.events.map((ev) => (ev.id === id ? next : ev)) }))
    if (existing.shared) {
      void updateSharedEvent(next)
        .then(() =>
          logSharedHistory(next.calendarId, 'updated', {
            eventId: next.id,
            title: next.title,
            before: { title: existing.title, start: existing.start, end: existing.end },
            after: { title: next.title, start: next.start, end: next.end },
          }),
        )
        .catch((error) => toast(error?.message || 'Could not update the shared event', 'error'))
    }
    notifyCollision(next)
    return next
  }, [mutate, notifyCollision, toast])

  const deleteEvent = useCallback((id: string) => {
    const existing = dataRef.current.events.find((ev) => ev.id === id)
    const calendar = existing
      ? dataRef.current.calendars.find((item) => item.id === existing.calendarId)
      : undefined
    if (calendar?.shared && calendar.role === 'viewer') {
      toast('This shared calendar is read-only for you.', 'error')
      return
    }
    mutate((prev) => ({ ...prev, events: prev.events.filter((ev) => ev.id !== id) }))
    if (existing?.shared) {
      void logSharedHistory(existing.calendarId, 'deleted', {
        eventId: existing.id,
        title: existing.title,
        before: {
          title: existing.title,
          start: existing.start,
          end: existing.end,
          notes: existing.notes,
        },
      }).catch(() => undefined)
      void deleteSharedEvent(id).catch((error) =>
        toast(error?.message || 'Could not delete the shared event', 'error'),
      )
    }
  }, [mutate, toast])

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    mutate((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }))
  }, [mutate])

  const updateAI = useCallback((patch: Partial<AISettings>) => {
    mutate((prev) => ({
      ...prev,
      settings: { ...prev.settings, ai: { ...prev.settings.ai, ...patch } },
    }))
  }, [mutate])

  const openEditor = useCallback((event?: CalEvent | null, draft: EditorDraft = {}) => {
    const state = dataRef.current
    const calendarId = event?.calendarId || draft.calendarId || state.calendars[0]?.id || ''
    const editor: EditorState = event
      ? {
          eventId: event.id,
          draft: {
            title: event.title,
            start: event.start,
            end: event.end,
            allDay: event.allDay,
            calendarId: event.calendarId,
            location: event.location,
            notes: event.notes,
            recurrence: event.recurrence,
            reminders: event.reminders,
          },
        }
      : { eventId: null, draft: { calendarId, ...draft } }
    setUI((prev) => ({ ...prev, editor }))
  }, [])

  const closeEditor = useCallback(() => setUI((prev) => ({ ...prev, editor: null })), [])
  const setSettingsOpen = useCallback((open: boolean) => setUI((prev) => ({ ...prev, settingsOpen: open })), [])
  const setPaletteOpen = useCallback((open: boolean) => setUI((prev) => ({ ...prev, paletteOpen: open })), [])
  const setAiOpen = useCallback(
    (open: boolean) =>
      setUI((prev) => ({
        ...prev,
        aiOpen: open,
        aiVoiceHolding: open ? prev.aiVoiceHolding : false,
      })),
    [],
  )
  const setAIVoiceHolding = useCallback(
    (holding: boolean) => setUI((prev) => ({ ...prev, aiVoiceHolding: holding })),
    [],
  )
  const setShortcutsOpen = useCallback((open: boolean) => setUI((prev) => ({ ...prev, shortcutsOpen: open })), [])
  const setAIPrompt = useCallback((prompt: string | null) => setUI((prev) => ({ ...prev, aiPrompt: prompt })), [])
  const askAI = useCallback((prompt: string) => {
    setUI((prev) => ({ ...prev, aiOpen: true, aiPrompt: prompt, paletteOpen: false }))
  }, [])

  const clearCalendarData = useCallback(() => {
    clearSavedData()
    mutate((prev) => {
      const sharedCalendars = prev.calendars.filter((calendar) => calendar.shared)
      const firstPersonal =
        prev.calendars.find((calendar) => !calendar.shared) || {
          id: 'cal_personal',
          name: 'Personal',
          color: '#c8f169',
          visible: true,
        }
      return {
        ...prev,
        events: prev.events.filter((event) => event.shared),
        calendars: [firstPersonal, ...sharedCalendars],
        cursor: new Date().toISOString(),
      }
    })
    toast('Personal events cleared')
  }, [mutate, toast])

  const updateSchool = useCallback((patch: Partial<SchoolData>) => {
    mutate((prev) => ({ ...prev, school: { ...prev.school, ...patch } }))
  }, [mutate])

  /**
   * Replaces the timetable and materialises each lesson as a weekly event in a
   * dedicated Timetable calendar, so the main calendars are not flooded.
   */
  const importTimetable = useCallback((lessons: SchoolLesson[]) => {
    let created = 0
    mutate((prev) => {
      let calendars = prev.calendars
      let timetableCalendar = calendars.find((c) => c.name.trim().toLowerCase() === 'timetable')
      if (!timetableCalendar) {
        timetableCalendar = { id: uid('cal'), name: 'Timetable', color: '#8a93a6', visible: true }
        calendars = [...calendars, timetableCalendar]
      }
      const hasHomework = calendars.some((c) => c.name.trim().toLowerCase() === 'homework')
      if (!hasHomework) {
        calendars = [...calendars, { id: uid('cal'), name: 'Homework', color: '#f5a742', visible: true }]
      }
      const keptEvents = prev.events.filter((ev) => !ev.schoolLessonId)
      const lessonEvents = lessonEventInputs(lessons, timetableCalendar.id, new Date()).map((input) =>
        normalizeEvent(input, calendars, timetableCalendar!.id),
      )
      created = lessonEvents.length
      return {
        ...prev,
        calendars,
        events: [...keptEvents, ...lessonEvents],
        school: { timetable: lessons, importedAt: new Date().toISOString() },
        settings: { ...prev.settings, schoolMode: true },
      }
    })
    return { created }
  }, [mutate])

  const completeHomework = useCallback((id: string) => {
    let completed = false
    mutate((prev) => {
      const target = prev.events.find((ev) => ev.id === id && ev.homework && !ev.homework.done)
      if (!target) return prev
      completed = true
      const doneAt = new Date().toISOString()
      const doneKey = doneAt.slice(0, 10)
      const events = prev.events.map((ev) => {
        if (ev.id === id) {
          return {
            ...ev,
            title: ev.title.startsWith('✓') ? ev.title : `✓ ${ev.title}`,
            notes: `${ev.notes || ''}\nStatus: done ${doneKey}`.trim(),
            homework: { ...ev.homework!, done: true, doneAt },
            done: true,
            doneAt,
            updatedAt: doneAt,
          }
        }
        if (target.homework?.dueEventId && ev.id === target.homework.dueEventId) {
          return {
            ...ev,
            title: ev.title.startsWith('✓') ? ev.title : `✓ ${ev.title}`,
            notes: `${ev.notes || ''}\nDone ${doneKey}`.trim(),
            done: true,
            doneAt,
            updatedAt: doneAt,
          }
        }
        return ev
      })
      return { ...prev, events }
    })
    return completed
  }, [mutate])

  const applyShared = useCallback(
    (
      rows: SharedCalendarRow[],
      sharedEvents: SharedEventRow[],
      memberships: Array<{ calendar_id: string; user_id: string; role: 'owner' | 'editor' | 'viewer' }>,
      userId: string,
    ) => {
      mutate((prev) => {
        const personalCalendars = prev.calendars.filter((calendar) => !calendar.shared)
        const personalEvents = prev.events.filter((event) => !event.shared)
        const visibility = new Map(
          prev.calendars.filter((calendar) => calendar.shared).map((calendar) => [calendar.id, calendar.visible]),
        )
        const sharedCalendars: Calendar[] = rows.map((row) => {
          const membership = memberships.find(
            (item) => item.calendar_id === row.id && item.user_id === userId,
          )
          const role: Calendar['role'] =
            row.owner_id === userId ? 'owner' : membership?.role || 'editor'
          return {
            id: row.id,
            name: row.name,
            color: row.color,
            visible: visibility.get(row.id) ?? true,
            shared: true,
            shareCode: row.share_code,
            owner: row.owner_id === userId,
            role,
          }
        })
        return {
          ...prev,
          calendars: [...personalCalendars, ...sharedCalendars],
          events: [...personalEvents, ...sharedEvents.map(eventFromSharedRow)],
        }
      })
    },
    [mutate],
  )

  const createSharedCalendar = useCallback(async (name: string) => {
    const info = await createSharedCalendarApi(name, '#7cc4ff')
    mutate((prev) => ({
      ...prev,
      calendars: prev.calendars.some((calendar) => calendar.id === info.id)
        ? prev.calendars
        : [
            ...prev.calendars,
            {
              id: info.id,
              name: info.name,
              color: info.color,
              visible: true,
              shared: true,
              shareCode: info.shareCode,
              owner: true,
            },
          ],
    }))
    notifySharedChanged()
    return info
  }, [mutate])

  const joinSharedCalendar = useCallback(async (code: string) => {
    const info = await joinSharedCalendarApi(code)
    mutate((prev) => ({
      ...prev,
      calendars: prev.calendars.some((calendar) => calendar.id === info.id)
        ? prev.calendars
        : [
            ...prev.calendars,
            {
              id: info.id,
              name: info.name,
              color: info.color,
              visible: true,
              shared: true,
              shareCode: info.shareCode,
              owner: info.owner,
            },
          ],
    }))
    notifySharedChanged()
    return info
  }, [mutate])

  const leaveSharedCalendar = useCallback(async (id: string) => {
    await leaveSharedCalendarApi(id)
    mutate((prev) => ({
      ...prev,
      calendars: prev.calendars.filter((calendar) => calendar.id !== id),
      events: prev.events.filter((event) => event.calendarId !== id),
    }))
    notifySharedChanged()
  }, [mutate])

  const setEventDone = useCallback((id: string, done: boolean) => {
    updateEvent(id, { done })
  }, [updateEvent])

  const importData = useCallback((incoming: Partial<AppData>) => {
    mutate((prev) => {
      const sharedCalendars = prev.calendars.filter((calendar) => calendar.shared)
      const sharedEvents = prev.events.filter((event) => event.shared)
      const incomingCalendars =
        Array.isArray(incoming.calendars) && incoming.calendars.length
          ? incoming.calendars.filter((calendar) => !calendar.shared)
          : prev.calendars.filter((calendar) => !calendar.shared)
      const incomingEvents = Array.isArray(incoming.events)
        ? stripDemoEvents(incoming.events).filter((event) => !event.shared)
        : prev.events.filter((event) => !event.shared)
      const calendars = [...incomingCalendars, ...sharedCalendars]
      const events = [...incomingEvents, ...sharedEvents]
      const merged: AppData = {
        ...prev,
        calendars,
        events,
        settings: incoming.settings
          ? {
              ...prev.settings,
              ...incoming.settings,
              ai: upgradeAISettings({ ...prev.settings.ai, ...incoming.settings.ai }),
            }
          : prev.settings,
        school: incoming.school ? { ...prev.school, ...incoming.school } : prev.school,
        ignored: Array.isArray(incoming.ignored) ? incoming.ignored : prev.ignored,
        view: incoming.view || prev.view,
        cursor: incoming.cursor || prev.cursor,
      }
      return migrateCalendars(merged)
    })
  }, [mutate])

  const visibleEvents = useMemo(() => {
    const ignored = new Set(data.ignored || [])
    return data.events.filter(
      (ev) =>
        !ignored.has(ev.id) &&
        data.calendars.find((c) => c.id === ev.calendarId)?.visible !== false,
    )
  }, [data.events, data.calendars, data.ignored])

  const toggleIgnored = useCallback((id: string) => {
    mutate((prev) => {
      const ignored = new Set(prev.ignored || [])
      if (ignored.has(id)) ignored.delete(id)
      else ignored.add(id)
      return { ...prev, ignored: Array.from(ignored) }
    })
  }, [mutate])

  const value: StoreValue = {
    events: data.events,
    calendars: data.calendars,
    settings: data.settings,
    school: data.school,
    view: data.view,
    cursor: new Date(data.cursor),
    ignored: data.ignored || [],
    ui,
    toasts,
    visibleEvents,
    readState,
    getCalendar,
    setView,
    setCursor,
    goToday,
    toggleCalendar,
    addCalendar,
    updateCalendar,
    deleteCalendar,
    createEvent,
    updateEvent,
    deleteEvent,
    updateSettings,
    updateAI,
    openEditor,
    closeEditor,
    setSettingsOpen,
    setPaletteOpen,
    setAiOpen,
    setAIVoiceHolding,
    setShortcutsOpen,
    setAIPrompt,
    askAI,
    toast,
    dismissToast,
    clearCalendarData,
    importData,
    toggleIgnored,
    updateSchool,
    importTimetable,
    completeHomework,
    setEventDone,
    applyShared,
    createSharedCalendar,
    joinSharedCalendar,
    leaveSharedCalendar,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}

export function useSettingsDefaults() {
  return DEFAULT_SETTINGS
}

export function differenceInDaysSafe(start: string, end: string): number {
  return Math.max(1, Math.round(differenceInMinutes(parseISO(end), parseISO(start)) / (24 * 60)))
}

export function addDaysSafe(date: Date, days: number): Date {
  return addDays(date, days)
}
