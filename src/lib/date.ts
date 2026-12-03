import {
  addDays,
  addMinutes,
  addMonths,
  addYears,
  differenceInCalendarDays,
  differenceInMinutes,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import type { CalEvent, DisplayEvent, Settings, ViewMode } from '../types'

export const HOUR_HEIGHT = 56
export const DAY_MINUTES = 24 * 60

export type WeekStart = 0 | 1 | 2 | 3 | 4 | 5 | 6

export function weekOptions(weekStartsOn: WeekStart) {
  return { weekStartsOn }
}

export function startOfWeekLocal(date: Date, weekStartsOn: WeekStart) {
  return startOfWeek(date, weekOptions(weekStartsOn))
}

export function endOfWeekLocal(date: Date, weekStartsOn: WeekStart) {
  return endOfWeek(date, weekOptions(weekStartsOn))
}

export function getMonthGrid(cursor: Date, weekStartsOn: WeekStart): Date[] {
  const start = startOfWeekLocal(startOfMonth(cursor), weekStartsOn)
  const end = endOfWeekLocal(endOfMonth(cursor), weekStartsOn)
  const days: Date[] = []
  let day = start
  while (day <= end) {
    days.push(day)
    day = addDays(day, 1)
  }
  return days
}

export function getWeekDays(cursor: Date, weekStartsOn: WeekStart): Date[] {
  const start = startOfWeekLocal(cursor, weekStartsOn)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function getAgendaRange(cursor: Date, days = 45): { start: Date; end: Date; days: Date[] } {
  const start = startOfDay(cursor)
  return {
    start,
    end: addDays(start, days),
    days: Array.from({ length: days }, (_, i) => addDays(start, i)),
  }
}

export function toDateInput(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}

export function toTimeInput(date: Date): string {
  return format(date, 'HH:mm')
}

export function fromDateTimeInput(dateStr: string, timeStr = '09:00'): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = timeStr.split(':').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0)
}

export function formatTime(date: Date, timeFormat: Settings['timeFormat']): string {
  return format(date, timeFormat === '24h' ? 'HH:mm' : 'h:mm a').replace(/^0(\d:)/, '$1')
}

export function formatTimeRange(start: Date, end: Date, timeFormat: Settings['timeFormat']): string {
  const sameMeridiem =
    timeFormat === '12h' && format(start, 'a') === format(end, 'a') && start.getMinutes() === end.getMinutes()
  if (sameMeridiem) {
    return `${formatTime(start, timeFormat)}–${format(end, 'h:mm a')}`
  }
  return `${formatTime(start, timeFormat)} – ${formatTime(end, timeFormat)}`
}

export function formatEventTime(ev: DisplayEvent, timeFormat: Settings['timeFormat']): string {
  const start = parseISO(ev.occurrenceStart)
  const end = parseISO(ev.occurrenceEnd)
  if (ev.allDay) {
    const days = Math.max(1, Math.round(differenceInMinutes(end, start) / DAY_MINUTES))
    return days > 1 ? `All day · ${days} days` : 'All day'
  }
  return formatTimeRange(start, end, timeFormat)
}

export function formatTimeRangeShort(start: Date, end: Date, timeFormat: Settings['timeFormat']): string {
  return `${formatTime(start, timeFormat)} – ${formatTime(end, timeFormat)}`
}

export function formatViewTitle(view: ViewMode, cursor: Date, weekStartsOn: WeekStart): string {
  if (view === 'month') return format(cursor, 'MMMM yyyy')
  if (view === 'year') return format(cursor, 'yyyy')
  if (view === 'day') return format(cursor, 'EEEE, MMMM d')
  if (view === 'agenda') return `From ${format(cursor, 'MMMM d')}`
  if (view === 'school') return 'School'
  const days = getWeekDays(cursor, weekStartsOn)
  const start = days[0]
  const end = days[6]
  if (start.getFullYear() !== end.getFullYear()) {
    return `${format(start, 'MMM d, yyyy')} – ${format(end, 'MMM d, yyyy')}`
  }
  if (start.getMonth() !== end.getMonth()) {
    return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`
  }
  return `${format(start, 'MMM d')} – ${format(end, 'd, yyyy')}`
}

export function formatViewSubtitle(view: ViewMode, cursor: Date): string {
  if (view === 'month') return format(cursor, 'yyyy')
  if (view === 'year') return 'Year'
  if (view === 'week') return 'Week'
  if (view === 'day') return format(cursor, 'yyyy')
  if (view === 'school') return 'Timetable & homework'
  return 'Agenda'
}

export function navigateDate(view: ViewMode, cursor: Date, direction: 1 | -1): Date {
  if (view === 'month') return addMonths(startOfMonth(cursor), direction)
  if (view === 'year') return addYears(cursor, direction)
  if (view === 'week') return addDays(cursor, direction * 7)
  if (view === 'day') return addDays(cursor, direction)
  if (view === 'school') return addDays(cursor, direction * 7)
  return addDays(cursor, direction * 7)
}

export function eventDayKey(ev: DisplayEvent): string {
  return format(parseISO(ev.occurrenceStart), 'yyyy-MM-dd')
}

export function overlapsDay(ev: DisplayEvent, day: Date): boolean {
  const start = parseISO(ev.occurrenceStart)
  const end = parseISO(ev.occurrenceEnd)
  const dayStart = startOfDay(day)
  const dayEnd = addDays(dayStart, 1)
  return start < dayEnd && end > dayStart
}

export function eventsForDay(events: DisplayEvent[], day: Date): DisplayEvent[] {
  return events
    .filter((ev) => {
      if (ev.allDay) return overlapsDay(ev, day)
      return isSameDay(parseISO(ev.occurrenceStart), day)
    })
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1
      return parseISO(a.occurrenceStart).getTime() - parseISO(b.occurrenceStart).getTime()
    })
}

export function isAllDayOnDay(ev: CalEvent, day: Date): boolean {
  const start = parseISO(ev.start)
  const end = parseISO(ev.end)
  return start < addDays(startOfDay(day), 1) && end > startOfDay(day)
}

export function minutesSinceMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes()
}

export function snapMinutes(minutes: number, step = 15): number {
  return Math.max(0, Math.min(DAY_MINUTES, Math.round(minutes / step) * step))
}

export function yToMinutes(y: number): number {
  return snapMinutes((y / HOUR_HEIGHT) * 60)
}

export function addMinutesToDate(date: Date, minutes: number): Date {
  return addMinutes(date, minutes)
}

export function dateAtMinutes(day: Date, minutes: number): Date {
  const start = startOfDay(day)
  return addMinutes(start, minutes)
}

export function durationDays(ev: CalEvent): number {
  return Math.max(1, Math.round(differenceInMinutes(parseISO(ev.end), parseISO(ev.start)) / DAY_MINUTES))
}

export function sameDay(a: Date, b: Date): boolean {
  return isSameDay(a, b)
}

export function inMonth(date: Date, cursor: Date): boolean {
  return isSameMonth(date, cursor)
}

export function isTodayDate(date: Date): boolean {
  return isToday(date)
}

export function dateKey(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}

export function relativeDayLabel(date: Date): string {
  const diff = differenceInCalendarDays(date, new Date())
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return format(date, 'EEEE')
}

export function greeting(date = new Date()): string {
  const h = date.getHours()
  if (h < 5) return 'Good night'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

export function toDateSafe(value: string | Date): Date {
  return value instanceof Date ? value : parseISO(value)
}
