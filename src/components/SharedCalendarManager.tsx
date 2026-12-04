import { useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { History, RotateCcw, Save, Trash2, Users, X } from 'lucide-react'
import {
  createSnapshot,
  deleteSnapshot,
  fetchHistory,
  fetchMembers,
  fetchSnapshots,
  notifySharedChanged,
  restoreSnapshot,
  setMemberRole,
  type SharedHistoryEntry,
  type SharedMember,
  type SharedSnapshot,
} from '../lib/shared'
import { useStore } from '../store/CalendarStore'
import type { Calendar } from '../types'

type Tab = 'members' | 'history' | 'savepoints'

const ACTION_LABEL: Record<string, string> = {
  created: 'added',
  updated: 'edited',
  deleted: 'deleted',
  restored: 'restored a savepoint',
}

export function SharedCalendarManager({
  calendar,
  onClose,
}: {
  calendar: Calendar
  onClose: () => void
}) {
  const { toast } = useStore()
  const [tab, setTab] = useState<Tab>('members')
  const [members, setMembers] = useState<SharedMember[]>([])
  const [history, setHistory] = useState<SharedHistoryEntry[]>([])
  const [snapshots, setSnapshots] = useState<SharedSnapshot[]>([])
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    try {
      const [nextMembers, nextHistory, nextSnapshots] = await Promise.all([
        fetchMembers(calendar.id),
        fetchHistory(calendar.id),
        fetchSnapshots(calendar.id),
      ])
      setMembers(nextMembers)
      setHistory(nextHistory)
      setSnapshots(nextSnapshots)
      setError(null)
    } catch (err) {
      setError((err as Error).message || 'Could not load the shared calendar.')
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar.id])

  const updateRole = async (member: SharedMember, role: 'editor' | 'viewer') => {
    setBusy(member.userId)
    try {
      await setMemberRole(calendar.id, member.userId, role)
      setMembers((prev) =>
        prev.map((item) => (item.userId === member.userId ? { ...item, role } : item)),
      )
      toast(`${member.email} is now ${role}`)
    } catch (err) {
      toast((err as Error).message || 'Could not change the role', 'error')
    } finally {
      setBusy(null)
    }
  }

  const savePoint = async () => {
    setBusy('snapshot')
    try {
      await createSnapshot(calendar.id, label.trim() || `Savepoint ${format(new Date(), 'MMM d, HH:mm')}`)
      setLabel('')
      await load()
      toast('Savepoint created')
    } catch (err) {
      toast((err as Error).message || 'Could not create the savepoint', 'error')
    } finally {
      setBusy(null)
    }
  }

  const restore = async (snapshot: SharedSnapshot) => {
    if (!window.confirm(`Restore “${snapshot.label || 'Savepoint'}”? Current events in this calendar are replaced.`)) {
      return
    }
    setBusy(snapshot.id)
    try {
      await restoreSnapshot(snapshot.id)
      notifySharedChanged()
      await load()
      toast('Savepoint restored')
    } catch (err) {
      toast((err as Error).message || 'Could not restore the savepoint', 'error')
    } finally {
      setBusy(null)
    }
  }

  const removeSnapshot = async (snapshot: SharedSnapshot) => {
    if (!window.confirm('Delete this savepoint?')) return
    setBusy(snapshot.id)
    try {
      await deleteSnapshot(snapshot.id)
      setSnapshots((prev) => prev.filter((item) => item.id !== snapshot.id))
    } catch (err) {
      toast((err as Error).message || 'Could not delete the savepoint', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal manager-modal" role="dialog" aria-label={`Manage ${calendar.name}`}>
        <div className="modal-head">
          <span className="manager-dot" style={{ background: calendar.color }} />
          <div style={{ flex: 1 }}>
            <h2>{calendar.name}</h2>
            <p className="modal-sub">
              {calendar.owner ? 'You own this calendar' : 'Shared with you'} · code {calendar.shareCode}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="manager-tabs">
          <button className={`manager-tab${tab === 'members' ? ' active' : ''}`} onClick={() => setTab('members')}>
            <Users size={13} /> Members
          </button>
          <button className={`manager-tab${tab === 'history' ? ' active' : ''}`} onClick={() => setTab('history')}>
            <History size={13} /> History
          </button>
          <button
            className={`manager-tab${tab === 'savepoints' ? ' active' : ''}`}
            onClick={() => setTab('savepoints')}
          >
            <Save size={13} /> Savepoints
          </button>
        </div>

        <div className="manager-body">
          {error && <div className="school-alert error">{error}</div>}

          {tab === 'members' && (
            <div className="manager-list">
              {members.map((member) => (
                <div key={member.userId} className="manager-row">
                  <span className="manager-avatar">{member.email.slice(0, 1).toUpperCase()}</span>
                  <div className="manager-main">
                    <span className="manager-title">{member.email}</span>
                    <span className="manager-meta">{member.role}</span>
                  </div>
                  {calendar.owner && member.role !== 'owner' ? (
                    <select
                      className="select manager-role"
                      value={member.role}
                      disabled={busy === member.userId}
                      onChange={(event) =>
                        void updateRole(member, event.target.value as 'editor' | 'viewer')
                      }
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  ) : (
                    <span className={`shared-role ${member.role}`}>{member.role}</span>
                  )}
                </div>
              ))}
              {!members.length && <div className="shared-empty">No members loaded.</div>}
              {calendar.owner && (
                <p className="settings-note">
                  Share the code <strong>{calendar.shareCode}</strong>. Viewers can read but not edit.
                </p>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="manager-list">
              {history.map((entry) => (
                <div key={entry.id} className="manager-row">
                  <span className="manager-avatar history">{entry.email?.slice(0, 1).toUpperCase() || '?'}</span>
                  <div className="manager-main">
                    <span className="manager-title">
                      {entry.email || 'Someone'} {ACTION_LABEL[entry.action] || entry.action}
                      {entry.title ? ` “${entry.title}”` : ''}
                    </span>
                    <span className="manager-meta">
                      {format(parseISO(entry.at), 'MMM d, HH:mm')}
                      {entry.beforeTitle && entry.afterTitle && entry.beforeTitle !== entry.afterTitle
                        ? ` · ${entry.beforeTitle} → ${entry.afterTitle}`
                        : ''}
                    </span>
                  </div>
                </div>
              ))}
              {!history.length && <div className="shared-empty">No changes yet.</div>}
            </div>
          )}

          {tab === 'savepoints' && (
            <div className="manager-list">
              <div className="shared-create">
                <input
                  className="input"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="Before the big cleanup"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void savePoint()
                  }}
                />
                <button className="btn btn-sm" onClick={() => void savePoint()} disabled={busy === 'snapshot'}>
                  <Save size={13} /> Save
                </button>
              </div>
              {snapshots.map((snapshot) => (
                <div key={snapshot.id} className="manager-row">
                  <div className="manager-main">
                    <span className="manager-title">{snapshot.label || 'Savepoint'}</span>
                    <span className="manager-meta">
                      {format(parseISO(snapshot.created_at), 'MMM d, HH:mm')}
                    </span>
                  </div>
                  <button
                    className="icon-btn small"
                    title="Restore"
                    aria-label="Restore savepoint"
                    disabled={busy === snapshot.id}
                    onClick={() => void restore(snapshot)}
                  >
                    <RotateCcw size={13} />
                  </button>
                  <button
                    className="icon-btn small"
                    title="Delete savepoint"
                    aria-label="Delete savepoint"
                    disabled={busy === snapshot.id}
                    onClick={() => void removeSnapshot(snapshot)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              {!snapshots.length && <div className="shared-empty">No savepoints yet.</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
