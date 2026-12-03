import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js'

const url = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

export const supabaseConfigured = Boolean(url && anonKey)
export const supabaseProjectUrl = url

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null

export type SupabaseSession = Session
export type SupabaseUser = User

export function authErrorMessage(error: { message?: string; status?: number } | null | undefined): string {
  const message = error?.message || 'Authentication failed.'
  if (/invalid login credentials/i.test(message)) return 'Wrong email or password.'
  if (/user already registered/i.test(message)) return 'An account with this email already exists. Sign in instead.'
  if (/password should be at least/i.test(message)) return 'Use a password with at least 6 characters.'
  if (/email not confirmed/i.test(message)) return 'Please confirm your email address, then sign in.'
  if (/email address.*invalid|invalid email/i.test(message)) return 'Please enter a valid email address.'
  if (/rate limit/i.test(message)) return 'Too many attempts. Wait a moment and try again.'
  return message
}
