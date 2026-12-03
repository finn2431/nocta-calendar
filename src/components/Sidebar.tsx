import { useMemo, useRef, useState } from 'react'
import { addDays, format, isSameDay, isTomorrow, parseISO } from 'date-fns'
import { Check, Plus, Settings2, MessageSquare, X, Keyboard, ChevronRight } from 'lucide-react'
import { LogoMark } from './Logo'
import { MiniMonth } from './MiniMonth'
import { useStore } from '../store/CalendarStore'
import { useHoldToTalk } from '../hooks/useHoldToTalk'
import { expandEvents } from '../lib/recurrence'
import { formatTime } from '../lib/date'

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    calendars,
    visibleEvents,
    settings,
    toggleCalendar,
    addCalendar,
    openEditor,
    setSettingsOpen,
    setShortcutsOpen,
    setCursor,
    setAiOpen,
    setAIVoiceHolding,
  } = useStore()
  const holdToTalk = useHoldToTalk({
    onClick: () => {
      setAiOpen(true)
      onClose()
    },
    onHoldStart: () => {
      setAiOpen(true)
      setAIVoiceHolding(true)
    },
    onHoldEnd: () => setAIVoiceHolding(false),
  })
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [showAllUpNext, setShowAllUpNext] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const now = new Date()
  const timetableIds = useMemo(
    () =>
      new Set(
        calendars
          .filter((calendar) => calendar.name.trim().toLowerCase() === 'timetable')
          .map((calendar) => calendar.id),
      ),
    [calendars],
  )
  const upcoming = useMemo(() => {
    const occurrences = expandEvents(visibleEvents, now, addDays(now, 45))
    return occurrences
      .filter(
        (ev) =>
          !ev.schoolLessonId &&
          !timetableIds.has(ev.calendarId) &&
          !ev.done &&
          parseISO(ev.occurrenceEnd) >= now,
      )
      .sort((a, b) => parseISO(a.occurrenceStart).getTime() - parseISO(b.occurrenceStart).getTime())
      .slice(0, showAllUpNext ? 8 : 4)
  }, [visibleEvents, showAllUpNext, timetableIds])

  const submitCalendar = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    addCalendar(trimmed)
    setName('')
    setAdding(false)
  }

  const hasKey = Boolean(settings.ai.apiKey)

  return (
    <>
      {open && <div className="sidebar-scrim" onClick={onClose} />}
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <LogoMark size={24} />
          </div>
          <div className="brand-text">
            <span className="brand-name">Nocta</span>
            <span className="brand-sub">Calendar</span>
          </div>
          <button
            className="icon-btn small sidebar-close"
            style={{ marginLeft: 'auto' }}
            onClick={onClose}
            aria-label="Close menu"
          >
            <X size={14} />
          </button>
        </div>

        <button className="btn btn-primary new-event" onClick={() => openEditor(null)}>
          <Plus size={15} strokeWidth={2.4} />
          New event
          <span className="kbd">N</span>
        </button>
        <button
          className={`btn ai-sidebar${holdToTalk.holding ? ' holding' : ''}`}
          {...holdToTalk.handlers}
          title="Hold to talk · click to type"
        >
          <MessageSquare size={15} />
          {holdToTalk.holding ? 'Listening…' : 'Ask Nocta'}
          <ChevronRight size={15} className="btn-chevron" />
        </button>

        <div className="side-grid">
          <MiniMonth />

          <div>
            <div className="section-head">
              <span className="section-title">Calendars</span>
              <button
                className="section-action"
                aria-label="Add calendar"
                onClick={() => {
                  setAdding((v) => !v)
                  setTimeout(() => inputRef.current?.focus(), 30)
                }}
              >
                <Plus size={13} />
              </button>
            </div>
            <div className="cal-list">
              {calendars.map((cal) => (
                <button
                  key={cal.id}
                  className={`cal-row${cal.visible ? '' : ' hidden-cal'}`}
                  onClick={() => toggleCalendar(cal.id)}
                  title={cal.visible ? 'Hide calendar' : 'Show calendar'}
                >
                  <span
                    className={`cal-swatch${cal.visible ? ' visible' : ''}`}
                    style={{ ['--cal-color' as string]: cal.color }}
                  >
                    <Check size={9} strokeWidth={3} className="check" />
                  </span>
                  <span className="cal-name">{cal.name}</span>
                  <span className="cal-count">{visibleEvents.filter((e) => e.calendarId === cal.id).length || ''}</span>
                </button>
              ))}
            </div>
            {adding && (
              <div className="cal-add-row">
                <input
                  ref={inputRef}
                  className="cal-input"
                  placeholder="Calendar name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitCalendar()
                    if (e.key === 'Escape') {
                      setAdding(false)
                      setName('')
                    }
                  }}
                  onBlur={() => {
                    if (!name.trim()) setAdding(false)
                  }}
                />
                <button className="icon-btn small" onClick={submitCalendar} aria-label="Create calendar">
                  <Check size={13} />
                </button>
              </div>
            )}
          </div>

          <div>
            <div className="section-head">
              <span className="section-title">Up next</span>
              <button className="section-action" onClick={() => setCursor(new Date())} aria-label="Go to today">
                <span style={{ fontSize: 8.5, letterSpacing: '0.04em' }}>NOW</span>
              </button>
            </div>
            <div className="upnext">
              {upcoming.length === 0 && <div className="empty-mini">Nothing scheduled. A rare and beautiful thing.</div>}
              {upcoming.map((ev) => {
                const start = parseISO(ev.occurrenceStart)
                const dayLabel = isSameDay(start, now)
                  ? 'Today'
                  : isTomorrow(start)
                    ? 'Tomorrow'
                    : format(start, 'EEE, MMM d')
                const calendar = calendars.find((c) => c.id === ev.calendarId)
                return (
                  <button
                    key={ev.occurrenceKey}
                    className="upnext-item"
                    onClick={() => {
                      openEditor(ev)
                      onClose()
                    }}
                  >
                    <span
                      className="upnext-bar"
                      style={{ ['--cal-color' as string]: calendar?.color || 'var(--text-3)' }}
                    />
                    <span className="upnext-body">
                      <span className="upnext-title">{ev.title}</span>
                      <span className="upnext-time">
                        {dayLabel} · {ev.allDay ? 'All day' : formatTime(start, settings.timeFormat)}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
            {upcoming.length >= 4 && (
              <button
                className="foot-btn"
                style={{ marginTop: 2, paddingLeft: 8 }}
                onClick={() => setShowAllUpNext((v) => !v)}
              >
                {showAllUpNext ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        </div>

        <div className="sidebar-footer">
          <button className="foot-btn" onClick={() => setSettingsOpen(true)}>
            <Settings2 size={13} />
            Settings
          </button>
          <button className="foot-btn" onClick={() => setShortcutsOpen(true)} aria-label="Keyboard shortcuts">
            <Keyboard size={13} />
          </button>
          <span className="foot-spacer" />
          <button
            className="foot-btn"
            onClick={() => setAiOpen(true)}
            title={hasKey ? 'AI assistant ready' : 'Add an API key to enable AI'}
            style={{ paddingRight: 6 }}
          >
            <MessageSquare size={12} style={{ color: hasKey ? 'var(--text-2)' : 'var(--text-3)' }} />
            <span className={`model-dot${hasKey ? ' on' : ''}`} />
          </button>
        </div>
      </aside>
    </>
  )
}
