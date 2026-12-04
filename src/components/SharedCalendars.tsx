import { useState } from 'react'
import { Check, Copy, LogIn, LogOut, Plus, Settings2, Users } from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { SharedCalendarManager } from './SharedCalendarManager'

export function SharedCalendars() {
  const { calendars, createSharedCalendar, joinSharedCalendar, deleteCalendar, toast } = useStore()
  const shared = calendars.filter((calendar) => calendar.shared)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'create' | 'join' | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [managerId, setManagerId] = useState<string | null>(null)

  const create = async () => {
    const label = name.trim()
    if (!label || busy) return
    setBusy('create')
    try {
      await createSharedCalendar(label)
      toast(`“${label}” created — share the code with your family`, 'success')
      setName('')
    } catch (error) {
      toast((error as Error).message || 'Could not create the shared calendar', 'error')
    } finally {
      setBusy(null)
    }
  }

  const join = async () => {
    const value = code.trim()
    if (!value || busy) return
    setBusy('join')
    try {
      const info = await joinSharedCalendar(value)
      toast(`Joined “${info.name}”`, 'success')
      setCode('')
    } catch (error) {
      toast((error as Error).message || 'Could not join that calendar', 'error')
    } finally {
      setBusy(null)
    }
  }

  const copyCode = async (calendarId: string, shareCode: string) => {
    try {
      await navigator.clipboard.writeText(shareCode)
      setCopied(calendarId)
      window.setTimeout(() => setCopied(null), 1800)
    } catch {
      toast('Could not copy the code', 'error')
    }
  }

  return (
    <div className="shared-section">
      <div className="shared-head">
        <Users size={13} />
        <h4>Family &amp; shared calendars</h4>
      </div>
      <p className="settings-note">
        A shared calendar syncs between accounts. Create one, send the code to your family, and everyone can add,
        edit and delete events in it. Personal calendars stay private.
      </p>

      <div className="shared-create">
        <input
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New family calendar"
          onKeyDown={(event) => {
            if (event.key === 'Enter') void create()
          }}
        />
        <button className="btn btn-sm" onClick={() => void create()} disabled={!name.trim() || busy === 'create'}>
          <Plus size={13} />
          {busy === 'create' ? 'Creating…' : 'Create'}
        </button>
      </div>

      <div className="shared-create">
        <input
          className="input"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          placeholder="Join with a code"
          spellCheck={false}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void join()
          }}
        />
        <button className="btn btn-sm" onClick={() => void join()} disabled={!code.trim() || busy === 'join'}>
          <LogIn size={13} />
          {busy === 'join' ? 'Joining…' : 'Join'}
        </button>
      </div>

      {shared.length === 0 ? (
        <div className="shared-empty">No shared calendars yet.</div>
      ) : (
        <div className="shared-list">
          {shared.map((calendar) => (
            <div key={calendar.id} className="shared-row">
              <span className="shared-swatch" style={{ background: calendar.color }} />
              <div className="shared-body">
                <span className="shared-name">{calendar.name}</span>
                <span className="shared-meta">
                  {calendar.role || (calendar.owner ? 'owner' : 'editor')}
                  {calendar.shareCode ? ` · code ${calendar.shareCode}` : ''}
                </span>
              </div>
              <button
                className="icon-btn small"
                aria-label="Manage shared calendar"
                title="Members, history and savepoints"
                onClick={() => setManagerId(calendar.id)}
              >
                <Settings2 size={12} />
              </button>
              {calendar.shareCode && (
                <button
                  className="icon-btn small"
                  aria-label="Copy share code"
                  title="Copy code"
                  onClick={() => void copyCode(calendar.id, calendar.shareCode as string)}
                >
                  {copied === calendar.id ? <Check size={12} /> : <Copy size={12} />}
                </button>
              )}
              <button
                className="icon-btn small"
                aria-label={calendar.owner ? 'Delete shared calendar' : 'Leave shared calendar'}
                title={calendar.owner ? 'Delete for everyone' : 'Leave'}
                onClick={() => {
                  const message = calendar.owner
                    ? `Delete “${calendar.name}” for everyone? All events in it are removed.`
                    : `Leave “${calendar.name}”?`
                  if (!window.confirm(message)) return
                  deleteCalendar(calendar.id)
                }}
              >
                <LogOut size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {managerId &&
        (() => {
          const calendar = shared.find((item) => item.id === managerId)
          if (!calendar) return null
          return <SharedCalendarManager calendar={calendar} onClose={() => setManagerId(null)} />
        })()}
    </div>
  )
}
