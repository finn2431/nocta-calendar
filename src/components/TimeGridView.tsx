import { useEffect, useMemo, useRef, useState } from 'react'
import {
  addDays,
  addMinutes,
  format,
  getISOWeek,
  isSameDay,
  isToday,
  parseISO,
  startOfDay,
} from 'date-fns'
import { useStore } from '../store/CalendarStore'
import {
  HOUR_HEIGHT,
  dateAtMinutes,
  formatTime,
  getWeekDays,
  minutesSinceMidnight,
  yToMinutes,
} from '../lib/date'
import { expandEvents, layoutDayEvents } from '../lib/recurrence'
import type { DisplayEvent } from '../types'

type PreviewKind = 'create' | 'move' | 'resize'

interface Preview {
  kind: PreviewKind
  dayIndex: number
  startMin: number
  endMin: number
  color?: string
  title?: string
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function TimeGridView({ mode }: { mode: 'week' | 'day' }) {
  const {
    cursor,
    settings,
    visibleEvents,
    calendars,
    updateEvent,
    openEditor,
    setCursor,
    setView,
  } = useStore()

  const days = useMemo(
    () => (mode === 'week' ? getWeekDays(cursor, settings.weekStartsOn) : [startOfDay(cursor)]),
    [mode, cursor, settings.weekStartsOn],
  )
  const rangeStart = startOfDay(days[0])
  const rangeEnd = addDays(startOfDay(days[days.length - 1]), 1)
  const occurrences = useMemo(
    () => expandEvents(visibleEvents, rangeStart, rangeEnd),
    [visibleEvents, rangeStart, rangeEnd],
  )
  const colorFor = (calendarId: string) => calendars.find((c) => c.id === calendarId)?.color || '#c8f169'

  const scrollRef = useRef<HTMLDivElement>(null)
  const dayColRefs = useRef<Array<HTMLDivElement | null>>([])
  const cleanupRef = useRef<(() => void) | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const scrollKey = `${mode}-${days.map((d) => format(d, 'yyyy-MM-dd')).join('-')}`
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const hasToday = days.some((d) => isToday(d))
    const focusMinutes = hasToday ? Math.max(0, minutesSinceMidnight(new Date()) - 120) : 7 * 60
    el.scrollTop = (focusMinutes / 60) * HOUR_HEIGHT
    if (mode === 'week' && window.innerWidth <= 720) {
      const todayIndex = days.findIndex((day) => isToday(day))
      if (todayIndex >= 0) {
        window.setTimeout(() => {
          const col = dayColRefs.current[todayIndex]
          if (col) el.scrollLeft = Math.max(0, col.offsetLeft - 70)
        }, 60)
      }
    }
    // Only reposition when the visible range changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollKey])

  useEffect(() => {
    return () => cleanupRef.current?.()
  }, [])

  const trackPointer = (
    onMove: (event: PointerEvent) => void,
    onUp: (event: PointerEvent) => void,
  ) => {
    cleanupRef.current?.()
    const move = (event: PointerEvent) => onMove(event)
    const up = (event: PointerEvent) => {
      cleanup()
      onUp(event)
    }
    const cancel = () => cleanup()
    const cleanup = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      document.body.style.userSelect = ''
      cleanupRef.current = null
    }
    cleanupRef.current = cleanup
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  const findDayIndex = (clientX: number): number | null => {
    for (let i = 0; i < dayColRefs.current.length; i++) {
      const col = dayColRefs.current[i]
      if (!col) continue
      const rect = col.getBoundingClientRect()
      if (clientX >= rect.left && clientX <= rect.right) return i
    }
    return null
  }

  const beginCreate = (event: React.PointerEvent<HTMLDivElement>, dayIndex: number) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('[data-time-event]')) return
    const col = dayColRefs.current[dayIndex]
    if (!col) return
    const rect = col.getBoundingClientRect()
    const startMin = clamp(yToMinutes(event.clientY - rect.top), 0, 1440 - 15)
    let previewStart = startMin
    let previewEnd = Math.min(1440, startMin + 60)
    let moved = false
    setPreview({ kind: 'create', dayIndex, startMin, endMin: previewEnd })
    trackPointer(
      (ev) => {
        if (Math.abs(ev.clientY - event.clientY) > 4) moved = true
        const minute = clamp(yToMinutes(ev.clientY - rect.top), 0, 1440)
        previewStart = Math.min(startMin, minute)
        previewEnd = Math.max(startMin, minute)
        if (previewEnd - previewStart < 15) previewEnd = Math.min(1440, previewStart + 15)
        setPreview({ kind: 'create', dayIndex, startMin: previewStart, endMin: previewEnd })
      },
      () => {
        setPreview(null)
        const startM = moved ? previewStart : startMin
        const endM = moved ? Math.max(previewEnd, startMin + 15) : Math.min(1440, startMin + 60)
        openEditor(null, {
          start: dateAtMinutes(days[dayIndex], startM).toISOString(),
          end: dateAtMinutes(days[dayIndex], endM).toISOString(),
          allDay: false,
          calendarId: calendars[0]?.id,
        })
      },
    )
  }

  const beginMove = (event: React.PointerEvent<HTMLButtonElement>, ev: DisplayEvent, dayIndex: number) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    const start = parseISO(ev.occurrenceStart)
    const end = parseISO(ev.occurrenceEnd)
    const origStartMin = minutesSinceMidnight(start)
    const sameDayEnd = isSameDay(start, end)
    const durationMin = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60000))
    const maxDuration = 1440 - 15
    let targetDay = dayIndex
    let previewStart = origStartMin
    let previewEnd = sameDayEnd ? Math.min(1440, origStartMin + durationMin) : 1440
    let moved = false
    const color = colorFor(ev.calendarId)
    setDraggingId(ev.occurrenceKey)
    setPreview({
      kind: 'move',
      dayIndex,
      startMin: previewStart,
      endMin: previewEnd,
      color,
      title: ev.title,
    })
    trackPointer(
      (pointer) => {
        const distance = Math.abs(pointer.clientX - event.clientX) + Math.abs(pointer.clientY - event.clientY)
        if (distance > 4) moved = true
        const dayAt = findDayIndex(pointer.clientX)
        if (dayAt != null) targetDay = dayAt
        const deltaMin = Math.round((pointer.clientY - event.clientY) / HOUR_HEIGHT / 0.25) * 15
        const duration = Math.min(durationMin, maxDuration)
        previewStart = clamp(origStartMin + deltaMin, 0, 1440 - duration)
        previewEnd = previewStart + duration
        setPreview({
          kind: 'move',
          dayIndex: targetDay,
          startMin: previewStart,
          endMin: previewEnd,
          color,
          title: ev.title,
        })
      },
      () => {
        setPreview(null)
        setDraggingId(null)
        if (!moved) {
          openEditor(ev)
          return
        }
        const target = days[targetDay] || days[dayIndex]
        const newStart = dateAtMinutes(target, previewStart)
        const newEnd = addMinutes(newStart, durationMin)
        updateEvent(ev.id, { start: newStart.toISOString(), end: newEnd.toISOString() })
      },
    )
  }

  const beginResize = (event: React.PointerEvent<HTMLSpanElement>, ev: DisplayEvent, dayIndex: number) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    const start = parseISO(ev.occurrenceStart)
    const end = parseISO(ev.occurrenceEnd)
    const startMin = minutesSinceMidnight(start)
    const origEnd = isSameDay(start, end) ? minutesSinceMidnight(end) : 1440
    let previewEnd = origEnd
    let moved = false
    const color = colorFor(ev.calendarId)
    setDraggingId(ev.occurrenceKey)
    setPreview({ kind: 'resize', dayIndex, startMin, endMin: previewEnd, color, title: ev.title })
    trackPointer(
      (pointer) => {
        const distance = Math.abs(pointer.clientX - event.clientX) + Math.abs(pointer.clientY - event.clientY)
        if (distance > 3) moved = true
        const deltaMin = Math.round((pointer.clientY - event.clientY) / HOUR_HEIGHT / 0.25) * 15
        previewEnd = Math.max(startMin + 15, Math.min(1440, origEnd + deltaMin))
        setPreview({ kind: 'resize', dayIndex, startMin, endMin: previewEnd, color, title: ev.title })
      },
      () => {
        setPreview(null)
        setDraggingId(null)
        if (!moved) return
        updateEvent(ev.id, { end: dateAtMinutes(days[dayIndex], previewEnd).toISOString() })
      },
    )
  }

  const hourLabel = (hour: number) => {
    if (settings.timeFormat === '24h') return `${String(hour).padStart(2, '0')}:00`
    return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`
  }

  const dayStyle = { ['--days' as string]: days.length } as React.CSSProperties

  return (
    <div className="timegrid">
      <div className="tg-scroll" ref={scrollRef}>
        <div className="tg-sticky">
          <div className="tg-head" style={dayStyle}>
            <div className="tg-gutter-head">
              {mode === 'week' ? `W${getISOWeek(cursor)}` : 'DAY'}
            </div>
            {days.map((day, i) => (
              <button
                key={day.toISOString()}
                className={`tg-day-head clickable${isToday(day) ? ' today' : ''}${day.getDay() === 0 || day.getDay() === 6 ? ' weekend' : ''}`}
                onClick={() => {
                  setCursor(day)
                  if (mode === 'week') setView('day')
                }}
                title={mode === 'week' ? `Open ${format(day, 'EEEE')}` : format(day, 'EEEE')}
              >
                <span className="tg-day-name">{format(day, 'EEE')}</span>
                <span className="tg-day-num">{format(day, 'd')}</span>
              </button>
            ))}
          </div>
          <div className="tg-allday" style={dayStyle}>
            <div className="tg-allday-label">All day</div>
            {days.map((day) => {
              const allDay = occurrences.filter(
                (ev) =>
                  ev.allDay &&
                  parseISO(ev.occurrenceStart) < addDays(startOfDay(day), 1) &&
                  parseISO(ev.occurrenceEnd) > startOfDay(day),
              )
              return (
                <div className="tg-allday-col" key={`ad-${day.toISOString()}`}>
                  {allDay.slice(0, 3).map((ev) => (
                    <button
                      key={ev.occurrenceKey}
                      className={`tg-allday-chip${ev.done ? ' done' : ''}`}
                      style={{ ['--cal-color' as string]: colorFor(ev.calendarId) }}
                      onClick={() => openEditor(ev)}
                      title={ev.title}
                    >
                      {ev.title}
                    </button>
                  ))}
                  {allDay.length > 3 && (
                    <button
                      className="tg-allday-chip"
                      style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}
                      onClick={() => {
                        setCursor(day)
                        setView('day')
                      }}
                    >
                      +{allDay.length - 3} more
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div className="tg-body" style={dayStyle}>
          <div className="tg-time-gutter">
            {Array.from({ length: 23 }, (_, i) => i + 1).map((hour) => (
              <div key={hour} className="tg-hour-label" style={{ top: hour * HOUR_HEIGHT }}>
                {hourLabel(hour)}
              </div>
            ))}
          </div>
          {days.map((day, dayIndex) => {
            const timed = layoutDayEvents(
              occurrences.filter(
                (ev) => !ev.allDay && isSameDay(parseISO(ev.occurrenceStart), day),
              ),
              day,
            )
            const today = isToday(day)
            const todayTop = (minutesSinceMidnight(now) / 60) * HOUR_HEIGHT
            return (
              <div
                key={day.toISOString()}
                className={`tg-col${day.getDay() === 0 || day.getDay() === 6 ? ' weekend' : ''}`}
                ref={(el) => {
                  dayColRefs.current[dayIndex] = el
                }}
                onPointerDown={(e) => beginCreate(e, dayIndex)}
              >
                <div className="tg-offhours top" />
                <div className="tg-offhours bottom" />

                {timed.map((ev) => {
                  const start = parseISO(ev.occurrenceStart)
                  const end = parseISO(ev.occurrenceEnd)
                  const startMin = minutesSinceMidnight(start)
                  const sameDayEnd = isSameDay(start, end)
                  const endMin = sameDayEnd ? minutesSinceMidnight(end) : 1440
                  const top = (startMin / 60) * HOUR_HEIGHT
                  const height = Math.max(15, ((endMin - startMin) / 60) * HOUR_HEIGHT - 1)
                  const showTime = height > 34
                  const showLocation = height > 58 && Boolean(ev.location)
                  const color = colorFor(ev.calendarId)
                  return (
                    <button
                      key={ev.occurrenceKey}
                      data-time-event
                      className={`time-event${height < 30 ? ' compact' : ''}${ev.done ? ' done' : ''}${draggingId === ev.occurrenceKey ? ' dragging' : ''}`}
                      style={{
                        top,
                        height,
                        left: `calc(${(ev.lane / ev.lanes) * 100}% + 2px)`,
                        width: `calc(${100 / ev.lanes}% - 4px)`,
                        ['--cal-color' as string]: color,
                      }}
                      onPointerDown={(e) => beginMove(e, ev, dayIndex)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          openEditor(ev)
                        }
                      }}
                      aria-label={`${ev.title}, ${formatTime(start, settings.timeFormat)}`}
                    >
                      <div className="te-title">{ev.title}</div>
                      {showTime && (
                        <div className="te-time">
                          {formatTime(start, settings.timeFormat)} – {formatTime(end, settings.timeFormat)}
                        </div>
                      )}
                      {showLocation && <div className="te-location">{ev.location}</div>}
                      <span
                        className="resize-handle"
                        onPointerDown={(e) => beginResize(e, ev, dayIndex)}
                        aria-hidden="true"
                      />
                    </button>
                  )
                })}

                {today && <div className="now-line" style={{ top: todayTop }} />}

                {preview && preview.dayIndex === dayIndex && preview.kind === 'create' && (
                  <div
                    className="draft-block"
                    style={{
                      top: (preview.startMin / 60) * HOUR_HEIGHT,
                      height: Math.max(14, ((preview.endMin - preview.startMin) / 60) * HOUR_HEIGHT - 1),
                    }}
                  >
                    {preview.endMin - preview.startMin >= 30
                      ? `${formatTime(dateAtMinutes(day, preview.startMin), settings.timeFormat)} – ${formatTime(
                          dateAtMinutes(day, preview.endMin),
                          settings.timeFormat,
                        )}`
                      : ''}
                  </div>
                )}

                {preview &&
                  preview.dayIndex === dayIndex &&
                  (preview.kind === 'move' || preview.kind === 'resize') && (
                    <div
                      className="draft-ghost"
                      style={{
                        top: (preview.startMin / 60) * HOUR_HEIGHT,
                        height: Math.max(
                          14,
                          ((preview.endMin - preview.startMin) / 60) * HOUR_HEIGHT - 1,
                        ),
                        left: 2,
                        right: 2,
                        ['--cal-color' as string]: preview.color || 'var(--accent)',
                      }}
                    >
                      {preview.title}
                    </div>
                  )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
