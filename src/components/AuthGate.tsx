import { useState, type ReactNode } from 'react'
import { Eye, EyeOff, LockKeyhole, LogIn, Mail, ShieldCheck, UserPlus } from 'lucide-react'
import { useStore } from '../store/CalendarStore'
import { useAccount } from '../store/SupabaseStore'
import { accentVars } from '../lib/config'
import { supabaseProjectUrl } from '../lib/supabase'
import { LogoMark } from './Logo'

export function AuthGate({ children }: { children: ReactNode }) {
  const { settings } = useStore()
  const account = useAccount()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const demoBypass =
    import.meta.env.DEV && new URLSearchParams(window.location.search).get('auth') === 'off'
  if (demoBypass) return <>{children}</>
  if (account.ready && account.session) return <>{children}</>

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError(null)
    setNotice(null)
    if (!email.trim()) {
      setError('Enter your email address.')
      return
    }
    if (password.length < 6) {
      setError('Use a password with at least 6 characters.')
      return
    }
    setBusy(true)
    try {
      if (mode === 'signin') {
        await account.signIn(email, password)
      } else {
        const result = await account.signUp(email, password)
        if (result.needsConfirmation) {
          setNotice('Check your inbox to confirm your email, then sign in.')
          setMode('signin')
        }
      }
    } catch (err) {
      setError((err as Error).message || 'Authentication failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen" style={accentVars(settings.accent, settings.customAccent)}>
      <div className="auth-card">
        <div className="auth-brand">
          <span className="auth-mark">
            <LogoMark size={28} />
          </span>
          <div>
            <div className="auth-name">Nocta</div>
            <div className="auth-sub">calendar / cloud account</div>
          </div>
          <span className="auth-badge">
            <ShieldCheck size={11} /> Supabase
          </span>
        </div>

        {!account.configured ? (
          <div className="auth-body">
            <div className="auth-icon">
              <LockKeyhole size={22} />
            </div>
            <h1>Supabase not configured</h1>
            <p>
              Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to the build, then redeploy.
              Run the SQL migration in <code>supabase/schema.sql</code> once.
            </p>
            <div className="auth-notice error">Accounts and cloud sync are disabled until the project is configured.</div>
          </div>
        ) : !account.ready ? (
          <div className="auth-body auth-loading">
            <span className="tool-spin auth-spinner" />
            <p>Checking your session…</p>
          </div>
        ) : (
          <div className="auth-body">
            <div className="auth-icon">
              {mode === 'signin' ? <LogIn size={22} /> : <UserPlus size={22} />}
            </div>
            <h1>{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h1>
            <p>
              {mode === 'signin'
                ? 'Sign in to load your calendars, events and preferences from your private cloud account.'
                : 'Your data is stored privately in your Supabase account, protected by row-level security.'}
            </p>

            <div className="auth-tabs" role="tablist" aria-label="Account mode">
              <button
                role="tab"
                aria-selected={mode === 'signin'}
                className={mode === 'signin' ? 'active' : ''}
                onClick={() => {
                  setMode('signin')
                  setError(null)
                  setNotice(null)
                }}
              >
                Sign in
              </button>
              <button
                role="tab"
                aria-selected={mode === 'signup'}
                className={mode === 'signup' ? 'active' : ''}
                onClick={() => {
                  setMode('signup')
                  setError(null)
                  setNotice(null)
                }}
              >
                Create account
              </button>
            </div>

            <form className="auth-form" onSubmit={submit}>
              <label className="auth-field">
                <span>Email</span>
                <div className="auth-input-wrap">
                  <Mail size={14} />
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                  />
                </div>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <div className="auth-input-wrap">
                  <LockKeyhole size={14} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    className="auth-eye"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>

              {error && <div className="auth-notice error">{error}</div>}
              {notice && <div className="auth-notice">{notice}</div>}

              <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>
                {busy ? <span className="tool-spin auth-spinner" /> : mode === 'signin' ? <LogIn size={17} /> : <UserPlus size={17} />}
                {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
              </button>
            </form>

            <div className="auth-meta">
              <div>
                <ShieldCheck size={12} /> private row-level security
              </div>
              <div>
                <LockKeyhole size={12} /> optional API-key sync
              </div>
            </div>
          </div>
        )}

        <div className="auth-footer">
          <span>project</span>
          <code>{supabaseProjectUrl || 'not configured'}</code>
        </div>
      </div>
    </div>
  )
}
