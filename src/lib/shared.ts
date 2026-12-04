import { supabase } from './supabase'
import type { CalEvent } from '../types'

export interface SharedCalendarRow {
  id: string
  name: string
  color: string
  share_code: string
  owner_id: string
}

export interface SharedEventRow {
  id: string
  calendar_id: string
  title: string
  start: string
  end: string
  all_day: boolean
  location: string | null
  notes: string | null
  reminders: number[] | null
  recurrence: CalEvent['recurrence'] | null
  done: boolean
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface SharedMembershipRow {
  calendar_id: string
  user_id: string
  role: 'owner' | 'editor' | 'viewer'
}

export interface SharedMember {
  userId: string
  email: string
  role: 'owner' | 'editor' | 'viewer'
}

export interface SharedHistoryEntry {
  id: number
  action: string
  title: string | null
  beforeTitle: string | null
  afterTitle: string | null
  email: string | null
  at: string
}

export interface SharedSnapshot {
  id: string
  label: string | null
  data?: unknown
  created_at: string
}

export interface SharedCalendarInfo {
  id: string
  name: string
  color: string
  shareCode: string
  owner: boolean
}

function client() {
  if (!supabase) throw new Error('Cloud sync is not configured for this build.')
  return supabase
}

export function eventFromSharedRow(row: SharedEventRow): CalEvent {
  return {
    id: row.id,
    calendarId: row.calendar_id,
    title: row.title,
    start: row.start,
    end: row.end,
    allDay: Boolean(row.all_day),
    location: row.location || undefined,
    notes: row.notes || undefined,
    reminders: row.reminders || undefined,
    recurrence: row.recurrence || undefined,
    done: row.done || undefined,
    shared: true,
    createdBy: row.created_by || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function fetchSharedRows(): Promise<{
  calendars: SharedCalendarRow[]
  events: SharedEventRow[]
  memberships: SharedMembershipRow[]
}> {
  const api = client()
  const [calendars, events, memberships] = await Promise.all([
    api.from('nocta_shared_calendars').select('id,name,color,share_code,owner_id'),
    api.from('nocta_shared_events').select('*'),
    api.from('nocta_shared_members').select('calendar_id,user_id,role'),
  ])
  if (calendars.error) throw calendars.error
  if (events.error) throw events.error
  if (memberships.error) throw memberships.error
  return {
    calendars: (calendars.data || []) as SharedCalendarRow[],
    events: (events.data || []) as SharedEventRow[],
    memberships: (memberships.data || []) as SharedMembershipRow[],
  }
}

export async function fetchMembers(calendarId: string): Promise<SharedMember[]> {
  const { data, error } = await client().rpc('nocta_members', { p_calendar: calendarId })
  if (error) throw error
  return (data || []) as SharedMember[]
}

export async function setMemberRole(
  calendarId: string,
  userId: string,
  role: 'editor' | 'viewer',
): Promise<void> {
  const { error } = await client().rpc('nocta_set_member_role', {
    p_calendar: calendarId,
    p_user: userId,
    p_role: role,
  })
  if (error) throw error
}

export async function fetchHistory(calendarId: string): Promise<SharedHistoryEntry[]> {
  const { data, error } = await client().rpc('nocta_history', {
    p_calendar: calendarId,
    p_limit: 60,
  })
  if (error) throw error
  return (data || []) as SharedHistoryEntry[]
}

export async function fetchSnapshots(calendarId: string): Promise<SharedSnapshot[]> {
  const { data, error } = await client()
    .from('nocta_shared_snapshots')
    .select('id,label,created_at')
    .eq('calendar_id', calendarId)
    .order('created_at', { ascending: false })
    .limit(30)
  if (error) throw error
  return (data || []) as SharedSnapshot[]
}

export async function createSnapshot(calendarId: string, label: string): Promise<void> {
  const { error } = await client().rpc('nocta_create_snapshot', {
    p_calendar: calendarId,
    p_label: label,
  })
  if (error) throw error
}

export async function restoreSnapshot(snapshotId: string): Promise<void> {
  const { error } = await client().rpc('nocta_restore_snapshot', { p_snapshot: snapshotId })
  if (error) throw error
}

export async function deleteSnapshot(snapshotId: string): Promise<void> {
  const { error } = await client().from('nocta_shared_snapshots').delete().eq('id', snapshotId)
  if (error) throw error
}

export async function logSharedHistory(
  calendarId: string,
  action: string,
  entry: {
    eventId?: string
    title?: string
    before?: unknown
    after?: unknown
  } = {},
): Promise<void> {
  const { error } = await client().from('nocta_shared_history').insert({
    calendar_id: calendarId,
    event_id: entry.eventId || null,
    action,
    title: entry.title || null,
    before: entry.before || null,
    after: entry.after || null,
  })
  if (error) throw error
}

export async function createSharedCalendarApi(
  name: string,
  color: string,
): Promise<SharedCalendarInfo> {
  const { data, error } = await client().rpc('nocta_create_shared', {
    p_name: name,
    p_color: color,
  })
  if (error) throw error
  return data as SharedCalendarInfo
}

export async function joinSharedCalendarApi(code: string): Promise<SharedCalendarInfo> {
  const { data, error } = await client().rpc('nocta_join_shared', { p_code: code })
  if (error) throw error
  return data as SharedCalendarInfo
}

export async function leaveSharedCalendarApi(calendarId: string): Promise<void> {
  const { error } = await client().rpc('nocta_leave_shared', { p_calendar: calendarId })
  if (error) throw error
}

export async function deleteSharedCalendarApi(calendarId: string): Promise<void> {
  const { error } = await client().from('nocta_shared_calendars').delete().eq('id', calendarId)
  if (error) throw error
}

export async function insertSharedEvent(event: CalEvent): Promise<SharedEventRow> {
  const { data, error } = await client()
    .from('nocta_shared_events')
    .insert({
      calendar_id: event.calendarId,
      title: event.title,
      start: event.start,
      end: event.end,
      all_day: event.allDay,
      location: event.location || null,
      notes: event.notes || null,
      reminders: event.reminders || null,
      recurrence: event.recurrence || null,
      done: Boolean(event.done),
    })
    .select()
    .single()
  if (error) throw error
  return data as SharedEventRow
}

export async function updateSharedEvent(event: CalEvent): Promise<void> {
  const { error } = await client()
    .from('nocta_shared_events')
    .update({
      title: event.title,
      start: event.start,
      end: event.end,
      all_day: event.allDay,
      location: event.location || null,
      notes: event.notes || null,
      reminders: event.reminders || null,
      recurrence: event.recurrence || null,
      done: Boolean(event.done),
      updated_at: new Date().toISOString(),
    })
    .eq('id', event.id)
  if (error) throw error
}

export async function deleteSharedEvent(id: string): Promise<void> {
  const { error } = await client().from('nocta_shared_events').delete().eq('id', id)
  if (error) throw error
}

export function notifySharedChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('nocta:shared-changed'))
  }
}
