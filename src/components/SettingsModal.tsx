import { useEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import {
  Bell,
  CalendarDays,
  Check,
  UserRound,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  MessageSquare,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { ACCENTS, AI_PRESETS, MODELS, STT_LANGUAGES } from '../lib/config'
import { PaperImport } from './PaperImport'
import { SharedCalendars } from './SharedCalendars'
import { IgnoredEvents } from './IgnoredEvents'
import { AiHistory } from './AiHistory'
import { listModels, testAIConnection } from '../lib/ai'
import { parseIcs, toIcs } from '../lib/ics'
import type { AIProviderPreset, Calendar, ReasoningEffort } from '../types'
import { useAccount } from '../store/SupabaseStore'

type TestState = { state: 'idle' | 'pending' | 'ok' | 'err'; message: string }

export function SettingsModal() {
  const {
    ui,
    setSettingsOpen,
    settings,
    updateSettings,
    updateAI,
    importData,
    clearCalendarData,
    calendars,
    events,
    createEvent,
    addCalendar,
    updateCalendar,
    deleteCalendar,
    toast,
  } = useStore()
  const account = useAccount()

  const [showKey, setShowKey] = useState(false)
  const [test, setTest] = useState<TestState>({ state: 'idle', message: '' })
  const [fetched, setFetched] = useState<string[]>([])
  const [confirm, setConfirm] = useState<'clear' | null>(null)
  const [customHex, setCustomHex] = useState(settings.customAccent)
  const [newCalendarName, setNewCalendarName] = useState('')
  const [icsBusy, setIcsBusy] = useState(false)
  const [tab, setTab] = useState<'ai' | 'account' | 'appearance' | 'calendars' | 'data'>('ai')
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  )
  const fileRef = useRef<HTMLInputElement>(null)
  const icsRef = useRef<HTMLInputElement>(null)
  const open = ui.settingsOpen

  useEffect(() => {
    if (open) {
      setConfirm(null)
      setTest({ state: 'idle', message: '' })
      if (typeof Notification !== 'undefined') setNotifPermission(Notification.permission)
    }
  }, [open])

  useEffect(() => {
    setCustomHex(settings.customAccent)
  }, [settings.customAccent])

  if (!open) return null

  const ai = settings.ai
  const close = () => setSettingsOpen(false)

  const choosePreset = (preset: AIProviderPreset) => {
    const p = AI_PRESETS[preset]
    if (preset === 'custom') {
      updateAI({ preset })
      return
    }
    updateAI({
      preset,
      baseUrl: p.baseUrl,
      model: p.model,
      sttModel: p.sttModel,
    })
    setFetched([])
    setTest({ state: 'idle', message: '' })
  }

  const testConnection = async () => {
    setTest({ state: 'pending', message: 'Connecting…' })
    try {
      const models = await listModels(settings.ai)
      setFetched(models)
      await testAIConnection(settings.ai)
      setTest({
        state: 'ok',
        message: models.length ? `Connected · ${models.length} models · chat verified` : 'Connected · chat verified',
      })
    } catch (error) {
      setTest({ state: 'err', message: (error as Error).message })
    }
  }

  const doExport = () => {
    const payload = {
      version: 1,
      calendars,
      events,
      settings: { ...settings, ai: { ...settings.ai, apiKey: '' } },
      view: 'month',
      cursor: new Date().toISOString(),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nocta-backup-${format(new Date(), 'yyyy-MM-dd')}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast('Backup exported')
  }

  const doImport = async (file: File) => {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as Record<string, unknown>
      if (!parsed || (!Array.isArray(parsed.events) && !Array.isArray(parsed.calendars))) {
        throw new Error('Not a Nocta backup file')
      }
      importData(parsed as never)
      toast('Calendar imported')
    } catch (error) {
      toast((error as Error).message || 'Could not import this file', 'error')
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const modelOptions = Array.from(new Set([...(MODELS[ai.preset] || []), ...fetched, ai.model])).filter(Boolean)

  const applyCustomHex = (value: string) => {
    setCustomHex(value)
    if (/^#[0-9a-fA-F]{6}$/.test(value)) {
      updateSettings({ accent: 'custom', customAccent: value.toLowerCase() })
    }
  }

  const toggleNotifications = async (next: boolean) => {
    if (next && typeof Notification !== 'undefined') {
      const permission = await Notification.requestPermission()
      setNotifPermission(permission)
      if (permission !== 'granted') {
        toast('Notifications were blocked in the browser', 'error')
        return
      }
    }
    updateSettings({ notifications: next })
  }

  const testNotification = () => {
    if (typeof Notification === 'undefined') {
      toast('This browser does not support notifications', 'error')
      return
    }
    if (Notification.permission !== 'granted') {
      void Notification.requestPermission().then((permission) => {
        setNotifPermission(permission)
        if (permission !== 'granted') toast('Notifications are blocked', 'error')
        else new Notification('Nocta reminders are on', { body: 'You will see a reminder before events.' })
      })
      return
    }
    new Notification('Nocta reminders are on', { body: 'You will see a reminder before events.' })
  }

  const exportIcs = () => {
    const blob = new Blob([toIcs(events, calendars)], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `nocta-${format(new Date(), 'yyyy-MM-dd')}.ics`
    anchor.click()
    URL.revokeObjectURL(url)
    toast('iCalendar file exported')
  }

  const importIcs = async (file: File) => {
    setIcsBusy(true)
    try {
      const text = await file.text()
      const parsedEvents = parseIcs(text)
      if (!parsedEvents.length) throw new Error('No events found in that .ics file')
      const calendarId = calendars[0]?.id
      for (const event of parsedEvents) createEvent({ ...event, calendarId })
      toast(`${parsedEvents.length} ${parsedEvents.length === 1 ? 'event' : 'events'} imported from .ics`)
    } catch (error) {
      toast((error as Error).message || 'Could not import that .ics file', 'error')
    } finally {
      setIcsBusy(false)
      if (icsRef.current) icsRef.current.value = ''
    }
  }

  const addNewCalendar = () => {
    const name = newCalendarName.trim()
    if (!name) return
    addCalendar(name)
    setNewCalendarName('')
    toast('Calendar added')
  }


  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="modal-head">
          <SlidersHorizontal size={16} style={{ color: 'var(--text-3)' }} />
          <div style={{ flex: 1 }}>
            <h2>Settings</h2>
            <p className="modal-sub">Local-first. Everything saves as you go.</p>
          </div>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="Settings sections">
          {(
            [
              ['ai', 'AI'],
              ['account', 'Account'],
              ['appearance', 'Appearance'],
              ['calendars', 'Calendars'],
              ['data', 'Data'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={`settings-tab${tab === id ? ' active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="settings-scroll">
          <section className={`settings-section${tab === 'ai' ? '' : ' tab-hidden'}`}>
            <div className="settings-section-head">
              <MessageSquare size={14} />
              <h3>AI assistant</h3>
              <span className="badge accent">BYOK</span>
            </div>

            <div className="provider-grid">
              {(Object.keys(AI_PRESETS) as AIProviderPreset[]).map((preset) => (
                <button
                  key={preset}
                  className={`provider-btn${ai.preset === preset ? ' active' : ''}`}
                  onClick={() => choosePreset(preset)}
                >
                  <div className="p-name">{AI_PRESETS[preset].label}</div>
                  <div className="p-hint">{AI_PRESETS[preset].hint}</div>
                </button>
              ))}
            </div>

            <div className="field">
              <label>API key</label>
              <div className="key-row">
                <div className="input-wrap">
                  <input
                    className="input"
                    type={showKey ? 'text' : 'password'}
                    placeholder="sk-…"
                    value={ai.apiKey}
                    onChange={(e) => updateAI({ apiKey: e.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button
                    className="input-suffix"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Hide key' : 'Show key'}
                    type="button"
                  >
                    {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
                <KeyRound size={13} style={{ color: viscous(ai.apiKey) }} />
              </div>
              <p className="settings-note">
                Stored only in this browser's local storage and sent directly to your provider. No proxy, no server.
                For OpenCode Go, create a key at opencode.ai and paste it here.
              </p>
            </div>

            <div className="field">
              <label>Base URL</label>
              <input
                className="input"
                value={ai.baseUrl}
                onChange={(e) => updateAI({ baseUrl: e.target.value })}
                placeholder="https://opencode.ai/inference/go/openai/v1"
                spellCheck={false}
              />
            </div>

            <div className="field">
              <div className="switch-row">
                <button
                  className={`switch${ai.useProxy ? ' on' : ''}`}
                  onClick={() => updateAI({ useProxy: !ai.useProxy })}
                  aria-pressed={ai.useProxy}
                  aria-label="Use Nocta relay"
                />
                <span className="switch-label">Use Nocta relay</span>
                <span className="badge" style={{ marginLeft: 'auto' }}>
                  recommended
                </span>
              </div>
              <p className="settings-note">
                OpenCode Go and OpenAI block direct browser requests through CORS. The same-origin relay forwards only
                allowlisted AI hosts and never stores or logs your key. Turn it off for a CORS-enabled custom endpoint.
              </p>
            </div>

            <div className="field-row">
              <div className="field">
                <label>Model</label>
                <input
                  className="input"
                  list="nocta-models"
                  value={ai.model}
                  onChange={(e) => updateAI({ model: e.target.value })}
                  placeholder="deepseek-v4.1-flash"
                  spellCheck={false}
                />
                <datalist id="nocta-models">
                  {modelOptions.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div className="field">
                <label>Reasoning</label>
                <div className="reason-seg">
                  {(['none', 'low', 'medium', 'high'] as ReasoningEffort[]).map((effort) => (
                    <button
                      key={effort}
                      className={ai.reasoningEffort === effort ? 'active' : ''}
                      onClick={() => updateAI({ reasoningEffort: effort })}
                    >
                      {effort}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="settings-note" style={{ marginTop: -6 }}>
              Recommended: <strong style={{ color: 'var(--text-2)' }}>deepseek-v4.1-flash</strong> with low reasoning.
              “None” omits the reasoning parameter for maximum speed.
            </p>

            <div className="test-row">
              <button
                className="btn btn-sm"
                onClick={testConnection}
                disabled={test.state === 'pending' || !ai.baseUrl}
              >
                {test.state === 'pending' ? 'Testing…' : 'Test connection'}
              </button>
              {fetched.length > 0 && (
                <span className="badge">
                  {fetched.length} models
                </span>
              )}
              <span className={`test-status ${test.state}`}>{test.message}</span>
            </div>

            <div className="field-row" style={{ marginTop: 13 }}>
              <div className="field">
                <label>Transcription model</label>
                <input
                  className="input"
                  value={ai.sttModel}
                  onChange={(e) => updateAI({ sttModel: e.target.value })}
                  placeholder="gpt-4o-transcribe"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label>Dictation language</label>
                <select
                  className="select"
                  value={ai.language}
                  onChange={(e) => updateAI({ language: e.target.value })}
                >
                  {STT_LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label>Voice engine</label>
                <select
                  className="select"
                  value={ai.sttEngine}
                  onChange={(e) =>
                    updateAI({ sttEngine: e.target.value as 'browser' | 'cloud' | 'keyboard' })
                  }
                >
                  <option value="browser">Browser — instant</option>
                  <option value="cloud">Cloud — recorded</option>
                  <option value="keyboard">Keyboard — Hex / Superwhisper</option>
                </select>
              </div>
              <div className="field">
                <label>Transcription endpoint</label>
                <input
                  className="input"
                  value={ai.sttBaseUrl}
                  onChange={(e) => updateAI({ sttBaseUrl: e.target.value })}
                  placeholder="Optional OpenAI-compatible base URL"
                  spellCheck={false}
                />
              </div>
            </div>

            <p className="settings-note">
              Browser dictation is instant and free. Cloud records audio first, then uses the transcription model and
              endpoint above; leave the endpoint empty to use the AI provider. Choose <strong>Keyboard</strong> to skip
              the built-in microphone: holding the AI button then just focuses the input, so you can dictate with Hex or
              Superwhisper and press Enter. For a local Superwhisper or Hex HTTP bridge, point the endpoint at its
              OpenAI-compatible base URL and use the matching model name. Superwhisper and Hex do not expose a public
              hosted web API.
            </p>

            <AiHistory />
          </section>

          <section className={`settings-section${tab === 'account' ? '' : ' tab-hidden'}`}>
            <div className="settings-section-head">
              <UserRound size={14} />
              <h3>Account &amp; cloud sync</h3>
              <span className="badge accent">Supabase</span>
            </div>

            {account.user ? (
              <>
                <div className="account-card">
                  <div className="account-avatar">
                    {(account.user.email || 'U').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="account-meta">
                    <div className="account-name">{account.user.email}</div>
                    <div className="account-email">account {account.user.id.slice(0, 8)}…</div>
                  </div>
                  <span className="badge accent">signed in</span>
                </div>

                <div className="sync-status">
                  <RefreshCw size={11} className={account.syncing ? 'tool-spin' : ''} />
                  {account.syncing
                    ? 'Syncing your account…'
                    : account.lastSync
                      ? `Last sync ${format(new Date(account.lastSync), 'MMM d, HH:mm')}`
                      : 'Not synced yet'}
                  <span style={{ flex: 1 }} />
                  <span className="badge">RLS private</span>
                </div>

                <div className="data-actions" style={{ marginTop: 10 }}>
                  <button
                    className="btn btn-sm"
                    onClick={() => void account.syncNow()}
                    disabled={account.syncing}
                  >
                    <RefreshCw size={12} className={account.syncing ? 'tool-spin' : ''} />
                    {account.syncing ? 'Syncing…' : 'Sync now'}
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      void account.signOut()
                      close()
                    }}
                  >
                    <LogOut size={12} /> Sign out
                  </button>
                </div>

                <div className="switch-row" style={{ marginTop: 13 }}>
                  <button
                    className={`switch${settings.cloudSync ? ' on' : ''}`}
                    onClick={() => updateSettings({ cloudSync: !settings.cloudSync })}
                    aria-pressed={settings.cloudSync}
                    aria-label="Sync calendars and settings"
                  />
                  <span className="switch-label">Sync calendars, events &amp; settings</span>
                  <span className="badge" style={{ marginLeft: 'auto' }}>
                    cloud
                  </span>
                </div>
                <div className="switch-row">
                  <button
                    className={`switch${settings.syncApiKey ? ' on' : ''}`}
                    onClick={() => updateSettings({ syncApiKey: !settings.syncApiKey })}
                    aria-pressed={settings.syncApiKey}
                    aria-label="Sync AI API key"
                    disabled={!settings.cloudSync}
                    style={!settings.cloudSync ? { opacity: 0.45 } : undefined}
                  />
                  <span className="switch-label">Also sync AI API key</span>
                  <span className="badge" style={{ marginLeft: 'auto' }}>
                    sensitive
                  </span>
                </div>

                <p className="settings-note">
                  One private snapshot per account in Supabase Postgres, protected by row-level security. The AI key is
                  excluded unless explicitly enabled. Sync is last-write-wins, runs on sign-in, every five minutes, on
                  tab focus and about two seconds after local edits.
                </p>
              </>
            ) : (
              <p className="settings-note">Not signed in.</p>
            )}

            {account.error && (
              <div className="settings-error">
                {account.error}
                <button
                  onClick={account.clearError}
                  style={{ marginLeft: 8, textDecoration: 'underline', color: 'inherit' }}
                >
                  dismiss
                </button>
              </div>
            )}
          </section>

          <section className={`settings-section${tab === 'appearance' ? '' : ' tab-hidden'}`}>
            <div className="settings-section-head">
              <Palette size={14} />
              <h3>Appearance &amp; hex</h3>
            </div>
            <div className="field">
              <div className="switch-row">
                <button
                  className={`switch${settings.schoolMode ? ' on' : ''}`}
                  onClick={() => updateSettings({ schoolMode: !settings.schoolMode })}
                  aria-pressed={settings.schoolMode}
                  aria-label="School mode"
                />
                <span className="switch-label">School mode</span>
                <span className="badge" style={{ marginLeft: 'auto' }}>
                  timetable + homework
                </span>
              </div>
              <p className="settings-note">
                Adds a School tab. Import your timetable once (JSON from a timetable photo). Lessons live in their own
                Timetable calendar, homework and its exact due reminder live in Homework. The AI can also mark homework as done.
              </p>
            </div>
            <div className="field">
              <label>Accent</label>
              <div className="accent-swatches">
                {(Object.keys(ACCENTS) as Array<keyof typeof ACCENTS>).map((name) => (
                  <button
                    key={name}
                    className={`accent-swatch${settings.accent === name ? ' active' : ''}`}
                    style={{ background: ACCENTS[name].color }}
                    onClick={() => updateSettings({ accent: name })}
                    aria-label={`${ACCENTS[name].label} accent`}
                    title={`${ACCENTS[name].label} ${ACCENTS[name].color}`}
                  />
                ))}
                <span className="accent-divider" />
                <input
                  type="color"
                  className="color-well"
                  value={/^#[0-9a-fA-F]{6}$/.test(customHex) ? customHex : '#ec5b2b'}
                  onChange={(e) => applyCustomHex(e.target.value)}
                  aria-label="Custom accent color"
                  title="Custom accent"
                />
                <input
                  className="input accent-hex-input"
                  value={customHex}
                  onChange={(e) => setCustomHex(e.target.value)}
                  onBlur={() => applyCustomHex(customHex)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') applyCustomHex(customHex)
                  }}
                  placeholder="#ec5b2b"
                  spellCheck={false}
                  aria-label="Custom accent hex"
                />
                <button
                  className={`btn btn-sm${settings.accent === 'custom' ? ' btn-primary' : ''}`}
                  onClick={() => applyCustomHex(customHex)}
                >
                  Apply
                </button>
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label>Week starts on</label>
                <select
                  className="select"
                  value={settings.weekStartsOn}
                  onChange={(e) =>
                    updateSettings({ weekStartsOn: Number(e.target.value) as 0 | 1 | 6 })
                  }
                >
                  <option value={1}>Monday</option>
                  <option value={0}>Sunday</option>
                  <option value={6}>Saturday</option>
                </select>
              </div>
              <div className="field">
                <label>Time format</label>
                <div className="mini-seg">
                  <button
                    className={settings.timeFormat === '24h' ? 'active' : ''}
                    onClick={() => updateSettings({ timeFormat: '24h' })}
                  >
                    24-hour
                  </button>
                  <button
                    className={settings.timeFormat === '12h' ? 'active' : ''}
                    onClick={() => updateSettings({ timeFormat: '12h' })}
                  >
                    12-hour
                  </button>
                </div>
              </div>
            </div>
            <p className="settings-note">
              Every accent and calendar color accepts a six-digit hex value. Preview:{' '}
              {format(new Date(), settings.timeFormat === '24h' ? 'HH:mm' : 'h:mm a')} ·{' '}
              <span style={{ color: 'var(--accent)' }}>{customHex}</span>
            </p>
          </section>

          <section className={`settings-section${tab === 'calendars' ? '' : ' tab-hidden'}`}>
            <div className="settings-section-head">
              <CalendarDays size={14} />
              <h3>Calendars &amp; hex colors</h3>
              <span className="badge" style={{ marginLeft: 'auto' }}>
                {calendars.length}
              </span>
            </div>
            <div className="calendar-edit-list">
              {calendars
                .filter((calendar) => !calendar.shared)
                .map((calendar) => (
                  <CalendarRow
                    key={calendar.id}
                    calendar={calendar}
                    canDelete={calendars.filter((item) => !item.shared).length > 1}
                    onUpdate={(patch) => updateCalendar(calendar.id, patch)}
                    onDelete={() => {
                      deleteCalendar(calendar.id)
                      toast('Calendar deleted; its events were moved', 'info')
                    }}
                  />
                ))}
            </div>
            <div className="add-calendar-row">
              <input
                className="input"
                placeholder="New calendar name"
                value={newCalendarName}
                onChange={(e) => setNewCalendarName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addNewCalendar()
                }}
              />
              <button className="btn btn-sm" onClick={addNewCalendar} disabled={!newCalendarName.trim()}>
                <Plus size={12} /> Add
              </button>
            </div>
            <p className="settings-note">
              The color well and hex field are linked. Deleting a calendar keeps its events and moves them to the
              first remaining calendar.
            </p>

            <SharedCalendars />
            <IgnoredEvents />
          </section>

          <section className={`settings-section${tab === 'calendars' ? '' : ' tab-hidden'}`}>
            <div className="settings-section-head">
              <Bell size={14} />
              <h3>Reminders</h3>
              <span className="badge" style={{ marginLeft: 'auto' }}>
                {notifPermission}
              </span>
            </div>
            <div className="reminder-row">
              <div className="switch-row" style={{ flex: 1 }}>
                <button
                  className={`switch${settings.notifications ? ' on' : ''}`}
                  onClick={() => void toggleNotifications(!settings.notifications)}
                  aria-pressed={settings.notifications}
                  aria-label="Desktop reminders"
                />
                <span className="switch-label">Reminders</span>
              </div>
              <select
                className="select"
                style={{ width: 150 }}
                value={settings.reminderMinutes}
                onChange={(e) => updateSettings({ reminderMinutes: Number(e.target.value) })}
                disabled={!settings.notifications}
              >
                <option value={5}>5 minutes before</option>
                <option value={10}>10 minutes before</option>
                <option value={15}>15 minutes before</option>
                <option value={30}>30 minutes before</option>
                <option value={60}>60 minutes before</option>
              </select>
            </div>
            <div className="test-row">
              <button className="btn btn-sm" onClick={testNotification}>
                <Bell size={12} /> Test notification
              </button>
              <span className="test-status" style={{ color: 'var(--text-3)' }}>
                Works while Nocta is open
              </span>
            </div>
            <p className="settings-note">
              Every event can have several offsets (for example 7 minutes, 5 hours and 1 day before). In the iPad app
              iOS delivers them even when Nocta is closed; in a browser the tab has to stay open. All-day events are
              skipped.
            </p>
          </section>

          <section className={`settings-section${tab === 'data' ? '' : ' tab-hidden'}`}>
            <div className="settings-section-head">
              <Database size={14} />
              <h3>Your data</h3>
              <span className="badge" style={{ marginLeft: 'auto' }}>
                {events.length} events
              </span>
            </div>
            <div className="data-actions">
              <button className="btn btn-sm" onClick={doExport}>
                <Download size={13} /> Export backup
              </button>
              <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
                <Upload size={13} /> Import JSON
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void doImport(file)
                }}
              />
              <button className="btn btn-sm" onClick={exportIcs}>
                <Download size={13} /> Export .ics
              </button>
              <button className="btn btn-sm" onClick={() => icsRef.current?.click()} disabled={icsBusy}>
                <Upload size={13} /> {icsBusy ? 'Importing…' : 'Import .ics'}
              </button>
              <input
                ref={icsRef}
                type="file"
                accept="text/calendar,.ics"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void importIcs(file)
                }}
              />
              <button
                className={`btn btn-sm ${confirm === 'clear' ? 'btn-danger' : ''}`}
                onClick={() => {
                  if (confirm === 'clear') {
                    clearCalendarData()
                    setConfirm(null)
                  } else setConfirm('clear')
                }}
              >
                <Trash2 size={13} />
                {confirm === 'clear' ? 'Confirm clear' : 'Clear events'}
              </button>
            </div>
            <p className="settings-note">
              JSON backups exclude your API key. .ics works with Google Calendar, Apple Calendar, Outlook and Fantastical.
              Clearing events keeps your calendars and settings in place.
            </p>

            <PaperImport />
          </section>
        </div>

        <div className="settings-footer">
          <span style={{ fontSize: 10, color: 'var(--text-3)' }}>
            <Check size={11} style={{ verticalAlign: '-2px', color: 'var(--accent)' }} /> Saved automatically
          </span>
          <span style={{ flex: 1 }} />
          <button className="btn btn-primary btn-sm" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

function CalendarRow({
  calendar,
  canDelete,
  onUpdate,
  onDelete,
}: {
  calendar: Calendar
  canDelete: boolean
  onUpdate: (patch: Partial<Omit<Calendar, 'id'>>) => void
  onDelete: () => void
}) {
  const [name, setName] = useState(calendar.name)
  const [hex, setHex] = useState(calendar.color)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    setName(calendar.name)
    setHex(calendar.color)
  }, [calendar.name, calendar.color])

  const applyHex = (value: string) => {
    setHex(value)
    if (/^#[0-9a-fA-F]{6}$/.test(value)) onUpdate({ color: value.toLowerCase() })
  }

  const applyName = () => {
    const trimmed = name.trim()
    if (trimmed && trimmed !== calendar.name) onUpdate({ name: trimmed })
    else setName(calendar.name)
  }

  return (
    <div className="calendar-edit-row">
      <label className="color-well" style={{ background: calendar.color }} title="Pick a color">
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#ec5b2b'}
          onChange={(e) => applyHex(e.target.value)}
          aria-label={`${calendar.name} color`}
        />
      </label>
      <input
        className="input cal-hex-input"
        value={hex}
        onChange={(e) => applyHex(e.target.value)}
        onBlur={() => {
          if (!/^#[0-9a-fA-F]{6}$/.test(hex)) setHex(calendar.color)
        }}
        aria-label={`${calendar.name} hex color`}
        spellCheck={false}
      />
      <input
        className="input cal-name-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={applyName}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            applyName()
            ;(e.target as HTMLInputElement).blur()
          }
        }}
        aria-label={`${calendar.name} name`}
      />
      <button
        className="icon-btn small"
        onClick={() => onUpdate({ visible: !calendar.visible })}
        title={calendar.visible ? 'Hide calendar' : 'Show calendar'}
        aria-label={calendar.visible ? 'Hide calendar' : 'Show calendar'}
      >
        {calendar.visible ? <Eye size={12} /> : <EyeOff size={12} />}
      </button>
      <button
        className={`icon-btn small${confirmDelete ? ' danger' : ''}`}
        onClick={() => {
          if (confirmDelete) {
            onDelete()
            setConfirmDelete(false)
          } else {
            setConfirmDelete(true)
          }
        }}
        onBlur={() => setConfirmDelete(false)}
        disabled={!canDelete}
        title={canDelete ? (confirmDelete ? 'Click again to delete' : 'Delete calendar') : 'Keep at least one calendar'}
        aria-label={confirmDelete ? 'Confirm calendar deletion' : 'Delete calendar'}
      >
        <Trash2 size={12} />
      </button>
    </div>
  )
}

function viscous(key: string): string {
  return key.trim() ? 'var(--accent)' : 'var(--text-3)'
}
