import { useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import {
  CalendarClock,
  Check,
  ClipboardCopy,
  GraduationCap,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import {
  DAY_LABELS,
  TIMETABLE_JSON_PROMPT,
  currentLesson,
  lessonsOnDay,
  nextLesson,
  parseTimetable,
  subjectColor,
} from '../lib/school'
import type { CalEvent } from '../types'

function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7
}

function homeworkLabel(ev: CalEvent): { subject: string; task: string; due?: string; assigned?: string } {
  const meta = ev.homework
  return {
    subject: meta?.subject || 'Homework',
    task: meta?.task || ev.title,
    due: meta?.dueAt,
    assigned: meta?.assigned,
  }
}

export function SchoolView() {
  const {
    school,
    events,
    settings,
    importTimetable,
    completeHomework,
    toast,
    askAI,
    setSettingsOpen,
  } = useStore()

  const lessons = school.timetable
  const [json, setJson] = useState('')
  const [importOpen, setImportOpen] = useState(lessons.length === 0)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [copied, setCopied] = useState(false)

  const now = new Date()
  const todayIndex = weekdayIndex(now)
  const active = currentLesson(lessons, now)
  const upcoming = nextLesson(lessons, now)

  const homework = useMemo(
    () =>
      events
        .filter((ev) => ev.homework)
        .sort((a, b) => (a.homework?.assigned || '').localeCompare(b.homework?.assigned || '')),
    [events],
  )
  const openHomework = homework.filter((ev) => !ev.homework?.done)
  const doneHomework = homework.filter((ev) => ev.homework?.done)

  const days = useMemo(() => {
    const used = new Set(lessons.map((lesson) => lesson.day))
    const base = [0, 1, 2, 3, 4].filter((day) => used.has(day) || lessons.length === 0)
    for (const day of [5, 6]) if (used.has(day)) base.push(day)
    return base.sort((a, b) => a - b)
  }, [lessons])

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(TIMETABLE_JSON_PROMPT)
      setCopied(true)
      toast('Import prompt copied — paste it into Gemini with your timetable photo', 'success')
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      toast('Could not copy. Select the prompt text and copy it manually.', 'error')
    }
  }

  const importJson = () => {
    setError(null)
    setWarnings([])
    try {
      const parsed = parseTimetable(json)
      importTimetable(parsed.lessons)
      setWarnings(parsed.warnings)
      setImportOpen(false)
      setJson('')
      toast(`Timetable imported · ${parsed.lessons.length} lessons`, 'success')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const removeTimetable = () => {
    if (!window.confirm('Remove the timetable and all school lesson events? Homework stays.')) return
    importTimetable([])
    setImportOpen(true)
    toast('Timetable removed', 'info')
  }

  return (
    <div className="school-view">
      <header className="school-head">
        <div className="school-heading">
          <span className="school-mark">
            <GraduationCap size={18} />
          </span>
          <div>
            <h1 className="school-title">School</h1>
            <p className="school-sub">
              {active
                ? `Now: ${active.lesson.subject} · until ${active.lesson.end}`
                : upcoming
                  ? `Next: ${upcoming.lesson.subject} · ${format(upcoming.start, 'EEE HH:mm')}`
                  : lessons.length
                    ? 'No upcoming lesson in the next three weeks'
                    : 'Import your timetable to get started'}
            </p>
          </div>
        </div>
        <div className="school-actions">
          <button className="btn btn-ghost btn-sm" onClick={() => void copyPrompt()}>
            {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
            {copied ? 'Copied' : 'Copy prompt'}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setImportOpen((value) => !value)}>
            <Upload size={14} />
            {lessons.length ? 'Re-import' : 'Import timetable'}
          </button>
        </div>
      </header>

      {importOpen && (
        <section className="school-card school-import">
          <div className="school-import-head">
            <div>
              <h2>Bring your timetable in</h2>
              <p>Copy the prompt, attach a photo of your timetable in Gemini, then paste the JSON it returns.</p>
            </div>
            <a
              className="btn btn-ghost btn-sm"
              href="https://gemini.google.com/app"
              target="_blank"
              rel="noreferrer"
            >
              Open Gemini ↗
            </a>
          </div>

          <ol className="school-steps">
            <li>
              <span className="school-step-num">1</span>
              <span>Copy the prompt below.</span>
            </li>
            <li>
              <span className="school-step-num">2</span>
              <span>Paste it into Gemini together with your timetable photo.</span>
            </li>
            <li>
              <span className="school-step-num">3</span>
              <span>Paste the JSON answer into the box and import.</span>
            </li>
          </ol>

          <div className="school-prompt-wrap">
            <pre className="school-prompt">{TIMETABLE_JSON_PROMPT}</pre>
            <button className="school-prompt-copy" onClick={() => void copyPrompt()}>
              {copied ? <Check size={13} /> : <ClipboardCopy size={13} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <textarea
            className="school-json"
            value={json}
            onChange={(event) => setJson(event.target.value)}
            placeholder={'{"lessons":[{"subject":"English","day":"Monday","start":"08:00","end":"08:45"}]}'}
            spellCheck={false}
            rows={7}
          />

          {error && <div className="school-alert error">{error}</div>}
          {warnings.length > 0 && (
            <div className="school-alert warn">
              {warnings.length} entries were skipped: {warnings.slice(0, 3).join(' ')}
            </div>
          )}

          <div className="school-import-foot">
            <button className="btn btn-primary btn-sm" onClick={importJson} disabled={!json.trim()}>
              <Upload size={14} />
              Import timetable
            </button>
            {lessons.length > 0 && (
              <button className="btn btn-ghost btn-sm danger-text" onClick={removeTimetable}>
                <Trash2 size={13} />
                Remove timetable
              </button>
            )}
            <span className="school-import-hint">Nothing leaves this device except the JSON you paste.</span>
          </div>
        </section>
      )}

      {lessons.length === 0 && !importOpen && (
        <section className="school-card school-empty-state">
          <GraduationCap size={22} />
          <h2>No timetable yet</h2>
          <p>Import your plan once. After that you can say “add homework in English p.44”.</p>
          <button className="btn btn-primary btn-sm" onClick={() => setImportOpen(true)}>
            Import timetable
          </button>
        </section>
      )}

      {lessons.length > 0 && (
        <div className="school-columns">
          <div className="school-main">
          <section className="school-card school-week">
            <div className="school-card-head">
              <span>Week</span>
              <span className="school-card-meta">
                {lessons.length} lessons · {school.importedAt ? `imported ${format(parseISO(school.importedAt), 'MMM d')}` : 'timetable'}
              </span>
            </div>
            <div className="school-days" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
              {days.map((day) => {
                const dayDate = new Date(now)
                dayDate.setDate(now.getDate() + ((day - todayIndex + 7) % 7))
                const dayLessons = lessonsOnDay(lessons, day)
                return (
                  <div
                    key={day}
                    className={`school-day${day === todayIndex ? ' today' : ''}`}
                  >
                    <div className="school-day-head">
                      <span>{DAY_LABELS[day].slice(0, 3)}</span>
                      <span className="school-day-date">{format(dayDate, 'd')}</span>
                    </div>
                    <div className="school-day-body">
                      {dayLessons.length === 0 && <div className="school-day-empty">—</div>}
                      {dayLessons.map((lesson) => {
                        const isNow =
                          day === todayIndex &&
                          active?.lesson.id === lesson.id
                        return (
                          <div
                            key={lesson.id}
                            className={`school-lesson${isNow ? ' now' : ''}`}
                            style={{ ['--subject-color' as string]: subjectColor(lesson.subject) }}
                          >
                            <span className="school-lesson-time">
                              {lesson.start}–{lesson.end}
                            </span>
                            <span className="school-lesson-subject">{lesson.subject}</span>
                            {(lesson.room || lesson.teacher) && (
                              <span className="school-lesson-meta">
                                {[lesson.room, lesson.teacher].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="school-card school-quick">
            <div className="school-card-head">
              <span>
                <Sparkles size={12} /> Quick actions
              </span>
            </div>
            <div className="school-quick-grid">
              <button onClick={() => askAI('add homework ')}>Add homework</button>
              <button onClick={() => askAI('What homework is due this week?')}>Due this week</button>
              <button onClick={() => askAI('Mark my English homework as done')}>Mark done</button>
            </div>
            <p className="school-quick-note">
              Homework is filed on the day you get it and mirrored into the next lesson of that subject. Say the
              subject, or let Nocta infer it from your timetable.
            </p>
          </section>
          </div>

          <aside className="school-side">
            <section className="school-card">
              <div className="school-card-head">
                <span>Homework</span>
                <span className="school-card-meta">{openHomework.length} open</span>
              </div>
              {openHomework.length === 0 ? (
                <div className="school-empty-line">Nothing open. Enjoy it.</div>
              ) : (
                <div className="hw-list">
                  {openHomework.map((ev) => {
                    const info = homeworkLabel(ev)
                    return (
                      <div className="hw-item" key={ev.id}>
                        <button
                          className="hw-check"
                          aria-label={`Mark ${info.subject} homework as done`}
                          onClick={() => {
                            if (completeHomework(ev.id)) toast(`${info.subject} homework done`, 'success')
                          }}
                        >
                          <Check size={11} strokeWidth={3} />
                        </button>
                        <div className="hw-body">
                          <span className="hw-subject" style={{ color: subjectColor(info.subject) }}>
                            {info.subject}
                          </span>
                          <span className="hw-task">{info.task}</span>
                          <span className="hw-meta">
                            {info.assigned ? `given ${format(parseISO(info.assigned), 'EEE, MMM d')}` : ''}
                            {info.due ? ` · due ${format(parseISO(info.due), 'EEE HH:mm')}` : ''}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {doneHomework.length > 0 && (
              <section className="school-card">
                <div className="school-card-head">
                  <span>Done</span>
                  <span className="school-card-meta">{doneHomework.length}</span>
                </div>
                <div className="hw-list done">
                  {doneHomework.slice(-6).reverse().map((ev) => {
                    const info = homeworkLabel(ev)
                    return (
                      <div className="hw-item done" key={ev.id}>
                        <span className="hw-check done">
                          <Check size={11} strokeWidth={3} />
                        </span>
                        <div className="hw-body">
                          <span className="hw-subject">{info.subject}</span>
                          <span className="hw-task">{info.task}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            <section className="school-card school-tips">
              <div className="school-card-head">
                <span>
                  <Sparkles size={12} /> Ask Nocta
                </span>
              </div>
              <p>
                Say <em>“add homework in English p.44 read and summarize”</em>. Without a subject, Nocta uses the
                lesson you are in or the next one.
              </p>
              <div className="school-tip-actions">
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => askAI('What homework is still open?')}
                >
                  What’s open?
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => askAI('What is my next lesson?')}
                >
                  Next lesson
                </button>
                {!settings.schoolMode && (
                  <button className="btn btn-ghost btn-sm" onClick={() => setSettingsOpen(true)}>
                    Settings
                  </button>
                )}
              </div>
            </section>

            <section className="school-card school-next">
              <div className="school-card-head">
                <span>
                  <CalendarClock size={12} /> Up next
                </span>
              </div>
              {upcoming ? (
                <div className="school-next-body">
                  <span className="school-next-subject" style={{ color: subjectColor(upcoming.lesson.subject) }}>
                    {upcoming.lesson.subject}
                  </span>
                  <span className="school-next-time">
                    {format(upcoming.start, 'EEEE')} · {upcoming.lesson.start}–{upcoming.lesson.end}
                  </span>
                  {upcoming.lesson.room && <span className="school-next-time">{upcoming.lesson.room}</span>}
                </div>
              ) : (
                <div className="school-empty-line">Nothing in the next three weeks.</div>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  )
}
