import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import {
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  LayoutGrid,
  ListChecks,
  Mic,
} from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { useAccount } from '../store/SupabaseStore'
import { useEventReminders } from '../lib/reminders'
import { expandEvents } from '../lib/recurrence'
import { formatTime } from '../lib/date'
import { accentVars } from '../lib/config'
import { useDictation } from '../lib/speech'
import { transcribeAudio, chatCompletion, type AIMessage } from '../lib/ai'
import { AI_TOOLS, buildSystemPrompt, executeTool } from '../lib/aiTools'
import type { DisplayEvent } from '../types'

type WatchMode = 'day' | 'week' | 'month' | 'homework'
type VoiceState = 'idle' | 'listening' | 'thinking' | 'result' | 'error'

const MODES: Array<{ id: WatchMode; label: string; icon: typeof CalendarDays }> = [
  { id: 'day', label: 'Day', icon: CalendarDays },
  { id: 'week', label: 'Week', icon: CalendarRange },
  { id: 'month', label: 'Month', icon: LayoutGrid },
  { id: 'homework', label: 'Homework', icon: ListChecks },
]

function safeParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}') as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function WatchApp() {
  const {
    events,
    visibleEvents,
    settings,
    calendars,
    readState,
    createEvent,
    updateEvent,
    deleteEvent,
    addCalendar,
    updateCalendar,
    deleteCalendar,
    setView,
    setCursor,
    completeHomework,
    toast,
  } = useStore()
  const account = useAccount()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [mode, setMode] = useState<WatchMode>('day')
  const [menuOpen, setMenuOpen] = useState(false)
  const [selectedDate, setSelectedDate] = useState(() => startOfDay(new Date()))
  const [monthCursor, setMonthCursor] = useState(() => startOfMonth(new Date()))
  const [detail, setDetail] = useState<DisplayEvent | null>(null)

  const [voice, setVoice] = useState<VoiceState>('idle')
  const [voiceText, setVoiceText] = useState('')
  const lastStep = useRef(0)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const pendingRef = useRef(false)
  const pendingAt = useRef(0)
  const sessionRef = useRef(`ses_${crypto.randomUUID().replace(/-/g, '')}`)
  const closeTimer = useRef<number | null>(null)

  const previewSession =
    import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === '1'
  const signedIn = Boolean(account.session) || previewSession
  const now = new Date()
  const weekStartsOn = settings.weekStartsOn

  const transcribe = useCallback(
    (blob: Blob) => transcribeAudio(settings.ai, blob, 'watch.webm'),
    [settings.ai],
  )
  const dictation = useDictation({ lang: settings.ai.language, transcribe, forceCloud: false })

  useEventReminders(events, settings)

  const dayStart = startOfDay(selectedDate)
  const weekStart = startOfWeek(selectedDate, { weekStartsOn })
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)),
    [weekStart, weekStartsOn],
  )
  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(monthCursor), { weekStartsOn })
    const end = endOfWeek(endOfMonth(monthCursor), { weekStartsOn })
    const out: Date[] = []
    let cursor = start
    while (cursor <= end) {
      out.push(cursor)
      cursor = addDays(cursor, 1)
    }
    return out
  }, [monthCursor, weekStartsOn])

  const range = useMemo(() => {
    if (mode === 'month') {
      return {
        start: startOfWeek(startOfMonth(monthCursor), { weekStartsOn }),
        end: addDays(endOfWeek(endOfMonth(monthCursor), { weekStartsOn }), 1),
      }
    }
    if (mode === 'week') return { start: weekStart, end: addDays(weekStart, 7) }
    return { start: dayStart, end: addDays(dayStart, 1) }
  }, [mode, monthCursor, weekStart, dayStart, weekStartsOn])

  const rangeEvents = useMemo(
    () =>
      expandEvents(events, range.start, range.end).sort(
        (a, b) => parseISO(a.occurrenceStart).getTime() - parseISO(b.occurrenceStart).getTime(),
      ),
    [events, range],
  )

  const upcoming = useMemo(() => {
    const from = startOfDay(now)
    return expandEvents(events, from, addDays(from, 14)).sort(
      (a, b) => parseISO(a.occurrenceStart).getTime() - parseISO(b.occurrenceStart).getTime(),
    )
  }, [events])

  const timetableIds = new Set(
    calendars
      .filter((calendar) => calendar.name.trim().toLowerCase() === 'timetable')
      .map((calendar) => calendar.id),
  )
  const highlightable = upcoming.filter(
    (event) => !event.schoolLessonId && !timetableIds.has(event.calendarId) && !event.done,
  )
  const next =
    highlightable.find((event) => !event.allDay && parseISO(event.occurrenceEnd) >= now) ||
    highlightable.find((event) => parseISO(event.occurrenceEnd) >= now)
  const dayEvents = rangeEvents.filter((event) =>
    isSameDay(parseISO(event.occurrenceStart), selectedDate),
  )
  const openHomework = useMemo(
    () =>
      events
        .filter((event) => event.homework && !event.homework.done)
        .sort((a, b) => (a.homework?.assigned || '').localeCompare(b.homework?.assigned || '')),
    [events],
  )

  const runAI = async (text: string) => {
    const state = readState()
    const conversation: AIMessage[] = [
      { role: 'system', content: buildSystemPrompt(state, new Date(state.cursor), state.view) },
      { role: 'user', content: text },
    ]
    const runtime = {
      readState,
      createEvent,
      updateEvent,
      deleteEvent,
      addCalendar,
      updateCalendar,
      deleteCalendar,
      setView,
      setCursor,
      toast,
    }

    try {
      for (let step = 0; step < 6; step++) {
        const response = await chatCompletion(
          settings.ai,
          conversation,
          AI_TOOLS,
          undefined,
          sessionRef.current,
        )
        if (response.toolCalls.length) {
          conversation.push({
            role: 'assistant',
            content: response.content || null,
            tool_calls: response.toolCalls,
          })
          for (const call of response.toolCalls) {
            let result: Record<string, unknown>
            try {
              result = executeTool(call.function.name, safeParse(call.function.arguments), runtime)
            } catch (toolError) {
              result = { ok: false, error: (toolError as Error).message }
            }
            conversation.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.function.name,
              content: JSON.stringify(result),
            })
          }
          continue
        }
        setVoiceText(response.content.trim() || 'Done.')
        setVoice('result')
        scheduleClose()
        return
      }
      setVoiceText('Done — your calendar is up to date.')
      setVoice('result')
      scheduleClose()
    } catch (requestError) {
      setVoiceText((requestError as Error).message || 'The assistant could not do that.')
      setVoice('error')
    }
  }

  const scheduleClose = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setVoice('idle'), 6000)
  }

  const startListening = () => {
    if (!settings.ai.apiKey.trim()) {
      setVoiceText('No AI key on the watch. On your phone: Settings → Account → sync the AI key.')
      setVoice('error')
      scheduleClose()
      return
    }
    if (!dictation.available) {
      setVoiceText('Voice input is not available on this watch.')
      setVoice('error')
      scheduleClose()
      return
    }
    dictation.reset()
    setVoiceText('')
    setVoice('listening')
    void dictation.start()
  }

  const stopListening = () => {
    pendingRef.current = true
    pendingAt.current = Date.now()
    setVoice('thinking')
    dictation.stop()
  }

  const onMic = () => {
    if (voice === 'listening') {
      stopListening()
      return
    }
    if (voice === 'thinking') return
    setDetail(null)
    setMenuOpen(false)
    startListening()
  }

  useEffect(() => {
    if (!pendingRef.current) return
    const timer = window.setInterval(() => {
      const text = dictation.transcript.trim()
      if (text) {
        window.clearInterval(timer)
        pendingRef.current = false
        void runAI(text)
        return
      }
      if (dictation.error) {
        window.clearInterval(timer)
        pendingRef.current = false
        setVoiceText(dictation.error)
        setVoice('error')
        return
      }
      if (Date.now() - pendingAt.current > 15000) {
        window.clearInterval(timer)
        pendingRef.current = false
        setVoiceText('No speech captured. Try again.')
        setVoice('error')
      }
    }, 200)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dictation.transcript, dictation.error, voice])

  const step = (direction: number) => {
    if (!direction) return
    setDetail(null)
    setMenuOpen(false)
    if (mode === 'day') setSelectedDate((date) => addDays(date, direction))
    else if (mode === 'week') setSelectedDate((date) => addDays(date, direction * 7))
    else if (mode === 'month') setMonthCursor((date) => addMonths(date, direction))
  }

  // Bezel / rotary / wheel. Coalesced so one notch = one step.
  useEffect(() => {
    const apply = (delta: number) => {
      const stamp = Date.now()
      if (stamp - lastStep.current < 130) return
      lastStep.current = stamp
      step(Math.sign(delta))
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      apply(event.deltaY)
    }
    const win = window as unknown as { __noctaBezel?: (delta: number) => void }
    win.__noctaBezel = apply
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') apply(1)
      if (event.key === 'ArrowLeft') apply(-1)
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
      delete win.__noctaBezel
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError(null)
    if (!email.trim() || password.length < 6) {
      setError('Email and password, please.')
      return
    }
    setBusy(true)
    try {
      await account.signIn(email.trim(), password)
    } catch (err) {
      setError((err as Error).message || 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  const colorFor = (calendarId: string) =>
    calendars.find((calendar) => calendar.id === calendarId)?.color || 'var(--accent)'

  const headLabel = (() => {
    if (mode === 'week') {
      return `${format(weekStart, 'd MMM')} – ${format(addDays(weekStart, 6), 'd MMM')}`
    }
    if (mode === 'month') return format(monthCursor, 'MMMM yyyy')
    if (mode === 'homework') return `${openHomework.length} open`
    if (isSameDay(selectedDate, now)) return `Today · ${format(selectedDate, 'EEE d MMM')}`
    if (isSameDay(selectedDate, addDays(now, 1))) return `Tomorrow · ${format(selectedDate, 'd MMM')}`
    return format(selectedDate, 'EEEE d MMM')
  })()

  const voiceOpen = voice !== 'idle'

  const pickDay = (day: Date) => {
    setSelectedDate(day)
    if (!isSameMonth(day, monthCursor)) setMonthCursor(startOfMonth(day))
    setMode('day')
  }

  return (
    <div className="watch-root" style={accentVars(settings.accent, settings.customAccent)}>
      <div className="watch-face">
        {!account.ready ? (
          <div className="watch-loading">Syncing…</div>
        ) : !signedIn ? (
          <form className="watch-auth" onSubmit={signIn}>
            <div className="watch-brand">
              <span className="watch-dot" />
              NOCTA
            </div>
            <p className="watch-auth-hint">Sign in once. The watch keeps your calendar offline.</p>
            <input
              className="watch-input"
              type="email"
              inputMode="email"
              placeholder="Email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <input
              className="watch-input"
              type="password"
              placeholder="Password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {error && <div className="watch-error">{error}</div>}
            <button className="watch-submit" type="submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        ) : (
          <>
            <div
              className="watch-stage"
              onTouchStart={(event) => {
                const touch = event.touches[0]
                touchStart.current = { x: touch.clientX, y: touch.clientY }
              }}
              onTouchEnd={(event) => {
                const start = touchStart.current
                touchStart.current = null
                if (!start) return
                const touch = event.changedTouches[0]
                const dx = touch.clientX - start.x
                const dy = touch.clientY - start.y
                if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1)
              }}
            >
              <button className="watch-head" onClick={() => setMenuOpen((value) => !value)}>
                <span className="watch-eyebrow">
                  {headLabel}
                  <ChevronDown size={10} />
                </span>
                <span className="watch-now">
                  {next
                    ? `${isSameDay(parseISO(next.occurrenceStart), now) ? '' : `${format(parseISO(next.occurrenceStart), 'EEE')} `}${format(parseISO(next.occurrenceStart), 'HH:mm')} ${next.title}`
                    : 'All clear'}
                </span>
              </button>

              {mode === 'day' && (
                <div className="watch-body">
                  {dayEvents.length === 0 ? (
                    <div className="watch-empty">
                      <CalendarDays size={18} />
                      <span>Nothing scheduled</span>
                    </div>
                  ) : (
                    dayEvents.slice(0, 3).map((event) => {
                      const isNext = next?.occurrenceKey === event.occurrenceKey
                      const isPast = parseISO(event.occurrenceEnd) < now
                      return (
                        <button
                          key={event.occurrenceKey}
                          className={`watch-event${isNext ? ' next' : ''}${isPast ? ' past' : ''}${event.done ? ' done' : ''}`}
                          onClick={() => setDetail(event)}
                        >
                          <span
                            className="watch-event-bar"
                            style={{ background: colorFor(event.calendarId) }}
                          />
                          <span className="watch-event-time">
                            {event.allDay
                              ? 'All day'
                              : formatTime(parseISO(event.occurrenceStart), settings.timeFormat)}
                          </span>
                          <span className="watch-event-title">{event.title}</span>
                        </button>
                      )
                    })
                  )}
                  {dayEvents.length > 3 && (
                    <div className="watch-more">+{dayEvents.length - 3} more</div>
                  )}
                </div>
              )}

              {mode === 'week' && (
                <div className="watch-body watch-week">
                  {weekDays.map((day) => {
                    const list = rangeEvents.filter((event) =>
                      isSameDay(parseISO(event.occurrenceStart), day),
                    )
                    return (
                      <button
                        key={day.toISOString()}
                        className={`watch-week-row${isSameDay(day, selectedDate) ? ' active' : ''}${isSameDay(day, now) ? ' today' : ''}`}
                        onClick={() => pickDay(day)}
                      >
                        <span className="watch-week-day">{format(day, 'EEE')}</span>
                        <span className="watch-week-date">{format(day, 'd')}</span>
                        <span className="watch-week-info">
                          {list.length ? list[0].title : '—'}
                          {list.length > 1 ? ` +${list.length - 1}` : ''}
                        </span>
                        <span className="watch-week-dots">
                          {list.slice(0, 3).map((event) => (
                            <i key={event.occurrenceKey} style={{ background: colorFor(event.calendarId) }} />
                          ))}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {mode === 'month' && (
                <div className="watch-body watch-month">
                  <div className="watch-month-head">
                    {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => (
                      <span key={`${label}-${index}`}>{label}</span>
                    ))}
                  </div>
                  <div className="watch-month-grid">
                    {monthDays.map((day) => {
                      const count = rangeEvents.filter((event) =>
                        isSameDay(parseISO(event.occurrenceStart), day),
                      ).length
                      return (
                        <button
                          key={day.toISOString()}
                          className={`watch-month-cell${isSameMonth(day, monthCursor) ? '' : ' outside'}${isSameDay(day, now) ? ' today' : ''}${isSameDay(day, selectedDate) ? ' selected' : ''}`}
                          onClick={() => pickDay(day)}
                        >
                          <span>{format(day, 'd')}</span>
                          {count > 0 && <i />}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {mode === 'homework' && (
                <div className="watch-body watch-homework">
                  {openHomework.length === 0 ? (
                    <div className="watch-empty">
                      <ListChecks size={18} />
                      <span>No open homework</span>
                    </div>
                  ) : (
                    openHomework.slice(0, 3).map((event) => (
                      <div key={event.id} className="watch-hw">
                        <button
                          className="watch-hw-check"
                          aria-label="Mark done"
                          onClick={() => {
                            if (completeHomework(event.id)) toast('Homework done')
                          }}
                        >
                          <Check size={11} strokeWidth={3} />
                        </button>
                        <span className="watch-hw-body">
                          <span className="watch-hw-subject" style={{ color: colorFor(event.calendarId) }}>
                            {event.homework?.subject}
                          </span>
                          <span className="watch-hw-task">{event.homework?.task}</span>
                        </span>
                      </div>
                    ))
                  )}
                  {openHomework.length > 3 && (
                    <div className="watch-more">+{openHomework.length - 3} more</div>
                  )}
                </div>
              )}

              <footer className="watch-foot">
                <div className="watch-pips">
                  {mode === 'day'
                    ? Array.from({ length: 7 }, (_, index) => (
                        <span
                          key={index}
                          className={`watch-pip${isSameDay(addDays(startOfWeek(selectedDate, { weekStartsOn }), index), selectedDate) ? ' active' : ''}`}
                        />
                      ))
                    : <span className="watch-mode-label">{mode}</span>}
                </div>
                <button
                  className={`watch-mic${voice === 'listening' ? ' live' : ''}`}
                  onClick={onMic}
                  aria-label="Ask Nocta"
                >
                  <Mic size={17} />
                </button>
              </footer>
            </div>

            {menuOpen && !voiceOpen && (
              <div className="watch-menu" onClick={() => setMenuOpen(false)}>
                <div className="watch-menu-grid">
                  {MODES.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      className={`watch-menu-item${mode === id ? ' active' : ''}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        setMode(id)
                        setMenuOpen(false)
                      }}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {detail && !voiceOpen && (
              <div className="watch-detail" onClick={() => setDetail(null)} role="button" tabIndex={0}>
                <span className="watch-detail-time">
                  {format(parseISO(detail.occurrenceStart), 'EEE HH:mm')}
                  {!detail.allDay && ` – ${format(parseISO(detail.occurrenceEnd), 'HH:mm')}`}
                </span>
                <span className="watch-detail-title">{detail.title}</span>
                {detail.location && <span className="watch-detail-meta">{detail.location}</span>}
                {detail.notes && <span className="watch-detail-notes">{detail.notes}</span>}
                <span className="watch-detail-close">tap to close</span>
              </div>
            )}

            {voiceOpen && (
              <div
                className="watch-voice"
                onClick={() => {
                  if (voice === 'listening') stopListening()
                  else if (voice === 'result' || voice === 'error') setVoice('idle')
                }}
                role="button"
                tabIndex={0}
              >
                {voice === 'listening' ? (
                  <>
                    <span className="watch-eyebrow">LISTENING</span>
                    <div className="watch-wave" aria-hidden="true">
                      {[0, 1, 2, 3, 4].map((index) => (
                        <i key={index} style={{ animationDelay: `${index * 0.08}s` }} />
                      ))}
                    </div>
                    <span className="watch-voice-text">
                      {dictation.transcript || dictation.interim || 'Say a command'}
                    </span>
                    <span className="watch-detail-close">tap to stop</span>
                  </>
                ) : voice === 'thinking' ? (
                  <>
                    <span className="watch-eyebrow">THINKING</span>
                    <div className="watch-wave" aria-hidden="true">
                      {[0, 1, 2, 3, 4].map((index) => (
                        <i key={index} style={{ animationDelay: `${index * 0.1}s` }} />
                      ))}
                    </div>
                    <span className="watch-voice-text">Working on it…</span>
                  </>
                ) : (
                  <>
                    <span className="watch-eyebrow">{voice === 'error' ? 'ERROR' : 'NOCTA'}</span>
                    <span className="watch-voice-text">{voiceText}</span>
                    <span className="watch-detail-close">tap to close</span>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
