import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ChevronRight,
  CircleAlert,
  Copy,
  Download,
  FileText,
  Loader2,
  MessageSquare,
  Mic,
  Search,
  Settings2,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { AI_TOOLS, buildSystemPrompt, describeTool, executeTool } from '../lib/aiTools'
import { chatCompletion, transcribeAudio, type AIMessage } from '../lib/ai'
import { useDictation } from '../lib/speech'
import { AI_PRESETS } from '../lib/config'
import { uid } from '../lib/initial'
import type { ChatMessage, ChatToolCall } from '../types'

const SUGGESTIONS = [
  { icon: MessageSquare, text: 'Plan my week with focus blocks' },
  { icon: Search, text: "What's on my schedule tomorrow?" },
  { icon: Square, text: 'Find two hours for deep work this week' },
  { icon: ChevronRight, text: 'Move my Friday afternoon calls to Monday' },
]

function isoTime(value?: string): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function safeParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}') as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function toolDetail(name: string, result: Record<string, unknown>): string | undefined {
  const value = result as Record<string, any>
  if (value?.error) return `failed: ${value.error}`
  switch (name) {
    case 'delete_event':
      return value?.deleted ? `deleted “${value.deleted.title}”` : undefined
    case 'create_event':
      return value?.created ? `created “${value.created.title}”` : undefined
    case 'update_event':
      return value?.updated ? `updated “${value.updated.title}”` : undefined
    case 'add_homework':
      return value?.homework ? `${value.homework.subject}: ${value.homework.task}` : undefined
    case 'complete_homework':
      return value?.completed ? `done “${value.completed.task}”` : undefined
    case 'complete_event':
      return value?.event ? `${value.event.done ? 'done' : 'reopened'} “${value.event.title}”` : undefined
    case 'delete_calendar':
      return value?.deleted ? `deleted calendar “${value.deleted}”` : undefined
    case 'create_calendar':
      return value?.created ? `created calendar “${value.created.name}”` : undefined
    case 'update_calendar':
      return value?.updated ? `updated calendar “${value.updated.name}”` : undefined
    default:
      return undefined
  }
}

function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  )
}

export function AIChat() {
  const {
    ui,
    setAiOpen,
    setAIPrompt,
    setSettingsOpen,
    settings,
    cursor,
    view,
    readState,
    createEvent,
    updateEvent,
    deleteEvent,
    addCalendar,
    updateCalendar,
    deleteCalendar,
    setView,
    setCursor,
    toast,
  } = useStore()

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [voiceBase, setVoiceBase] = useState('')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [showTranscript, setShowTranscript] = useState(false)
  const [copied, setCopied] = useState(false)
  const [voiceProcessing, setVoiceProcessing] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const sessionRef = useRef(`ses_${crypto.randomUUID().replace(/-/g, '')}`)
  const autoCloseRef = useRef<number | null>(null)
  const handsFreeRef = useRef(false)
  const startDictationRef = useRef<() => void>(() => {})
  const sendRef = useRef<(text?: string) => Promise<void>>(async () => {})
  const heldVoiceRef = useRef(false)
  const transcriptRef = useRef('')
  const dictationErrorRef = useRef<string | null>(null)
  const voicePollRef = useRef<number | null>(null)

  const open = ui.aiOpen
  const keyboardVoice = settings.ai.sttEngine === 'keyboard'

  const cancelAutoClose = () => {
    if (autoCloseRef.current) {
      window.clearTimeout(autoCloseRef.current)
      autoCloseRef.current = null
    }
  }

  /** After an answer the bar closes itself; holding or typing cancels this. */
  const scheduleAutoClose = () => {
    cancelAutoClose()
    autoCloseRef.current = window.setTimeout(() => {
      autoCloseRef.current = null
      if (!heldVoiceRef.current) setAiOpen(false)
    }, 3000)
  }
  const configured = Boolean(settings.ai.apiKey.trim() && settings.ai.baseUrl.trim() && settings.ai.model.trim())

  const transcribe = useCallback(
    (blob: Blob) => transcribeAudio(settings.ai, blob, 'dictation.webm'),
    [settings.ai],
  )
  const dictation = useDictation({
    lang: settings.ai.language,
    transcribe,
    forceCloud: settings.ai.sttEngine === 'cloud',
    keyboard: settings.ai.sttEngine === 'keyboard',
  })

  useEffect(() => {
    if (dictation.transcript) setInput(`${voiceBase}${dictation.transcript}`)
    transcriptRef.current = dictation.transcript
    dictationErrorRef.current = dictation.error
  }, [dictation.transcript, voiceBase, dictation.error])

  // Press-and-hold on the Ask Nocta button opens the bar in voice mode.
  useEffect(() => {
    if (!open) {
      if (heldVoiceRef.current) {
        heldVoiceRef.current = false
        dictation.stop()
      }
      return
    }

    if (ui.aiVoiceHolding) {
      if (!heldVoiceRef.current) {
        heldVoiceRef.current = true
        cancelAutoClose()
        setVoiceOpen(false)
        setShowTranscript(false)
        setInput('')
        setVoiceBase('')
        transcriptRef.current = ''
        if (keyboardVoice) {
          // Hex / Superwhisper dictate through the keyboard, so just focus the
          // field and let the system keyboard insert the text.
          window.setTimeout(() => inputRef.current?.focus(), 120)
        } else {
          dictation.reset()
          void dictation.start()
        }
      }
      return
    }

    if (heldVoiceRef.current) {
      heldVoiceRef.current = false
      if (keyboardVoice) {
        window.setTimeout(() => inputRef.current?.focus(), 60)
        return
      }
      dictation.stop()
      setVoiceProcessing(true)
      const startedAt = Date.now()
      let lastText = ''
      const timer = window.setInterval(() => {
        if (dictationErrorRef.current) {
          if (voicePollRef.current) window.clearInterval(voicePollRef.current)
          voicePollRef.current = null
          setVoiceProcessing(false)
          return
        }
        const text = transcriptRef.current.trim()
        if (
          text &&
          text === lastText &&
          Date.now() - startedAt > 500
        ) {
          if (voicePollRef.current) window.clearInterval(voicePollRef.current)
          voicePollRef.current = null
          setVoiceProcessing(false)
          setInput(text)
          if (configured) void send(text)
          return
        }
        lastText = text
        if (Date.now() - startedAt > 30000) {
          if (voicePollRef.current) window.clearInterval(voicePollRef.current)
          voicePollRef.current = null
          setVoiceProcessing(false)
        }
      }, 150)
      voicePollRef.current = timer
    }

    return () => {
      if (voicePollRef.current) {
        window.clearInterval(voicePollRef.current)
        voicePollRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.aiVoiceHolding, open, keyboardVoice])

  useEffect(() => {
    return () => {
      if (autoCloseRef.current) window.clearTimeout(autoCloseRef.current)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, busy, open])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !ui.editor && !ui.paletteOpen && !ui.settingsOpen && !ui.shortcutsOpen) {
        setAiOpen(false)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, ui.editor, ui.paletteOpen, ui.settingsOpen, ui.shortcutsOpen, setAiOpen])

  const patchMessage = (id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }

  async function send(rawText?: string) {
    const text = (rawText ?? input).trim()
    if (!text || busy) return
    if (!configured) {
      toast('Add your OpenCode Go API key to use the assistant', 'info')
      setSettingsOpen(true)
      return
    }
    if (dictation.listening) dictation.stop()

    cancelAutoClose()
    const now = new Date().toISOString()
    const userMessage: ChatMessage = { id: uid('msg'), role: 'user', content: text, at: now }
    const assistantId = uid('msg')
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      at: now,
    }
    const previous = messages
    setMessages([...previous, userMessage, assistantMessage])
    setInput('')
    setVoiceOpen(false)
    setBusy(true)

    const controller = new AbortController()
    abortRef.current = controller

    const state = readState()
    const system: AIMessage = {
      role: 'system',
      content: buildSystemPrompt(state, cursor, view),
    }
    const history: AIMessage[] = previous
      .filter((m) => m.content.trim() && !m.error)
      .slice(-14)
      .map((m) => ({ role: m.role, content: m.content }))
    const conversation: AIMessage[] = [
      system,
      ...history,
      { role: 'user', content: text },
    ]

    const runtime = {
      readState,
      createEvent,
      updateEvent,
      deleteEvent,
      addCalendar,
      updateCalendar,
      deleteCalendar,
      setView,
      setCursor,
      toast,
    }

    let answered = false
    const usedTools: Array<{ name: string; detail?: string }> = []
    try {
      let finalContent = ''
      for (let step = 0; step < 8; step++) {
        const response = await chatCompletion(
          settings.ai,
          conversation,
          AI_TOOLS,
          controller.signal,
          sessionRef.current,
        )
        if (response.toolCalls.length) {
          conversation.push({
            role: 'assistant',
            content: response.content || null,
            tool_calls: response.toolCalls,
          })
          const calls: ChatToolCall[] = response.toolCalls.map((tc) => ({
            id: tc.id,
            name: tc.function.name,
            args: safeParse(tc.function.arguments),
            status: 'running',
          }))
          patchMessage(assistantId, {
            content: response.content || '',
            toolCalls: calls.map((c) => ({ ...c })),
          })

          for (let i = 0; i < response.toolCalls.length; i++) {
            const toolCall = response.toolCalls[i]
            let result: Record<string, unknown>
            try {
              const sensitive =
                toolCall.function.name === 'delete_event' ||
                toolCall.function.name === 'delete_calendar' ||
                toolCall.function.name === 'update_event'
              if (sensitive) {
                const state = readState()
                const args = calls[i].args
                const target =
                  typeof args.title === 'string'
                    ? args.title
                    : typeof args.id === 'string'
                      ? state.events.find((event) => event.id === args.id)?.title ||
                        state.calendars.find((calendar) => calendar.id === args.id)?.name
                      : ''
                const description = describeTool(toolCall.function.name, args)
                const approved = window.confirm(
                  `Allow the AI to ${description.charAt(0).toLowerCase()}${description.slice(1)}${
                    target ? ` “${target}”` : ''
                  }?`,
                )
                if (!approved) {
                  result = { ok: false, error: 'The user declined this action.' }
                  usedTools.push({ name: toolCall.function.name, detail: 'declined by you' })
                  calls[i] = { ...calls[i], status: 'error', error: 'Declined' }
                  patchMessage(assistantId, { toolCalls: calls.map((c) => ({ ...c })) })
                  conversation.push({
                    role: 'tool',
                    tool_call_id: toolCall.id,
                    name: toolCall.function.name,
                    content: JSON.stringify(result),
                  })
                  continue
                }
              }
              result = executeTool(toolCall.function.name, calls[i].args, runtime)
              calls[i] = { ...calls[i], status: 'done', result }
              usedTools.push({
                name: toolCall.function.name,
                detail: toolDetail(toolCall.function.name, result),
              })
            } catch (error) {
              const message = (error as Error).message || 'Tool failed'
              result = { ok: false, error: message }
              calls[i] = { ...calls[i], status: 'error', error: message }
              usedTools.push({ name: toolCall.function.name, detail: `failed: ${message}` })
            }
            patchMessage(assistantId, { toolCalls: calls.map((c) => ({ ...c })) })
            conversation.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              name: toolCall.function.name,
              content: JSON.stringify(result),
            })
          }
          continue
        }

        finalContent = response.content.trim()
        break
      }

      if (!finalContent) {
        finalContent = 'Done — your calendar is up to date.'
      }
      patchMessage(assistantId, { content: finalContent })
      answered = true
      try {
        const raw = window.localStorage.getItem('nocta.ai.history')
        const list = raw ? (JSON.parse(raw) as Array<Record<string, unknown>>) : []
        list.unshift({
          at: new Date().toISOString(),
          prompt: text,
          answer: finalContent,
          tools: usedTools,
        })
        window.localStorage.setItem('nocta.ai.history', JSON.stringify(list.slice(0, 50)))
      } catch {
        // ignore storage errors
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        patchMessage(assistantId, { content: 'Stopped.' })
      } else {
        patchMessage(assistantId, {
          content: '',
          error: (error as Error).message || 'The assistant could not complete that request.',
        })
      }
    } finally {
      setBusy(false)
      abortRef.current = null
      if (answered) scheduleAutoClose()
    }
  }

  sendRef.current = send

  // Live Activity / deep link: start a hands-free dictation.
  useEffect(() => {
    const handler = () => {
      handsFreeRef.current = true
      setAiOpen(true)
      cancelAutoClose()
      setShowTranscript(false)
      setVoiceOpen(true)
      window.setTimeout(() => {
        if (keyboardVoice) {
          inputRef.current?.focus()
          return
        }
        dictation.reset()
        startDictationRef.current()
      }, 220)
    }
    window.addEventListener('nocta:listen', handler)
    return () => window.removeEventListener('nocta:listen', handler)
  }, [keyboardVoice, dictation.reset, setAiOpen])

  // Hands-free recording ends when the user taps the mic; send the transcript.
  useEffect(() => {
    if (!handsFreeRef.current || dictation.listening) return
    const text = dictation.transcript.trim()
    if (!text) return
    handsFreeRef.current = false
    setInput(text)
    void sendRef.current(text)
  }, [dictation.transcript, dictation.listening])

  useEffect(() => {
    if (!open) return
    if (ui.aiPrompt !== null) {
      const prompt = ui.aiPrompt
      setAIPrompt(null)
      if (prompt.trim()) {
        void send(prompt)
      } else {
        window.setTimeout(() => inputRef.current?.focus(), 80)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ui.aiPrompt])

  startDictationRef.current = () => void dictation.start()

  const toggleDictation = () => {
    cancelAutoClose()
    if (keyboardVoice) {
      setVoiceOpen(false)
      toast('Dictate with Hex or Superwhisper, then press Enter', 'info')
      window.setTimeout(() => inputRef.current?.focus(), 40)
      return
    }
    if (dictation.listening) {
      dictation.stop()
      return
    }
    setVoiceBase(input ? `${input.trimEnd()} ` : '')
    setVoiceOpen(true)
    setShowTranscript(false)
    dictation.reset()
    void dictation.start()
  }

  const clearChat = () => {
    abortRef.current?.abort()
    setMessages([])
    setBusy(false)
    setInput('')
    setVoiceOpen(false)
    setShowTranscript(false)
    sessionRef.current = `ses_${crypto.randomUUID().replace(/-/g, '')}`
    dictation.stop()
  }

  const transcriptText = [
    `Nocta session transcript — ${new Date().toLocaleString()}`,
    '',
    ...messages.map((message) => {
      const tools = message.toolCalls?.length
        ? `\n  tools: ${message.toolCalls.map((c) => `${c.name}(${c.status})`).join(', ')}`
        : ''
      return `[${isoTime(message.at)}] ${message.role.toUpperCase()}\n${message.content || message.error || ''}${tools}`
    }),
  ].join('\n\n')

  const copyTranscript = async () => {
    try {
      await navigator.clipboard.writeText(transcriptText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
      toast('Transcript copied', 'info')
    } catch {
      toast('Could not access the clipboard', 'error')
    }
  }

  const downloadTranscript = () => {
    const blob = new Blob([transcriptText], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `nocta-transcript-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`
    anchor.click()
    URL.revokeObjectURL(url)
    toast('Transcript downloaded')
  }

  if (!open) return null

  const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant')
  const hasResult = Boolean(
    lastAssistant &&
      (lastAssistant.content || lastAssistant.error || (lastAssistant.toolCalls && lastAssistant.toolCalls.length)),
  )
  const showResult = !showTranscript && (hasResult || busy)
  const effort =
    settings.ai.reasoningEffort === 'none'
      ? 'reasoning off'
      : `${settings.ai.reasoningEffort} reasoning`

  return (
    <>
      <div className="ai-command-scrim" onClick={() => setAiOpen(false)} />
      <div className="ai-command-root" role="dialog" aria-modal="true" aria-label="Nocta AI">
        <div className="ai-command-shell">
          <form
            className={`ai-command-bar${dictation.listening ? ' listening' : ''}`}
            onSubmit={(event) => {
              event.preventDefault()
              void send()
            }}
          >
            <span className="ai-command-mark" aria-hidden="true">
              <MessageSquare size={17} />
            </span>
            <input
              ref={inputRef}
              className="ai-command-input"
              value={input}
              onChange={(event) => {
                cancelAutoClose()
                setInput(event.target.value)
              }}
              placeholder={
                configured
                  ? keyboardVoice
                    ? 'Dictate with Hex or Superwhisper, then press Enter…'
                    : 'Ask Nocta to create, move or plan something…'
                  : 'Add an API key to start…'
              }
              aria-label="Ask Nocta"
              autoFocus
            />
            <button
              type="button"
              className={`ai-command-icon${dictation.listening ? ' listening' : ''}`}
              onClick={toggleDictation}
              aria-label={dictation.listening ? 'Stop dictation' : 'Start dictation'}
              title={keyboardVoice ? 'Use your keyboard (Hex/Superwhisper)' : 'Voice input'}
            >
              <Mic size={16} />
            </button>
            {busy ? (
              <button
                type="button"
                className="ai-command-send stop"
                onClick={() => abortRef.current?.abort()}
                aria-label="Stop"
                title="Stop"
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                className="ai-command-send"
                disabled={!input.trim() || !configured}
                aria-label="Send"
                title="Send"
              >
                <ArrowUp size={16} strokeWidth={2.2} />
              </button>
            )}
            <button
              type="button"
              className="ai-command-icon"
              onClick={() => setAiOpen(false)}
              aria-label="Close AI"
              title="Close"
            >
              <X size={17} />
            </button>
          </form>

          {(dictation.listening || voiceProcessing) && (
            <div className="voice-stage" aria-live="polite">
              <div className="voice-orb">
                <span className="voice-ring" />
                <span className="voice-ring delay" />
                <MessageSquare size={20} />
              </div>
              <div className="voice-wave" aria-hidden="true">
                {Array.from({ length: 32 }, (_, index) => (
                  <i
                    key={index}
                    style={{
                      height: `${8 + Math.abs(Math.sin(index * 1.45)) * 23}px`,
                      animationDelay: `${(index % 11) * 0.065}s`,
                    }}
                  />
                ))}
              </div>
              <div className={`voice-live${dictation.transcript || dictation.interim ? '' : ' empty'}`}>
                {dictation.error
                  ? dictation.error
                  : dictation.transcript ||
                    dictation.interim ||
                    (voiceProcessing ? 'Transcribing…' : 'Listening…')}
              </div>
              <div className="voice-hint">
                {voiceProcessing
                  ? 'processing your voice'
                  : ui.aiVoiceHolding
                    ? 'release to send · esc to close'
                    : 'tap the mic to stop'}
              </div>
            </div>
          )}

          {voiceOpen && !dictation.listening && (
            <div className="transcript-card ai-command-voice">
              <div className="transcript-card-head">
                {dictation.listening && <span className="dot-live" />}
                <span>voice transcript</span>
                <span className="lang">
                  {settings.ai.language}
                  {dictation.mode === 'recorder'
                    ? ' · recorded'
                    : dictation.nativeSupported
                      ? ' · native'
                      : ''}
                </span>
                <button
                  onClick={() => setVoiceOpen(false)}
                  aria-label="Close transcript"
                  style={{ color: '#777', display: 'grid', placeItems: 'center' }}
                >
                  <X size={10} />
                </button>
              </div>
              <div
                className={`transcript-card-body${dictation.transcript || dictation.interim ? '' : ' empty'}`}
              >
                {dictation.error ? (
                  <span style={{ color: 'var(--danger)' }}>{dictation.error}</span>
                ) : (
                  <>
                    {dictation.transcript ||
                      dictation.interim ||
                      (dictation.listening ? 'Listening…' : 'No speech captured. Try again.')}
                    {dictation.listening && <span className="transcript-caret" />}
                  </>
                )}
              </div>
              <div className="transcript-card-foot">
                <button
                  onClick={() => {
                    const next = `${voiceBase}${dictation.transcript || dictation.interim || ''}`.trim()
                    if (next) setInput(next)
                    setVoiceOpen(false)
                    window.setTimeout(() => inputRef.current?.focus(), 30)
                  }}
                >
                  use
                </button>
                <button
                  onClick={() => {
                    dictation.reset()
                    setInput(voiceBase)
                    setVoiceOpen(false)
                    if (dictation.listening) dictation.stop()
                  }}
                >
                  discard
                </button>
                <button
                  onClick={() => {
                    const text = `${voiceBase}${dictation.transcript || dictation.interim || ''}`.trim()
                    if (text) {
                      void navigator.clipboard.writeText(text)
                      toast('Voice transcript copied', 'info')
                    }
                  }}
                >
                  copy
                </button>
                <span style={{ flex: 1 }} />
                <button
                  onClick={toggleDictation}
                  style={{ color: dictation.listening ? 'var(--accent)' : undefined }}
                >
                  {dictation.listening ? 'stop' : 'record'}
                </button>
              </div>
            </div>
          )}

          {!configured && (
            <div className="ai-command-note">
              <span>Connect your OpenCode Go API key to let Nocta manage your calendar.</span>
              <button type="button" onClick={() => setSettingsOpen(true)}>
                Open AI settings →
              </button>
            </div>
          )}

          {showTranscript && (
            <div className="ai-command-result ai-command-transcript">
              <div className="transcript-toolbar">
                <span className="label">session transcript</span>
                <button onClick={() => void copyTranscript()} disabled={!messages.length}>
                  {copied ? <Check size={9} /> : <Copy size={9} />} {copied ? 'copied' : 'copy'}
                </button>
                <button onClick={downloadTranscript} disabled={!messages.length}>
                  <Download size={9} /> .txt
                </button>
                <button onClick={() => setShowTranscript(false)}>back</button>
              </div>
              <div className="transcript-scroll" ref={scrollRef}>
                {messages.length === 0 ? (
                  <div className="transcript-empty">No transcript yet.</div>
                ) : (
                  messages.map((message) => (
                    <div className={`transcript-entry ${message.role}`} key={`tr-${message.id}`}>
                      <div className="transcript-entry-head">
                        <span>{message.role === 'user' ? 'you' : 'nocta'}</span>
                        <span>{isoTime(message.at)}</span>
                        {message.toolCalls?.length ? <span>tools:{message.toolCalls.length}</span> : null}
                      </div>
                      <div className="transcript-entry-body">
                        {message.content || message.error || '—'}
                        {message.toolCalls?.map((call) => (
                          <div key={call.id} style={{ color: '#7f7f7f', marginTop: 4 }}>
                            [{call.status === 'done' ? 'ok' : call.status}] {call.name}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {showResult && lastAssistant && (
            <div className="ai-command-result">
              {lastAssistant.toolCalls && lastAssistant.toolCalls.length > 0 && (
                <div className="ai-command-tools">
                  {lastAssistant.toolCalls.map((call) => (
                    <div key={call.id} className={`tool-chip ${call.status}`} title={call.error || undefined}>
                      {call.status === 'running' && <Loader2 size={10} className="tool-spin" />}
                      {call.status === 'done' && <Check size={10} />}
                      {call.status === 'error' && <CircleAlert size={10} />}
                      <span className="tool-name">
                        {describeTool(call.name, call.args, call.status)}
                        {call.status === 'error' ? ' — failed' : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="ai-command-response">
                {lastAssistant.content ? (
                  <RichText text={lastAssistant.content} />
                ) : lastAssistant.error ? null : busy ? (
                  <span className="typing">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : null}
                {lastAssistant.error && (
                  <div className="msg-error">
                    {lastAssistant.error}
                    <button onClick={() => setSettingsOpen(true)}>Open AI settings</button>
                  </div>
                )}
              </div>
              <div className="ai-command-footer">
                <button type="button" onClick={() => setShowTranscript(true)} disabled={!messages.length}>
                  <FileText size={11} /> Transcript
                </button>
                <button type="button" onClick={clearChat} disabled={!messages.length && !busy}>
                  <Trash2 size={11} /> Clear
                </button>
                <span className="ai-command-meta" title={`${settings.ai.model} · ${effort}`}>
                  {settings.ai.model || 'No model'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
