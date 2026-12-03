import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react'
import { useStore } from '../store/CalendarStore'

export function Toasts() {
  const { toasts, dismissToast } = useStore()
  if (!toasts.length) return null
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          {toast.kind === 'success' && <CheckCircle2 size={14} />}
          {toast.kind === 'info' && <Info size={14} />}
          {toast.kind === 'error' && <AlertTriangle size={14} />}
          <span>{toast.message}</span>
          <button
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss"
            style={{ color: 'var(--text-3)', display: 'grid', placeItems: 'center' }}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}
