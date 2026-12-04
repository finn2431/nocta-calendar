import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addDays, addMinutes, addMonths, endOfDay, format, parseISO, startOfDay } from 'date-fns'
import { CalendarCog, CalendarPlus, Check, Copy, Eye, EyeOff, Mic, Trash2, X } from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { useDictation } from '../lib/speech'
import { transcribeAudio } from '../lib/ai'
import { fromDateTimeInput, toDateInput, toTimeInput } from '../lib/date'
import { reminderLabel } from '../lib/reminders'
import type { RecurrenceFreq } from '../types'

const REMINDER_PRESETS = [0, 5, 10, 30, 60, 120, 1440]

function defaultStart(): Date {
  const d = new Date()
  d.setSeconds(0, 0)
  const m = d.getMinutes()
  d.setMinutes(m < 30 ? 30 : 60)
  return d
}

export function EventModal() {
  const {
    ui,
    events,
    calendars,
    settings,
    createEvent,
    updateEvent,
    deleteEvent,
    closeEditor,
    toast,
    ignored,
    toggleIgnored,
  } = useStore()
  const editor = ui.editor
  const existing = editor?.eventId ? events.find((e) => e.id === editor.eventId) : undefined
  const draft = editor?.draft || {}

  const initial = useMemo(() => {
    if (existing) {
      const allDayEnd = existing.allDay ? addDays(parseISO(existing.end), -1) : parseISO(existing.end)
      return {
        title: existing.title,
        allDay: existing.allDay,
        start: parseISO(existing.start),
        end: allDayEnd < parseISO(existing.start) ? parseISO(existing.start) : allDayEnd,
        calendarId: existing.calendarId,
        location: existing.location || '',
        notes: existing.notes || '',
        freq: (existing.recurrence?.freq || 'none') as RecurrenceFreq | 'none',
        until: existing.recurrence?.until ? format(parseISO(existing.recurrence.until), 'yyyy-MM-dd') : '',
        reminders: existing.reminders ?? [settings.reminderMinutes],
      }
    }
    const start = draft.start ? parseISO(draft.start) : defaultStart()
    const end = draft.end ? parseISO(draft.end) : addMinutes(start, 60)
    return {
      title: draft.title || '',
      allDay: Boolean(draft.allDay),
      start,
      end,
      calendarId: draft.calendarId || calendars[0]?.id || '',
      location: draft.location || '',
      notes: draft.notes || '',
      freq: (draft.recurrence?.freq || 'none') as RecurrenceFreq | 'none',
      until: draft.recurrence?.until ? format(parseISO(draft.recurrence.until), 'yyyy-MM-dd') : '',
      reminders: draft.reminders ?? [settings.reminderMinutes],
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [title, setTitle] = useState(initial.title)
  const [allDay, setAllDay] = useState(initial.allDay)
  const [startDate, setStartDate] = useState(toDateInput(initial.start))
  const [startTime, setStartTime] = useState(toTimeInput(initial.start))
  const [endDate, setEndDate] = useState(toDateInput(initial.end))
  const [endTime, setEndTime] = useState(toTimeInput(initial.end))
  const [calendarId, setCalendarId] = useState(initial.calendarId)
  const [location, setLocation] = useState(initial.location)
  const [notes, setNotes] = useState(initial.notes)
  const [freq, setFreq] = useState<RecurrenceFreq | 'none'>(initial.freq)
  const [until, setUntil] = useState(initial.until)
  const [reminders, setReminders] = useState<number[]>(initial.reminders)
  const [customReminder, setCustomReminder] = useState('')
  const [done, setDone] = useState(Boolean(existing?.done))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [voiceBase, setVoiceBase] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)

  const transcribe = useCallback(
    (blob: Blob) => transcribeAudio(settings.ai, blob, 'event.webm'),
    [settings.ai],
  )
  const dictation = useDictation({
    lang: settings.ai.language,
    transcribe,
    forceCloud: settings.ai.sttEngine === 'cloud',
    keyboard: settings.ai.sttEngine === 'keyboard',
  })

  useEffect(() => {
    if (dictation.transcript) setTitle(`${voiceBase}${dictation.transcript}`)
  }, [dictation.transcript, voiceBase])

  // Opening an existing event must not pop the on-screen keyboard. Only a new
  // event on a desktop gets the caret; on touch devices the user taps a field.
  useEffect(() => {
    if (existing) return
    const finePointer =
      typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches
    if (finePointer) titleRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!editor) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeEditor()
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        save()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })

  if (!editor) return null

  function addCustomReminder() {
    const minutes = Math.max(0, Math.round(Number(customReminder)))
    if (!Number.isFinite(minutes) || customReminder.trim() === '') return
    setReminders((prev) => Array.from(new Set([...prev, minutes])))
    setCustomReminder('')
  }

  function save() {
    if (!title.trim()) {
      toast('Give your event a title first', 'info')
      return
    }
    let start: Date
    let end: Date
    if (allDay) {
      start = startOfDay(fromDateTimeInput(startDate, '00:00'))
      const endBase = endDate && endDate >= startDate ? endDate : startDate
      end = addDays(startOfDay(fromDateTimeInput(endBase, '00:00')), 1)
    } else {
      start = fromDateTimeInput(startDate, startTime)
      end = fromDateTimeInput(endDate || startDate, endTime)
      if (end <= start) end = startDate === endDate ? addMinutes(start, 60) : addDays(end, 1)
    }
    const recurrence =
      freq === 'none'
        ? undefined
        : {
            freq,
            interval: 1,
            until: until ? endOfDay(fromDateTimeInput(until, '12:00')).toISOString() : undefined,
          }
    const payload = {
      title: title.trim(),
      start: start.toISOString(),
      end: end.toISOString(),
      allDay,
      calendarId,
      location: location.trim() || undefined,
      notes: notes.trim() || undefined,
      reminders: Array.from(new Set(reminders)).sort((a, b) => b - a),
      recurrence,
      done,
    }
    if (existing) {
      updateEvent(existing.id, payload)
      toast('Event updated')
    } else {
      createEvent(payload)
      toast('Event added')
    }
    closeEditor()
  }

  const toggleDictation = () => {
    if (dictation.listening) {
      dictation.stop()
    } else {
      setVoiceBase(title ? `${title.trim()} ` : '')
      dictation.reset()
      void dictation.start()
    }
  }

  const remove = () => {
    if (!existing) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    deleteEvent(existing.id)
    toast('Event deleted', 'info')
    closeEditor()
  }

  const duplicate = () => {
    if (!existing) return
    createEvent({
      title: `${existing.title} (copy)`,
      start: addDays(parseISO(existing.start), 1).toISOString(),
      end: addDays(parseISO(existing.end), 1).toISOString(),
      allDay: existing.allDay,
      calendarId: existing.calendarId,
      location: existing.location,
      notes: existing.notes,
      recurrence: existing.recurrence,
      reminders: existing.reminders,
      source: 'local',
    })
    toast('Event duplicated to the next day')
    closeEditor()
  }

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && closeEditor()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={existing ? 'Edit event' : 'New event'}>
        <div className="modal-head">
          <span style={{ color: 'var(--text-3)', display: 'grid', placeItems: 'center' }}>
            {existing ? <CalendarCog size={16} /> : <CalendarPlus size={16} />}
          </span>
          <div style={{ flex: 1 }}>
            <h2>{existing ? 'Edit event' : 'New event'}</h2>
            <p className="modal-sub">
              {existing ? 'Changes apply to the whole series if repeating.' : 'Everything is stored locally in your browser.'}
            </p>
          </div>
          <button className="icon-btn" onClick={closeEditor} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="event-title-row">
          <input
            ref={titleRef}
            className="event-title-input"
            placeholder="Event title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            enterKeyHint="done"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                save()
              }
            }}
          />
          <button
            className={`mic-inline${dictation.listening ? ' listening' : ''}`}
            onClick={toggleDictation}
            aria-label={dictation.listening ? 'Stop dictation' : 'Dictate event title'}
            title="Dictate title"
            type="button"
          >
            <Mic size={14} />
          </button>
        </div>

        <div className="modal-body">
          {(dictation.error || dictation.interim) && (
            <div
              style={{
                fontSize: 10.5,
                color: dictation.error ? 'var(--danger)' : 'var(--accent)',
                marginBottom: 10,
                lineHeight: 1.4,
              }}
            >
              {dictation.error || dictation.interim}
            </div>
          )}

          <div className="field-row">
            <div className="field">
              <label>Starts</label>
              <div className="datetime-row">
                <input
                  type="date"
                  className="input"
                  value={startDate}
                  onChange={(e) => {
                    const next = e.target.value
                    setStartDate(next)
                    if (endDate < next) setEndDate(next)
                  }}
                />
                {!allDay && (
                  <input
                    type="time"
                    className="input"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                )}
              </div>
            </div>
            <div className="field">
              <label>Ends</label>
              <div className="datetime-row">
                <input
                  type="date"
                  className="input"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
                {!allDay && (
                  <input
                    type="time"
                    className="input"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="field">
            <div className="switch-row">
              <button
                type="button"
                className={`switch${allDay ? ' on' : ''}`}
                onClick={() => setAllDay((v) => !v)}
                aria-pressed={allDay}
                aria-label="All day event"
              />
              <span className="switch-label">All day</span>
            </div>
          </div>

          <div className="field">
            <label>Calendar</label>
            <div className="cal-picker">
              {calendars.map((cal) => (
                <button
                  key={cal.id}
                  type="button"
                  className={`cal-option${calendarId === cal.id ? ' active' : ''}`}
                  style={{ ['--cal-color' as string]: cal.color }}
                  onClick={() => setCalendarId(cal.id)}
                >
                  <span className="dot" />
                  {cal.name}
                </button>
              ))}
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label>Repeat</label>
              <select
                className="select"
                value={freq}
                onChange={(e) => setFreq(e.target.value as RecurrenceFreq | 'none')}
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Every day</option>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month</option>
              </select>
            </div>
            <div className="field">
              <label>Repeat until</label>
              <input
                type="date"
                className="input"
                value={until}
                min={startDate}
                disabled={freq === 'none'}
                onChange={(e) => setUntil(e.target.value)}
                style={{ opacity: freq === 'none' ? 0.45 : 1 }}
              />
            </div>
          </div>

          <div className="field">
            <label>Location</label>
            <input
              className="input"
              placeholder="Add a place"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>


          <div className="field">
            <label>Reminders</label>
            <div className="reminder-chips">
              {REMINDER_PRESETS.map((minutes) => {
                const active = reminders.includes(minutes)
                return (
                  <button
                    key={minutes}
                    type="button"
                    className={`reminder-chip${active ? ' active' : ''}`}
                    aria-pressed={active}
                    onClick={() =>
                      setReminders((prev) =>
                        prev.includes(minutes) ? prev.filter((value) => value !== minutes) : [...prev, minutes],
                      )
                    }
                  >
                    {minutes === 0 ? 'At start' : reminderLabel(minutes)}
                  </button>
                )
              })}
            </div>
            <div className="reminder-custom">
              <input
                type="number"
                min={0}
                max={43200}
                className="input"
                placeholder="Custom minutes before"
                value={customReminder}
                onChange={(event) => setCustomReminder(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addCustomReminder()
                  }
                }}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={addCustomReminder}>
                Add
              </button>
            </div>
            <p className="settings-note">
              {reminders.length
                ? reminders
                    .slice()
                    .sort((a, b) => b - a)
                    .map((minutes) => reminderLabel(minutes))
                    .join(' · ')
                : 'No reminders for this event.'}
            </p>
          </div>

          <div className="field">
            <label>Notes</label>
            <textarea
              className="textarea"
              placeholder="Agenda, links, anything useful…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-foot">
          {existing && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => {
                toggleIgnored(existing.id)
                toast(
                  ignored.includes(existing.id) ? 'Event shown again' : 'Ignored for you',
                  'info',
                )
                closeEditor()
              }}
              title="Hide this event for yourself without changing it for others"
            >
              {ignored.includes(existing.id) ? <Eye size={13} /> : <EyeOff size={13} />}
              {ignored.includes(existing.id) ? 'Show' : 'Ignore'}
            </button>
          )}
          {existing && (
            <button
              className={`btn btn-sm ${done ? 'btn-done' : 'btn-ghost'}`}
              onClick={() => setDone((value) => !value)}
              title={done ? 'Reopen this event' : 'Mark this event as done'}
            >
              <Check size={13} />
              {done ? 'Done' : 'Mark done'}
            </button>
          )}
          {existing && (
            <button className="btn btn-sm btn-ghost" onClick={duplicate} title="Duplicate tomorrow">
              <Copy size={12} /> Duplicate
            </button>
          )}
          {existing && (
            <button className={`btn btn-sm ${confirmDelete ? 'btn-danger' : 'btn-ghost'}`} onClick={remove}>
              {confirmDelete ? <Check size={13} /> : <Trash2 size={13} />}
              {confirmDelete ? 'Confirm delete' : 'Delete'}
            </button>
          )}
          <span className="spacer" />
          <button className="btn btn-ghost" onClick={closeEditor}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save}>
            {existing ? 'Save changes' : 'Create event'}
          </button>
        </div>
      </div>
    </div>
  )
}
