import { useEffect, useRef } from 'react'
import { useStore } from '../store/CalendarStore'
import { useAccount } from '../store/SupabaseStore'
import { fetchSharedRows } from '../lib/shared'

/**
 * Pulls shared calendars and their events while signed in. Polling keeps every
 * family member in sync without a push service; local edits go out immediately
 * and a manual change triggers an extra pull.
 */
export function SharedSync() {
  const { applyShared, toast } = useStore()
  const account = useAccount()
  const userId = account.user?.id
  const knownRef = useRef<Set<string> | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    let busy = false

    const run = async () => {
      if (busy || cancelled) return
      busy = true
      try {
        const { calendars, events, memberships } = await fetchSharedRows()
        if (!cancelled) {
          applyShared(calendars, events, memberships, userId)
          const ids = new Set(events.map((event) => event.id))
          if (knownRef.current) {
            const fresh = events.filter(
              (event) => !knownRef.current!.has(event.id) && event.created_by !== userId,
            )
            if (fresh.length) {
              toast(
                fresh.length === 1
                  ? `New shared event: ${fresh[0].title}`
                  : `${fresh.length} new shared events`,
                'info',
              )
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                try {
                  new Notification('New shared event', { body: fresh[0].title })
                } catch {
                  // ignore
                }
              }
            }
          }
          knownRef.current = ids
        }
      } catch {
        // Offline or schema missing: keep the local cache.
      } finally {
        busy = false
      }
    }

    void run()
    const timer = window.setInterval(() => void run(), 20_000)
    const refresh = () => void run()
    const onVisibility = () => {
      if (!document.hidden) void run()
    }

    window.addEventListener('nocta:shared-changed', refresh)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('nocta:shared-changed', refresh)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [userId, applyShared, toast])

  return null
}
