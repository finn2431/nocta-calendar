import { useEffect } from 'react'
import { addDays, addMinutes, format, parseISO } from 'date-fns'
import { expandEvents } from './recurrence'
import type { CalEvent, Settings } from '../types'

const STORAGE_KEY = 'nocta.reminders.fired'

export function reminderOffsets(event: CalEvent, fallbackMinutes: number): number[] {
  const list = Array.isArray(event.reminders) ? event.reminders : [Math.max(1, fallbackMinutes)]
  return Array.from(new Set(list.filter((m) => Number.isFinite(m) && m >= 0))).sort((a, b) => b - a)
}

export function reminderLabel(minutes: number): string {
  if (minutes <= 0) return 'at start'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 1440) {
    const hours = minutes / 60
    return Number.isInteger(hours) ? `${hours} h` : `${Math.floor(hours)} h ${minutes % 60} min`
  }
  const days = minutes / 1440
  return Number.isInteger(days) ? (days === 1 ? '1 day' : `${days} days`) : `${Math.round(days * 10) / 10} days`
}

function loadFired(): Set<string> {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return new Set()
    return new Set(JSON.parse(raw) as string[])
  } catch {
    return new Set()
  }
}

function saveFired(fired: Set<string>): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(fired).slice(-400)))
  } catch {
    // ignore quota/session errors
  }
}

interface NativeReminder {
  id: string
  title: string
  body: string
  start: string
  reminders: number[]
}

function buildSchedule(events: CalEvent[], settings: Settings, timeFormat: Settings['timeFormat']): NativeReminder[] {
  const now = new Date()
  const horizon = addDays(now, 31)
  const occurrences = expandEvents(events, now, horizon)
  const out: NativeReminder[] = []
  for (const event of occurrences) {
    if (event.allDay || event.done) continue
    const start = parseISO(event.occurrenceStart)
    const offsets = reminderOffsets(event, settings.reminderMinutes).filter(
      (minutes) => start.getTime() - minutes * 60_000 > now.getTime(),
    )
    if (!offsets.length) continue
    out.push({
      id: `${event.id}:${event.occurrenceStart}`,
      title: event.title,
      body: `${format(start, timeFormat === '24h' ? 'HH:mm' : 'h:mm a')}${
        event.location ? ` · ${event.location}` : ''
      }`,
      start: event.occurrenceStart,
      reminders: offsets,
    })
  }
  return out.slice(0, 400)
}

/**
 * Reminders with multiple offsets per event.
 *
 * In the iPad/macOS app the schedule is handed to the OS, so notifications
 * arrive while the app is closed. In a browser the tab has to stay open and we
 * poll every 30 seconds.
 */
export function useEventReminders(events: CalEvent[], settings: Settings): void {
  useEffect(() => {
    const native = typeof window !== 'undefined' ? window.noctaNative : undefined
    const scheduleNative = native?.scheduleNotifications

    if (scheduleNative) {
      const apply = () => {
        const schedule = buildSchedule(events, settings, settings.timeFormat)
        scheduleNative(JSON.stringify(settings.notifications ? schedule : []))
      }
      apply()
      // The native bridge is injected after the page starts on Android.
      window.addEventListener('nocta:bridge-ready', apply)
      return () => window.removeEventListener('nocta:bridge-ready', apply)
    }

    if (!settings.notifications) return
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return

    const fired = loadFired()

    const check = () => {
      const now = new Date()
      const windowStart = addMinutes(now, -1)
      const horizon = addDays(now, 31)
      const occurrences = expandEvents(events, windowStart, horizon)
      let changed = false
      for (const event of occurrences) {
        if (event.allDay || event.done) continue
        const start = parseISO(event.occurrenceStart)
        for (const minutes of reminderOffsets(event, settings.reminderMinutes)) {
          const triggerAt = start.getTime() - minutes * 60_000
          const diff = now.getTime() - triggerAt
          if (diff < 0 || diff > 60_000) continue
          const key = `${event.id}:${event.occurrenceStart}:${minutes}`
          if (fired.has(key)) continue
          fired.add(key)
          changed = true
          try {
            const notification = new Notification(
              minutes === 0 ? `Starting now · ${event.title}` : `In ${reminderLabel(minutes)} · ${event.title}`,
              {
                body: `${format(start, settings.timeFormat === '24h' ? 'HH:mm' : 'h:mm a')}${
                  event.location ? ` · ${event.location}` : ''
                }`,
                tag: key,
                silent: false,
              },
            )
            notification.onclick = () => {
              window.focus()
              notification.close()
            }
          } catch {
            // Some browsers disallow direct Notification construction; fail quietly.
          }
        }
      }
      if (changed) saveFired(fired)
    }

    check()
    const timer = window.setInterval(check, 30_000)
    return () => window.clearInterval(timer)
  }, [events, settings.notifications, settings.reminderMinutes, settings.timeFormat])
}
