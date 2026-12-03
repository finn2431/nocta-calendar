import { useMemo, useState } from 'react'
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
} from 'date-fns'
import {
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  GraduationCap,
  ChevronRight,
  Columns3,
  List,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Settings2,
  Square,
} from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { useHoldToTalk } from '../hooks/useHoldToTalk'
import { expandEvents } from '../lib/recurrence'
import { formatViewTitle, getWeekDays, navigateDate } from '../lib/date'
import type { ViewMode } from '../types'

const VIEWS: Array<{ id: ViewMode; label: string; icon: typeof CalendarDays }> = [
  { id: 'month', label: 'Month', icon: CalendarDays },
  { id: 'week', label: 'Week', icon: Columns3 },
  { id: 'day', label: 'Day', icon: Square },
  { id: 'agenda', label: 'Agenda', icon: List },
  { id: 'year', label: 'Year', icon: CalendarRange },
]

const SCHOOL_VIEW = { id: 'school' as ViewMode, label: 'School', icon: GraduationCap }

export function TopBar({ onMenu }: { onMenu: () => void }) {
  const {
    view,
    setView,
    cursor,
    setCursor,
    settings,
    visibleEvents,
    setPaletteOpen,
    setAiOpen,
    setAIVoiceHolding,
    setSettingsOpen,
    openEditor,
    goToday,
  } = useStore()
  const [viewMenuOpen, setViewMenuOpen] = useState(false)
  const [mobileViewMenuOpen, setMobileViewMenuOpen] = useState(false)
  const holdToTalk = useHoldToTalk({
    onClick: () => setAiOpen(true),
    onHoldStart: () => {
      setAiOpen(true)
      setAIVoiceHolding(true)
    },
    onHoldEnd: () => setAIVoiceHolding(false),
  })

  const views = settings.schoolMode ? [...VIEWS, SCHOOL_VIEW] : VIEWS
  const title = formatViewTitle(view, cursor, settings.weekStartsOn)
  const CurrentViewIcon = views.find((v) => v.id === view)?.icon || CalendarDays
  const currentViewLabel = views.find((v) => v.id === view)?.label || 'Month'

  const subtitle = useMemo(() => {
    let start = startOfDay(cursor)
    let end = addDays(start, 1)
    if (view === 'month') {
      start = startOfMonth(cursor)
      end = addDays(endOfMonth(cursor), 1)
    } else if (view === 'week') {
      start = getWeekDays(cursor, settings.weekStartsOn)[0]
      end = addDays(start, 7)
    } else if (view === 'agenda') {
      end = addDays(start, 45)
    } else if (view === 'year') {
      start = new Date(cursor.getFullYear(), 0, 1)
      end = new Date(cursor.getFullYear() + 1, 0, 1)
    } else if (view === 'school') {
      end = addDays(start, 7)
    }
    // Subtitle stays compact; the year only shows the event count.
    const count = expandEvents(visibleEvents, start, end).length
    const now = new Date()
    const todayLine = format(now, 'EEEE, MMM d')
    return `${count} ${count === 1 ? 'event' : 'events'} · ${todayLine}`
  }, [view, cursor, visibleEvents, settings.weekStartsOn])

  const hasKey = Boolean(settings.ai.apiKey)

  const move = (dir: 1 | -1) => {
    setCursor(navigateDate(view, cursor, dir))
  }

  return (
    <header className="topbar">
      <div className="tb-mobile">
        <div className="tbm-row">
          <button className="tbm-icon" aria-label="Open menu" onClick={onMenu}>
            <Menu size={19} />
          </button>
          <div className="tbm-heading">
            <span className="tbm-title">{title}</span>
            <span className="tbm-sub">{subtitle}</span>
          </div>
          <button
            className={`tbm-icon tbm-ai${holdToTalk.holding ? ' holding' : ''}`}
            {...holdToTalk.handlers}
            aria-label="Ask Nocta AI"
            title="Hold to talk"
          >
            {holdToTalk.holding ? <span className="tbm-live" /> : <MessageSquare size={18} />}
          </button>
          <button className="tbm-icon" aria-label="New event" onClick={() => openEditor(null)}>
            <Plus size={19} />
          </button>
        </div>
        <div className="tbm-row tbm-controls">
          <div className="tbm-seg">
            <button aria-label="Previous" onClick={() => move(-1)}>
              <ChevronLeft size={17} />
            </button>
            <button className="tbm-today" onClick={goToday}>Today</button>
            <button aria-label="Next" onClick={() => move(1)}>
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="tbm-view-wrap">
            <button
              className="tbm-view-pill"
              aria-expanded={mobileViewMenuOpen}
              onClick={() => setMobileViewMenuOpen((value) => !value)}
            >
              <CurrentViewIcon size={14} />
              <span>{currentViewLabel}</span>
              <ChevronDown size={13} />
            </button>
            {mobileViewMenuOpen && (
              <>
                <div
                  className="view-menu-backdrop"
                  onClick={() => setMobileViewMenuOpen(false)}
                />
                <div className="mobile-view-menu tbm-menu" role="menu" aria-label="Calendar view">
                  {views.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      role="menuitemradio"
                      aria-checked={view === id}
                      className={`view-menu-item${view === id ? ' active' : ''}`}
                      onClick={() => {
                        setView(id)
                        setMobileViewMenuOpen(false)
                      }}
                    >
                      <Icon size={15} />
                      {label}
                      {view === id && <span className="view-menu-check">•</span>}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="tb-left">
        <button className="icon-btn menu-toggle" aria-label="Open menu" onClick={onMenu}>
          <Menu size={17} />
        </button>
        <div className="tb-heading">
          <div className="tb-title">{title}</div>
          <div className="tb-sub">{subtitle}</div>
        </div>
        <div className="tb-nav">
          <button className="icon-btn" aria-label="Previous" onClick={() => move(-1)}>
            <ChevronLeft size={16} />
          </button>
          <button className="icon-btn" aria-label="Next" onClick={() => move(1)}>
            <ChevronRight size={16} />
          </button>
        </div>
        <button className="today-btn" onClick={goToday}>
          Today
        </button>
      </div>

      <div className="tb-right">
        <div className="view-menu-wrap">
          <button
            className="icon-btn mobile-view-toggle"
            onClick={() => setViewMenuOpen((v) => !v)}
            aria-label={`Change view, currently ${view}`}
            aria-expanded={viewMenuOpen}
          >
            <CurrentViewIcon size={16} />
          </button>
          {viewMenuOpen && (
            <>
              <div className="view-menu-backdrop" onClick={() => setViewMenuOpen(false)} />
              <div className="mobile-view-menu" role="menu" aria-label="Calendar view">
                {views.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    role="menuitemradio"
                    aria-checked={view === id}
                    className={`view-menu-item${view === id ? ' active' : ''}`}
                    onClick={() => {
                      setView(id)
                      setViewMenuOpen(false)
                    }}
                  >
                    <Icon size={14} />
                    {label}
                    {view === id && <span className="view-menu-check">•</span>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="seg" role="tablist" aria-label="Calendar view">
          {views.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={view === id}
              className={`seg-btn${view === id ? ' active' : ''}`}
              onClick={() => setView(id)}
              title={`${label} view`}
            >
              <Icon size={13} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <button className="search-pill" onClick={() => setPaletteOpen(true)} aria-label="Search and commands">
          <Search size={13} />
          <span>Search</span>
          <span className="kbd">⌘K</span>
        </button>
        <button
          className={`ai-trigger${hasKey ? '' : ' no-key'}${holdToTalk.holding ? ' holding' : ''}`}
          {...holdToTalk.handlers}
          title="Hold to talk · click to type (⌘J)"
          aria-label="Ask Nocta AI"
        >
          <MessageSquare size={15} />
          <span>{holdToTalk.holding ? 'Listening…' : 'Ask Nocta'}</span>
          <ChevronRight size={15} className="btn-chevron" />
        </button>
        <button
          className="icon-btn topbar-settings"
          onClick={() => setSettingsOpen(true)}
          aria-label="Settings"
        >
          <Settings2 size={16} />
        </button>
        <button className="icon-btn mobile-only" onClick={() => openEditor(null)} aria-label="New event">
          <Plus size={17} />
        </button>
      </div>
    </header>
  )
}
