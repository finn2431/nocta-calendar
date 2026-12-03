/**
 * Hosts the stateless AI relay is allowed to forward to. The relay only passes
 * through requests; it never stores API keys or request bodies.
 */
export const ALLOWED_AI_HOSTS = new Set([
  'opencode.ai',
  'api.openai.com',
  'openrouter.ai',
  'api.deepseek.com',
  'api.moonshot.cn',
  'api.groq.com',
  'api.mistral.ai',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.x.ai',
  'dashscope.aliyuncs.com',
  'generativelanguage.googleapis.com',
  'api.cerebras.ai',
  'api.sambanova.ai',
])

export function validateProxyTarget(raw: string | null | undefined): URL | null {
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return null
    if (!ALLOWED_AI_HOSTS.has(url.hostname.toLowerCase())) return null
    return url
  } catch {
    return null
  }
}

export const RELAY_HEADER = 'x-nocta-target'
export const RELAY_PATH = '/api/ai'
