import { useMemo, useState } from 'react'
import { Check, ClipboardCopy, ImageUp, Upload } from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { PAPER_IMPORT_PROMPT, parsePaperCalendar, type ParsedPaper } from '../lib/paperImport'

export function PaperImport() {
  const { calendars, events, addCalendar, createEvent, toast } = useStore()
  const [json, setJson] = useState('')
  const [parsed, setParsed] = useState<ParsedPaper | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [copied, setCopied] = useState(false)

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    parsed?.events.forEach((event) => {
      const key = event.calendar.toLowerCase()
      map.set(key, (map.get(key) || 0) + 1)
    })
    return map
  }, [parsed])

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(PAPER_IMPORT_PROMPT)
      setCopied(true)
      toast('Prompt copied — attach your calendar photo in Gemini', 'success')
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      toast('Could not copy. Select the prompt text and copy it manually.', 'error')
    }
  }

  const check = () => {
    setError(null)
    setWarnings([])
    setParsed(null)
    try {
      const result = parsePaperCalendar(json)
      setParsed(result)
      setWarnings(result.warnings)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const importAll = () => {
    setError(null)
    let result = parsed
    if (!result) {
      try {
        result = parsePaperCalendar(json)
        setParsed(result)
      } catch (err) {
        setError((err as Error).message)
        return
      }
    }

    const ids = new Map<string, string>()
    calendars.forEach((calendar) => ids.set(calendar.name.trim().toLowerCase(), calendar.id))
    let newCalendars = 0
    result.calendars.forEach((calendar) => {
      const key = calendar.name.trim().toLowerCase()
      if (ids.has(key)) return
      const created = addCalendar(calendar.name, calendar.color)
      ids.set(key, created.id)
      newCalendars += 1
    })

    const fallback = calendars[0]?.id || Array.from(ids.values())[0]
    const known = new Set(events.map((event) => `${event.calendarId}|${event.start}|${event.title.toLowerCase()}`))
    let imported = 0
    let skipped = 0
    result.events.forEach((event) => {
      const calendarId = ids.get(event.calendar.trim().toLowerCase()) || fallback
      if (!calendarId) return
      const key = `${calendarId}|${event.start.toISOString()}|${event.title.toLowerCase()}`
      if (known.has(key)) {
        skipped += 1
        return
      }
      known.add(key)
      createEvent({
        title: event.title,
        start: event.start,
        end: event.end,
        allDay: event.allDay,
        calendarId,
        location: event.location,
        notes: event.notes,
      })
      imported += 1
    })

    const calendarCount = new Set(
      result.events.map((event) => ids.get(event.calendar.trim().toLowerCase())),
    ).size
    toast(
      `Imported ${imported} events into ${calendarCount} calendar${calendarCount === 1 ? '' : 's'}${
        newCalendars ? ` · ${newCalendars} new` : ''
      }${skipped ? ` · ${skipped} already there` : ''}`,
      'success',
    )
    setJson('')
    setParsed(null)
    setWarnings([])
  }

  return (
    <div className="paper-import">
      <div className="paper-head">
        <div>
          <h4>
            <ImageUp size={13} />
            Import from a photo
          </h4>
          <p>
            Photograph a paper calendar, attach the photo plus this prompt in Gemini, then paste the JSON.
            Several people on one page become separate calendars.
          </p>
        </div>
        <a
          className="btn btn-ghost btn-sm"
          href="https://gemini.google.com/app"
          target="_blank"
          rel="noreferrer"
        >
          Gemini ↗
        </a>
      </div>

      <div className="paper-prompt">
        <pre>{PAPER_IMPORT_PROMPT}</pre>
        <button className="paper-copy" onClick={() => void copyPrompt()}>
          {copied ? <Check size={12} /> : <ClipboardCopy size={12} />}
          {copied ? 'Copied' : 'Copy prompt'}
        </button>
      </div>

      <textarea
        className="school-json paper-json"
        value={json}
        onChange={(event) => {
          setJson(event.target.value)
          setParsed(null)
          setError(null)
        }}
        placeholder={'{"calendars":[{"name":"Family"}],"events":[{"calendar":"Family","title":"Dentist","date":"2026-03-04","start":"09:00"}]}'}
        spellCheck={false}
        rows={6}
      />

      {error && <div className="school-alert error">{error}</div>}
      {warnings.length > 0 && (
        <div className="school-alert warn">
          {warnings.length} entries skipped: {warnings.slice(0, 3).join(' ')}
        </div>
      )}

      {parsed && (
        <div className="paper-preview">
          <div className="paper-chips">
            {parsed.calendars.map((calendar) => (
              <span
                key={calendar.name}
                className="paper-chip"
                style={{ ['--chip-color' as string]: calendar.color || 'var(--accent)' }}
              >
                {calendar.name}
                <em>{counts.get(calendar.name.toLowerCase()) || 0}</em>
              </span>
            ))}
          </div>
          <div className="paper-list">
            {parsed.events.slice(0, 5).map((event, index) => (
              <div key={`${event.title}-${index}`} className="paper-row">
                <span className="paper-row-date">
                  {event.start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
                <span className="paper-row-time">
                  {event.allDay
                    ? 'All day'
                    : event.start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span className="paper-row-title">{event.title}</span>
                <span className="paper-row-cal">{event.calendar}</span>
              </div>
            ))}
            {parsed.events.length > 5 && (
              <div className="paper-more">+{parsed.events.length - 5} more</div>
            )}
          </div>
        </div>
      )}

      <div className="paper-actions">
        <button className="btn btn-sm" onClick={check} disabled={!json.trim()}>
          Check JSON
        </button>
        <button className="btn btn-primary btn-sm" onClick={importAll} disabled={!json.trim()}>
          <Upload size={13} />
          {parsed ? `Import ${parsed.events.length} events` : 'Import'}
        </button>
      </div>
    </div>
  )
}
