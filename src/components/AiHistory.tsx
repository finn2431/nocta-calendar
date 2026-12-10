import { useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { History, Trash2 } from 'lucide-react'

interface Entry {
  at: string
  prompt: string
  answer: string
  tools?: Array<string | { name: string; detail?: string }>
}

export function AiHistory() {
  const [entries, setEntries] = useState<Entry[]>([])

  const load = () => {
    try {
      const raw = window.localStorage.getItem('nocta.ai.history')
      setEntries(raw ? (JSON.parse(raw) as Entry[]) : [])
    } catch {
      setEntries([])
    }
  }

  useEffect(load, [])

  if (!entries.length) return null

  return (
    <div className="shared-section">
      <div className="shared-head">
        <History size={13} />
        <h4>AI history</h4>
        <span className="badge" style={{ marginLeft: 'auto' }}>
          last {entries.length}
        </span>
        <button
          className="icon-btn small"
          aria-label="Clear AI history"
          onClick={() => {
            window.localStorage.removeItem('nocta.ai.history')
            setEntries([])
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>
      <div className="ai-history">
        {entries.slice(0, 20).map((entry) => (
          <div key={entry.at} className="ai-history-row">
            <span className="ai-history-time">{format(parseISO(entry.at), 'MMM d, HH:mm')}</span>
            <span className="ai-history-prompt">{entry.prompt}</span>
            <span className="ai-history-answer">{entry.answer}</span>
            {entry.tools?.length ? (
              <span className="ai-history-tools">
                {entry.tools.map((tool, index) => {
                  const item = typeof tool === 'string' ? { name: tool } : tool
                  return (
                    <span key={`${item.name}-${index}`} className="ai-history-tool">
                      {item.name}
                      {item.detail ? ` · ${item.detail}` : ''}
                    </span>
                  )
                })}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
