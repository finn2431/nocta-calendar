import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useStore } from './CalendarStore'
import {
  authErrorMessage,
  supabase,
  supabaseConfigured,
  type SupabaseSession,
  type SupabaseUser,
} from '../lib/supabase'
import type { AppData, Settings, ViewMode } from '../types'

const LAST_SYNC_KEY = 'nocta.account.lastSync'
const LAST_LOCAL_CHANGE_KEY = 'nocta.account.localChangedAt'
const AUTO_SYNC_MS = 5 * 60 * 1000
const UPLOAD_DEBOUNCE_MS = 1800
const TABLE = 'nocta_state'

interface CloudData {
  calendars: AppData['calendars']
  events: AppData['events']
  school?: AppData['school']
  ignored?: string[]
  settings: Settings
  view: ViewMode
  cursor: string
}

interface CloudSnapshot {
  version: 1
  savedAt: string
  data: CloudData
}

interface SupabaseValue {
  session: SupabaseSession | null
  user: SupabaseUser | null
  ready: boolean
  configured: boolean
  syncing: boolean
  error: string | null
  lastSync: string | null
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>
  signOut: () => Promise<void>
  syncNow: (silent?: boolean) => Promise<void>
  clearError: () => void
}

const SupabaseContext = createContext<SupabaseValue | null>(null)

function snapshotFromState(state: AppData): CloudSnapshot {
  const ai = { ...state.settings.ai }
  if (!state.settings.syncApiKey) delete (ai as unknown as Record<string, unknown>).apiKey
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    data: {
      calendars: state.calendars.filter((calendar) => !calendar.shared),
      events: state.events.filter((event) => !event.shared),
      school: state.school,
      ignored: state.ignored,
      settings: { ...state.settings, ai },
      view: state.view,
      cursor: state.cursor,
    },
  }
}

function snapshotHash(snapshot: CloudSnapshot): string {
  return JSON.stringify(snapshot.data)
}

function readNumber(key: string): number {
  try {
    const value = Number(localStorage.getItem(key))
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

function writeLocalChange(stamp: number): void {
  try {
    localStorage.setItem(LAST_LOCAL_CHANGE_KEY, String(stamp))
  } catch {
    // ignore
  }
}

function isSnapshot(value: unknown): value is CloudSnapshot {
  if (!value || typeof value !== 'object') return false
  const snapshot = value as Partial<CloudSnapshot>
  return (
    snapshot.version === 1 &&
    typeof snapshot.savedAt === 'string' &&
    Boolean(snapshot.data) &&
    Array.isArray(snapshot.data?.events) &&
    Array.isArray(snapshot.data?.calendars)
  )
}

export function SupabaseProvider({ children }: { children: ReactNode }) {
  const {
    settings,
    events,
    calendars,
    view,
    cursor,
    readState,
    importData,
    toast,
  } = useStore()
  const [session, setSession] = useState<SupabaseSession | null>(null)
  const [ready, setReady] = useState(!supabaseConfigured)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_SYNC_KEY)
    } catch {
      return null
    }
  })

  const cloudInFlight = useRef(false)
  const didInitialSync = useRef(false)
  const lastUploadedHash = useRef('')
  const lastSeenHash = useRef('')
  const localChangedAt = useRef(readNumber(LAST_LOCAL_CHANGE_KEY))
  const uploadTimer = useRef<number | null>(null)
  const eventsRef = useRef(events)
  eventsRef.current = events
  const calendarsRef = useRef(calendars)
  calendarsRef.current = calendars
  const importRef = useRef(importData)
  importRef.current = importData
  const readStateRef = useRef(readState)
  readStateRef.current = readState
  const toastRef = useRef(toast)
  toastRef.current = toast
  const userRef = useRef<SupabaseUser | null>(null)
  userRef.current = session?.user || null

  useEffect(() => {
    if (!supabase) {
      setReady(true)
      return
    }
    let mounted = true
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setReady(true)
    })
    return () => {
      mounted = false
      data.subscription.unsubscribe()
    }
  }, [])

  const markSynced = useCallback((stamp: string) => {
    setLastSync(stamp)
    try {
      localStorage.setItem(LAST_SYNC_KEY, stamp)
    } catch {
      // ignore
    }
  }, [])

  const addError = useCallback((message: string) => {
    setError(message)
    toastRef.current(message, 'error')
  }, [])

  const syncNow = useCallback(
    async (silent = false) => {
      if (!supabase) return
      const user = userRef.current
      if (!user) {
        if (!silent) addError('Sign in to sync your data.')
        return
      }
      if (!readStateRef.current().settings.cloudSync) return
      if (cloudInFlight.current) return
      if (!navigator.onLine) {
        if (!silent) addError('You are offline. Changes stay on this device for now.')
        return
      }

      cloudInFlight.current = true
      setSyncing(true)
      setError(null)
      try {
        const localSnapshot = snapshotFromState(readStateRef.current())
        const localHash = snapshotHash(localSnapshot)
        const { data: row, error: fetchError } = await supabase
          .from(TABLE)
          .select('data,saved_at')
          .eq('user_id', user.id)
          .maybeSingle()

        if (fetchError) {
          throw new Error(
            /relation .* does not exist|schema cache/i.test(fetchError.message)
              ? 'The Supabase table nocta_state is missing. Run the included SQL migration.'
              : fetchError.message,
          )
        }

        if (!row) {
          const { error: insertError } = await supabase.from(TABLE).upsert(
            {
              user_id: user.id,
              data: localSnapshot,
              saved_at: localSnapshot.savedAt,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' },
          )
          if (insertError) throw new Error(insertError.message)
          lastUploadedHash.current = localHash
          lastSeenHash.current = localHash
          localChangedAt.current = new Date(localSnapshot.savedAt).getTime()
          writeLocalChange(localChangedAt.current)
          markSynced(localSnapshot.savedAt)
          if (!silent) toastRef.current('Cloud data uploaded')
          return
        }

        const remoteRaw = row.data
        const remote = isSnapshot(remoteRaw) ? remoteRaw : null
        if (!remote) throw new Error('The cloud sync record has an unsupported format.')
        const remoteHash = snapshotHash(remote)
        const remoteTime = new Date(remote.savedAt).getTime()

        if (remoteHash === localHash) {
          lastUploadedHash.current = localHash
          markSynced(remote.savedAt)
          return
        }

        // New device / no local edits: cloud wins. Otherwise most recent edit wins.
        if (remoteTime > localChangedAt.current) {
          importRef.current(remote.data as unknown as Partial<AppData>)
          lastUploadedHash.current = remoteHash
          lastSeenHash.current = remoteHash
          localChangedAt.current = remoteTime
          writeLocalChange(remoteTime)
          markSynced(remote.savedAt)
          if (!silent) toastRef.current('Synced from Supabase')
          return
        }

        const { error: upsertError } = await supabase.from(TABLE).upsert(
          {
            user_id: user.id,
            data: localSnapshot,
            saved_at: localSnapshot.savedAt,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' },
        )
        if (upsertError) throw new Error(upsertError.message)
        lastUploadedHash.current = localHash
        lastSeenHash.current = localHash
        localChangedAt.current = new Date(localSnapshot.savedAt).getTime()
        writeLocalChange(localChangedAt.current)
        markSynced(localSnapshot.savedAt)
        if (!silent) toastRef.current('Cloud data uploaded')
      } catch (err) {
        addError((err as Error).message || 'Cloud sync failed.')
      } finally {
        cloudInFlight.current = false
        setSyncing(false)
      }
    },
    [addError, markSynced],
  )

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase is not configured for this build.')
    setError(null)
    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    if (authError) throw new Error(authErrorMessage(authError))
    if (data.session) {
      didInitialSync.current = false
      setSession(data.session)
    }
  }, [])

  const signUp = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase is not configured for this build.')
    setError(null)
    const { data, error: authError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    })
    if (authError) throw new Error(authErrorMessage(authError))
    if (data.session) {
      didInitialSync.current = false
      setSession(data.session)
    }
    return { needsConfirmation: !data.session }
  }, [])

  const signOut = useCallback(async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    setSession(null)
    didInitialSync.current = false
    lastUploadedHash.current = ''
    lastSeenHash.current = ''
    setError(null)
    toastRef.current('Signed out', 'info')
  }, [])

  const clearError = useCallback(() => setError(null), [])

  // Initial pull after login/session restore.
  useEffect(() => {
    if (!session || !settings.cloudSync || didInitialSync.current) return
    didInitialSync.current = true
    void syncNow(true)
  }, [session, settings.cloudSync, syncNow])

  // Debounced upload after local edits.
  useEffect(() => {
    const snapshot = snapshotFromState(readStateRef.current())
    const hash = snapshotHash(snapshot)
    if (!lastSeenHash.current) {
      lastSeenHash.current = hash
      return
    }
    if (hash === lastSeenHash.current) return
    lastSeenHash.current = hash
    if (hash === lastUploadedHash.current) return

    const stamp = Date.now()
    localChangedAt.current = stamp
    writeLocalChange(stamp)
    if (!session || !readStateRef.current().settings.cloudSync) return
    if (uploadTimer.current) window.clearTimeout(uploadTimer.current)
    uploadTimer.current = window.setTimeout(() => {
      uploadTimer.current = null
      void syncNow(true)
    }, UPLOAD_DEBOUNCE_MS)
    return () => {
      if (uploadTimer.current) {
        window.clearTimeout(uploadTimer.current)
        uploadTimer.current = null
      }
    }
  }, [events, calendars, settings, view, cursor, session, syncNow])

  // Periodic and focus sync.
  useEffect(() => {
    if (!session || !settings.cloudSync) return
    const timer = window.setInterval(() => void syncNow(true), AUTO_SYNC_MS)
    let lastRun = 0
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastRun < 60_000) return
      lastRun = Date.now()
      void syncNow(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [session, settings.cloudSync, syncNow])

  return (
    <SupabaseContext.Provider
      value={{
        session,
        user: session?.user || null,
        ready,
        configured: supabaseConfigured,
        syncing,
        error,
        lastSync,
        signIn,
        signUp,
        signOut,
        syncNow,
        clearError,
      }}
    >
      {children}
    </SupabaseContext.Provider>
  )
}

export function useAccount(): SupabaseValue {
  const ctx = useContext(SupabaseContext)
  if (!ctx) throw new Error('useAccount must be used inside SupabaseProvider')
  return ctx
}
