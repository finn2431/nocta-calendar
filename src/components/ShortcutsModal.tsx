import { useStore } from '../store/CalendarStore'
import { X } from 'lucide-react'

const SHORTCUTS = [
  { keys: ['⌘', 'K'], label: 'Search & command palette' },
  { keys: ['⌘', 'J'], label: 'Toggle AI assistant' },
  { keys: ['N'], label: 'New event' },
  { keys: ['T'], label: 'Go to today' },
  { keys: ['M'], label: 'Month view' },
  { keys: ['W'], label: 'Week view' },
  { keys: ['D'], label: 'Day view' },
  { keys: ['A'], label: 'Agenda view' },
  { keys: ['Y'], label: 'Year view' },
  { keys: ['←'], label: 'Previous period' },
  { keys: ['→'], label: 'Next period' },
  { keys: ['/'], label: 'Search events' },
  { keys: ['?'], label: 'Shortcuts' },
  { keys: ['Esc'], label: 'Close dialog' },
]

export function ShortcutsModal() {
  const { ui, setShortcutsOpen } = useStore()
  if (!ui.shortcutsOpen) return null
  const close = () => setShortcutsOpen(false)
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div className="modal-head">
          <div style={{ flex: 1 }}>
            <h2>Keyboard shortcuts</h2>
            <p className="modal-sub">Move around Nocta without leaving the keyboard.</p>
          </div>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="shortcut-list">
          {SHORTCUTS.map((s) => (
            <div className="shortcut-row" key={s.label}>
              <span>{s.label}</span>
              <span className="shortcut-keys">
                {s.keys.map((k) => (
                  <span className="kbd" key={k} style={{ minWidth: 21, height: 21 }}>
                    {k}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
