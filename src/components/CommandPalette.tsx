import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  Clock,
  Columns3,
  Command,
  List,
  Search,
  Settings2,
  Sparkles,
  Square,
  Sun,
} from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { expandEvents } from '../lib/recurrence'
import { parseQuickEvent } from '../lib/quickParse'
import { formatTime } from '../lib/date'
import type { ViewMode } from '../types'

interface PaletteItem {
  id: string
  label: string
  hint?: string
  group: string
  icon: typeof Search
  run: () => void
}

const VIEW_ITEMS: Array<{ id: ViewMode; label: string; icon: typeof Search }> = [
  { id: 'month', label: 'Month view', icon: CalendarDays },
  { id: 'week', label: 'Week view', icon: Columns3 },
  { id: 'day', label: 'Day view', icon: Square },
  { id: 'agenda', label: 'Agenda view', icon: List },
]

export function CommandPalette() {
  const {
    ui,
    setPaletteOpen,
    openEditor,
    askAI,
    setView,
    goToday,
    setCursor,
    setSettingsOpen,
    setShortcutsOpen,
    visibleEvents,
    settings,
  } = useStore()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const open = ui.paletteOpen

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
      return () => window.clearTimeout(timer)
    }
  }, [open])

  const upcoming = useMemo(
    () => expandEvents(visibleEvents, new Date(), addDays(new Date(), 240)),
    [visibleEvents],
  )

  const parsed = useMemo(() => (query.trim() ? parseQuickEvent(query) : null), [query])

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase()
    const list: PaletteItem[] = []

    if (query.trim()) {
      const quick = parsed!
      list.push({
        id: 'create-quick',
        label: `Create “${quick.title}”`,
        hint: `${quick.allDay ? 'All day' : `${format(quick.start, 'EEE, MMM d')} · ${formatTime(quick.start, settings.timeFormat)}`}`,
        group: 'Quick add',
        icon: CalendarPlus,
        run: () =>
          openEditor(null, {
            title: quick.title,
            start: quick.start.toISOString(),
            end: quick.end.toISOString(),
            allDay: quick.allDay,
          }),
      })
      list.push({
        id: 'ask-ai',
        label: `Ask Nocta AI “${query.trim()}”`,
        hint: 'AI',
        group: 'Quick add',
        icon: Sparkles,
        run: () => askAI(query.trim()),
      })
      const matches = upcoming
        .filter((ev) => `${ev.title} ${ev.location || ''} ${ev.notes || ''}`.toLowerCase().includes(q))
        .slice(0, 6)
      for (const ev of matches) {
        list.push({
          id: `event-${ev.occurrenceKey}`,
          label: ev.title,
          hint: `${format(parseISO(ev.occurrenceStart), 'EEE, MMM d')} · ${ev.allDay ? 'All day' : formatTime(parseISO(ev.occurrenceStart), settings.timeFormat)}`,
          group: 'Events',
          icon: Clock,
          run: () => {
            setCursor(parseISO(ev.occurrenceStart))
            openEditor(ev)
          },
        })
      }
    } else {
      list.push({
        id: 'create',
        label: 'New event',
        hint: 'N',
        group: 'Actions',
        icon: CalendarPlus,
        run: () => openEditor(null),
      })
      list.push({
        id: 'today',
        label: 'Go to today',
        hint: 'T',
        group: 'Actions',
        icon: Sun,
        run: goToday,
      })
      list.push({
        id: 'ai',
        label: 'Open Nocta AI',
        hint: '⌘J',
        group: 'Actions',
        icon: Sparkles,
        run: () => askAI(''),
      })
      const next = upcoming.slice(0, 4)
      for (const ev of next) {
        list.push({
          id: `up-${ev.occurrenceKey}`,
          label: ev.title,
          hint: `${format(parseISO(ev.occurrenceStart), 'EEE, MMM d')}`,
          group: 'Upcoming',
          icon: Clock,
          run: () => {
            setCursor(parseISO(ev.occurrenceStart))
            openEditor(ev)
          },
        })
      }
    }

    const viewItems: PaletteItem[] = VIEW_ITEMS.filter((v) => !q || v.label.toLowerCase().includes(q)).map(
      (v) => ({
        id: `view-${v.id}`,
        label: v.label,
        hint: 'Switch',
        group: 'Views',
        icon: v.icon,
        run: () => setView(v.id),
      }),
    )
    list.push(...viewItems)

    const tools: PaletteItem[] = [
      {
        id: 'settings',
        label: 'Settings',
        hint: 'AI & appearance',
        group: 'Nocta',
        icon: Settings2,
        run: () => setSettingsOpen(true),
      },
      {
        id: 'shortcuts',
        label: 'Keyboard shortcuts',
        hint: '?',
        group: 'Nocta',
        icon: Command,
        run: () => setShortcutsOpen(true),
      },
    ].filter((item) => !q || item.label.toLowerCase().includes(q))
    list.push(...tools)

    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, upcoming, settings.timeFormat, parsed])

  useEffect(() => {
    setActive(0)
  }, [query])

  if (!open) return null

  const close = () => setPaletteOpen(false)
  const run = (item: PaletteItem) => {
    close()
    item.run()
  }

  return (
    <div className="scrim palette-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input-row">
          <Search size={17} style={{ color: 'var(--text-3)', flex: '0 0 auto' }} />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Search events, create with natural language, or jump…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((i) => (items.length ? (i + 1) % items.length : 0))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((i) => (items.length ? (i - 1 + items.length) % items.length : 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (items[active]) run(items[active])
              } else if (e.key === 'Escape') {
                close()
              }
            }}
          />
          {query ? (
            <button className="kbd" onClick={() => setQuery('')} title="Clear" style={{ width: 'auto' }}>
              clear
            </button>
          ) : (
            <span className="kbd">esc</span>
          )}
        </div>

        <div className="palette-results">
          {items.length === 0 && <div className="palette-empty">No matches. Try “Lunch Friday 12:30”.</div>}
          {items.map((item, index) => {
            const Icon = item.icon
            const showGroup = index === 0 || items[index - 1].group !== item.group
            return (
              <Fragment key={item.id}>
                {showGroup && <div className="palette-group">{item.group}</div>}
                <button
                  className={`palette-item${index === active ? ' active' : ''}`}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => run(item)}
                >
                  <span className="p-icon">
                    <Icon size={13} />
                  </span>
                  <span className="palette-item-label">{item.label}</span>
                  {item.hint && <span className="palette-item-hint">{item.hint}</span>}
                  {index === active && <ArrowRight size={12} style={{ color: 'var(--text-3)' }} />}
                </button>
              </Fragment>
            )
          })}
        </div>

        <div className="palette-foot">
          <span className="hint">
            <span className="kbd">↑</span>
            <span className="kbd">↓</span> navigate
          </span>
          <span className="hint">
            <span className="kbd">↵</span> select
          </span>
          <span className="hint">
            <span className="kbd">esc</span> close
          </span>
          <span className="spacer" />
          <span style={{ color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Sparkles size={10} /> natural language ready
          </span>
        </div>
      </div>
    </div>
  )
}
