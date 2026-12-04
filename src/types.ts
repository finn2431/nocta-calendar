export type ViewMode = 'month' | 'week' | 'day' | 'agenda' | 'year' | 'school'

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly'

export interface Recurrence {
  freq: RecurrenceFreq
  interval: number
  count?: number
  until?: string
}

export interface Calendar {
  id: string
  name: string
  color: string
  visible: boolean
  /** A calendar shared through Supabase with other accounts. */
  shared?: boolean
  shareCode?: string
  owner?: boolean
  role?: 'owner' | 'editor' | 'viewer'
}

export interface HomeworkMeta {
  subject: string
  task: string
  done: boolean
  /** yyyy-MM-dd of the day it was assigned */
  assigned: string
  doneAt?: string
  /** Event id of the lesson where it is due. */
  dueEventId?: string
  /** ISO datetime of that lesson. */
  dueAt?: string
}

export interface SchoolLesson {
  id: string
  subject: string
  /** 0 = Monday … 6 = Sunday */
  day: number
  /** HH:mm */
  start: string
  end: string
  room?: string
  teacher?: string
}

export interface SchoolData {
  timetable: SchoolLesson[]
  /** Optional last school day, ISO date. */
  yearEnd?: string
  importedAt?: string
}

export interface CalEvent {
  id: string
  calendarId: string
  title: string
  /** ISO timestamp (UTC) */
  start: string
  /** ISO timestamp (UTC), exclusive for all-day events */
  end: string
  allDay: boolean
  location?: string
  notes?: string
  recurrence?: Recurrence
  /** Minutes before the start. Multiple reminders per event. */
  reminders?: number[]
  homework?: HomeworkMeta
  /** True for the timed "due" entry of a homework task. */
  homeworkDue?: boolean
  /** Links a materialised timetable lesson to its source lesson. */
  schoolLessonId?: string
  externalId?: string
  externalUpdatedAt?: string
  source?: 'local' | 'google'
  /** Stored in Supabase and shared with other members. */
  shared?: boolean
  createdBy?: string
  /** Marked as finished by the user. */
  done?: boolean
  doneAt?: string
  createdAt: string
  updatedAt: string
}

/** An event occurrence resolved for a concrete range. */
export interface DisplayEvent extends CalEvent {
  occurrenceStart: string
  occurrenceEnd: string
  occurrenceKey: string
}

export type AccentName = 'orng' | 'ice' | 'jade' | 'mono' | 'lime' | 'custom'
export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high'
export type AIProviderPreset = 'opencode' | 'openai' | 'openrouter' | 'custom'

export interface AISettings {
  preset: AIProviderPreset
  baseUrl: string
  apiKey: string
  model: string
  reasoningEffort: ReasoningEffort
  sttModel: string
  sttEngine: 'browser' | 'cloud' | 'keyboard'
  sttBaseUrl: string
  language: string
  useProxy: boolean
}

export interface Settings {
  weekStartsOn: 0 | 1 | 6
  timeFormat: '12h' | '24h'
  accent: AccentName
  customAccent: string
  notifications: boolean
  reminderMinutes: number
  cloudSync: boolean
  syncApiKey: boolean
  schoolMode: boolean
  ai: AISettings
}

export interface AppData {
  version: 1
  calendars: Calendar[]
  events: CalEvent[]
  settings: Settings
  school: SchoolData
  /** Events ignored for this user only. */
  ignored: string[]
  view: ViewMode
  cursor: string
}

export interface NewEventInput {
  title: string
  start: string | Date
  end: string | Date
  allDay?: boolean
  calendarId?: string
  location?: string
  notes?: string
  recurrence?: Recurrence
  reminders?: number[]
  homework?: HomeworkMeta
  homeworkDue?: boolean
  done?: boolean
  schoolLessonId?: string
  externalId?: string
  externalUpdatedAt?: string
  source?: 'local' | 'google'
}

export type EventPatch = Partial<Omit<CalEvent, 'id' | 'createdAt'>>

export type EditorDraft = Partial<
  Pick<
    CalEvent,
    'title' | 'start' | 'end' | 'allDay' | 'calendarId' | 'location' | 'notes' | 'recurrence' | 'reminders'
  >
>

export interface EditorState {
  eventId: string | null
  draft: EditorDraft
}

export interface UIData {
  editor: EditorState | null
  settingsOpen: boolean
  paletteOpen: boolean
  aiOpen: boolean
  aiVoiceHolding: boolean
  shortcutsOpen: boolean
  aiPrompt: string | null
}

export interface ChatToolCall {
  id: string
  name: string
  args: Record<string, unknown>
  result?: unknown
  error?: string
  status: 'running' | 'done' | 'error'
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  at?: string
  toolCalls?: ChatToolCall[]
  error?: string
}

export type ToastKind = 'success' | 'error' | 'info'

export interface Toast {
  id: string
  message: string
  kind: ToastKind
}
