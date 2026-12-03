import { RELAY_HEADER, RELAY_PATH } from '../../shared/aiProxy'
import type { AISettings } from '../types'

export interface AIToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

export interface AIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: AIToolCall[]
  tool_call_id?: string
  name?: string
}

export interface AIToolDef {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export class AIError extends Error {
  status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'AIError'
    this.status = status
  }
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

function authHeaders(config: AISettings): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.apiKey.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`
  return headers
}

/**
 * OpenCode Go and OpenAI do not send browser CORS headers, so requests are
 * relayed by a stateless same-origin Worker by default. Strictly allowlisted
 * hosts only; the API key is forwarded, never stored.
 */
function endpointFor(
  config: AISettings,
  path: string,
): { url: string; relayHeader?: Record<string, string> } {
  const direct = joinUrl(config.baseUrl, path)
  if (!config.useProxy) return { url: direct }
  return { url: RELAY_PATH, relayHeader: { [RELAY_HEADER]: direct } }
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  try {
    const parsed = JSON.parse(text) as {
      error?: { message?: string } | string
      message?: string
    }
    const message =
      typeof parsed.error === 'string' ? parsed.error : parsed.error?.message || parsed.message
    if (message) return message
  } catch {
    // fall through to plain text
  }
  return text.slice(0, 400) || res.statusText
}

export interface ChatResponse {
  content: string
  toolCalls: AIToolCall[]
  finishReason?: string
}

export async function chatCompletion(
  config: AISettings,
  messages: AIMessage[],
  tools: AIToolDef[],
  signal?: AbortSignal,
  sessionId?: string,
): Promise<ChatResponse> {
  if (!config.baseUrl.trim()) throw new AIError('No API base URL configured.')
  if (!config.model.trim()) throw new AIError('No model configured.')

  const body: Record<string, unknown> = {
    model: config.model,
    messages,
    temperature: 0.2,
  }
  if (tools.length) {
    body.tools = tools
    body.tool_choice = 'auto'
  }
  if (config.reasoningEffort !== 'none') {
    body.reasoning_effort = config.reasoningEffort
  }

  const endpoint = endpointFor(config, 'chat/completions')
  const headers = { ...authHeaders(config), ...endpoint.relayHeader }
  const isOpenCode =
    config.preset === 'opencode' || /opencode\.ai/i.test(config.baseUrl)
  if (sessionId && isOpenCode) headers['x-opencode-session'] = sessionId
  let res: Response
  try {
    res = await fetch(endpoint.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new AIError(
      config.useProxy
        ? 'Could not reach the Nocta AI relay. Check your connection and try again.'
        : 'Could not reach the AI endpoint. If this is a CORS error, enable “Use Nocta relay” in Settings → AI.',
    )
  }

  if (!res.ok) {
    const detail = await readError(res)
    if (res.status === 400 && /MissingSessionID/i.test(detail)) {
      throw new AIError(
        'OpenCode Go requires a session header. Update Nocta and try again.',
        res.status,
      )
    }
    if (res.status === 401) {
      throw new AIError(
        /opencode\.ai\/inference\/go/i.test(config.baseUrl)
          ? 'OpenCode Go rejected the API key. Use a Console API key from a workspace with an active Go subscription.'
          : 'The API key was rejected. Check your key in Settings → AI.',
        res.status,
      )
    }
    if (res.status === 403) {
      throw new AIError(
        /opencode\.ai\/inference\/go/i.test(config.baseUrl)
          ? 'This key is valid but OpenCode Go is not available for its workspace. Check your Go subscription or model permissions.'
          : 'The provider denied this request. Check model permissions and billing.',
        res.status,
      )
    }
    if (res.status === 404) {
      throw new AIError(`Endpoint or model not found. ${detail}`, res.status)
    }
    if (res.status === 429) {
      throw new AIError('Rate limit reached. Wait a moment and try again.', res.status)
    }
    throw new AIError(detail || `AI request failed (${res.status})`, res.status)
  }

  const json = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | null; tool_calls?: AIToolCall[] }
      finish_reason?: string
    }>
    error?: { message?: string }
  }
  if (json.error) throw new AIError(json.error.message || 'The AI endpoint returned an error.')
  const choice = json.choices?.[0]
  if (!choice) throw new AIError('The AI endpoint returned an empty response.')

  return {
    content: choice.message?.content?.trim() || '',
    toolCalls: choice.message?.tool_calls || [],
    finishReason: choice.finish_reason,
  }
}

function modelsUrl(config: AISettings): string {
  const base = config.baseUrl.trim()
  if (config.preset === 'opencode' || /opencode\.ai\/inference\/go/i.test(base)) {
    return 'https://opencode.ai/inference/go/v1/models'
  }
  return joinUrl(base, 'models')
}

export async function listModels(config: AISettings): Promise<string[]> {
  const base = config.baseUrl.trim()
  if (!base) throw new AIError('Add a base URL first.')
  const direct = modelsUrl(config)
  const endpoint = config.useProxy
    ? { url: RELAY_PATH, relayHeader: { [RELAY_HEADER]: direct } }
    : { url: direct }
  let res: Response
  try {
    res = await fetch(endpoint.url, {
      headers: { ...authHeaders(config), ...endpoint.relayHeader },
    })
  } catch {
    throw new AIError(
      config.useProxy
        ? 'Could not reach the Nocta AI relay.'
        : 'Could not reach the endpoint. Try enabling “Use Nocta relay”.',
    )
  }
  if (!res.ok) {
    throw new AIError(await readError(res), res.status)
  }
  const json = (await res.json()) as { data?: Array<{ id?: string }> }
  return (json.data || []).map((m) => m.id || '').filter(Boolean)
}

/**
 * Performs a tiny real chat request. This validates the key, model and endpoint
 * (including OpenCode Go's session requirement), unlike /models which is public.
 */
export async function testAIConnection(config: AISettings): Promise<string> {
  const sessionId = `ses_test_${crypto.randomUUID().replace(/-/g, '')}`
  const result = await chatCompletion(
    config,
    [{ role: 'user', content: 'Reply with exactly OK.' }],
    [],
    undefined,
    sessionId,
  )
  return result.content || 'OK'
}

export async function transcribeAudio(config: AISettings, blob: Blob, fileName = 'dictation.webm'): Promise<string> {
  if (!config.baseUrl.trim()) throw new AIError('No API base URL configured for transcription.')
  if (!config.apiKey.trim()) throw new AIError('Add an API key to use recorded transcription, or use a browser with speech recognition.')
  const form = new FormData()
  form.append('file', blob, fileName)
  form.append('model', config.sttModel || 'whisper-1')
  if (config.language) form.append('language', config.language.split('-')[0])

  const customBase = config.sttBaseUrl.trim()
  const directUrl = customBase
    ? customBase.endsWith('/audio/transcriptions')
      ? customBase
      : `${customBase.replace(/\/+$/, '')}/audio/transcriptions`
    : ''
  const endpoint = customBase
    ? { url: directUrl }
    : endpointFor(config, 'audio/transcriptions')
  let res: Response
  try {
    res = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey.trim()}`,
        ...endpoint.relayHeader,
      },
      body: form,
    })
  } catch {
    throw new AIError(
      config.useProxy
        ? 'Could not reach the Nocta transcription relay.'
        : 'Could not reach the transcription endpoint. Try enabling “Use Nocta relay”.',
    )
  }
  if (!res.ok) throw new AIError(await readError(res), res.status)
  const json = (await res.json()) as { text?: string }
  if (!json.text) throw new AIError('No transcript was returned.')
  return json.text.trim()
}
