import type { CSSProperties } from 'react'
import type { AccentName, AISettings, AIProviderPreset, Settings } from '../types'

export const ACCENTS: Record<Exclude<AccentName, 'custom'>, { label: string; color: string; ink: string; soft: string }> = {
  orng: { label: 'Orange', color: '#ec5b2b', ink: '#130603', soft: 'rgba(236, 91, 43, 0.12)' },
  ice: { label: 'Ice', color: '#6ba1e6', ink: '#050b14', soft: 'rgba(107, 161, 230, 0.12)' },
  jade: { label: 'Jade', color: '#56b6c2', ink: '#04100f', soft: 'rgba(86, 182, 194, 0.12)' },
  mono: { label: 'Mono', color: '#d6d6d6', ink: '#0b0b0b', soft: 'rgba(214, 214, 214, 0.1)' },
  lime: { label: 'Lime', color: '#c8f169', ink: '#101405', soft: 'rgba(200, 241, 105, 0.13)' },
}

export const CALENDAR_COLORS = [
  '#ecb081',
  '#6ba1e6',
  '#a383e2',
  '#56b6c2',
  '#9ee77a',
  '#ec5b2b',
  '#f5a742',
  '#b0b0b0',
]

export const OPENCODE_GO_BASE_URL = 'https://opencode.ai/inference/go/openai/v1'
const OPENCODE_LEGACY_BASE_URL = 'https://opencode.ai/inference/openai/v1'

export const AI_PRESETS: Record<
  AIProviderPreset,
  { label: string; baseUrl: string; model: string; sttModel: string; hint: string }
> = {
  opencode: {
    label: 'OpenCode Go',
    baseUrl: OPENCODE_GO_BASE_URL,
    model: 'deepseek-v4.1-flash',
    sttModel: 'gpt-4o-transcribe',
    hint: 'Go endpoint · session-aware',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
    sttModel: 'gpt-4o-transcribe',
    hint: 'Direct OpenAI API',
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4.1-mini',
    sttModel: 'openai/whisper-1',
    hint: 'One key, many models',
  },
  custom: {
    label: 'Custom',
    baseUrl: '',
    model: '',
    sttModel: 'whisper-1',
    hint: 'Any OpenAI-compatible endpoint',
  },
}

export const DEFAULT_AI: AISettings = {
  preset: 'opencode',
  baseUrl: AI_PRESETS.opencode.baseUrl,
  apiKey: '',
  model: AI_PRESETS.opencode.model,
  reasoningEffort: 'low',
  sttModel: 'gpt-4o-transcribe',
  sttEngine: 'browser',
  sttBaseUrl: '',
  language: 'en-US',
  useProxy: true,
}

export const DEFAULT_SETTINGS: Settings = {
  weekStartsOn: 1,
  timeFormat: '24h',
  accent: 'orng',
  customAccent: '#ec5b2b',
  notifications: false,
  reminderMinutes: 10,
  cloudSync: true,
  syncApiKey: false,
  schoolMode: false,
  ai: DEFAULT_AI,
}

export const STT_LANGUAGES = [
  { value: 'en-US', label: 'English (US)' },
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'de-DE', label: 'Deutsch' },
  { value: 'fr-FR', label: 'Français' },
  { value: 'es-ES', label: 'Español' },
  { value: 'it-IT', label: 'Italiano' },
  { value: 'nl-NL', label: 'Nederlands' },
  { value: 'pt-BR', label: 'Português (BR)' },
  { value: 'ja-JP', label: '日本語' },
  { value: 'ko-KR', label: '한국어' },
  { value: 'zh-CN', label: '中文 (简体)' },
]

export const MODELS: Record<AIProviderPreset, string[]> = {
  opencode: [
    'deepseek-v4.1-flash',
    'deepseek-v4.1-flash-free',
    'big-pickle',
    'mimo-v2.6-flash-free',
    'claude-haiku-4-5',
    'claude-sonnet-4-5',
    'gemini-3.5-flash',
    'gpt-5.1',
  ],
  openai: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-5-mini', 'gpt-4o-mini'],
  openrouter: ['openai/gpt-4.1-mini', 'anthropic/claude-sonnet-4', 'google/gemini-2.5-flash'],
  custom: [],
}

function normalizeHex(hex: string): string {
  const clean = hex.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`.toLowerCase()
  }
  return '#ec5b2b'
}

function hexToRgba(hex: string, alpha: number): string {
  const normalized = normalizeHex(hex)
  const r = parseInt(normalized.slice(1, 3), 16)
  const g = parseInt(normalized.slice(3, 5), 16)
  const b = parseInt(normalized.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function inkFor(hex: string): string {
  const normalized = normalizeHex(hex)
  const r = parseInt(normalized.slice(1, 3), 16)
  const g = parseInt(normalized.slice(3, 5), 16)
  const b = parseInt(normalized.slice(5, 7), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.55 ? '#0b0b0b' : '#f6f3ef'
}

export function upgradeAISettings<
  T extends { preset: AIProviderPreset; baseUrl: string; sttModel?: string; sttEngine?: string; sttBaseUrl?: string },
>(ai: T): T {
  let next = ai
  if (
    ai.preset === 'opencode' &&
    ai.baseUrl.trim().replace(/\/+$/, '') === OPENCODE_LEGACY_BASE_URL
  ) {
    next = { ...next, baseUrl: OPENCODE_GO_BASE_URL }
  }
  if (!next.sttEngine) next = { ...next, sttEngine: 'browser' as const }
  if (typeof next.sttBaseUrl !== 'string') next = { ...next, sttBaseUrl: '' }
  if (next.sttModel === 'gpt-4o-mini-transcribe') {
    next = { ...next, sttModel: 'gpt-4o-transcribe' }
  }
  return next
}

export function accentVars(name: AccentName, customAccent = '#ec5b2b'): CSSProperties {
  if (name === 'custom') {
    const color = normalizeHex(customAccent)
    return {
      '--accent': color,
      '--accent-ink': inkFor(color),
      '--accent-soft': hexToRgba(color, 0.13),
    } as CSSProperties
  }
  const accent = ACCENTS[name] || ACCENTS.orng
  return {
    '--accent': accent.color,
    '--accent-ink': accent.ink,
    '--accent-soft': accent.soft,
  } as CSSProperties
}
