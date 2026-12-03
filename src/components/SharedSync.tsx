import { useEffect } from 'react'
import { useStore } from '../store/CalendarStore'
import { useAccount } from '../store/SupabaseStore'
import { fetchSharedRows } from '../lib/shared'

/**
 * Pulls shared calendars and their events while signed in. Polling keeps every
 * family member in sync without a push service; local edits go out immediately
 * and a manual change triggers an extra pull.
 */
export function SharedSync() {
  const { applyShared } = useStore()
  const account = useAccount()
  const userId = account.user?.id

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    let busy = false

    const run = async () => {
      if (busy || cancelled) return
      busy = true
      try {
        const { calendars, events } = await fetchSharedRows()
        if (!cancelled) applyShared(calendars, events, userId)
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
  }, [userId, applyShared])

  return null
}
