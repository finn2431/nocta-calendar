import { RELAY_HEADER, validateProxyTarget } from '../shared/aiProxy'

interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>
  }
}

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, x-nocta-target, x-api-key, x-opencode-session',
  'access-control-max-age': '86400',
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { 'content-type': 'application/json', ...CORS_HEADERS },
  })
}

/**
 * Stateless BYOK relay for AI providers that don't send browser CORS headers
 * (notably OpenCode Go and OpenAI). Only allowlisted HTTPS hosts are reachable.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname !== '/api/ai') {
      const asset = await env.ASSETS.fetch(request)
      const headers = new Headers(asset.headers)
      headers.set('x-content-type-options', 'nosniff')
      headers.set('referrer-policy', 'strict-origin-when-cross-origin')
      headers.set('x-frame-options', 'SAMEORIGIN')
      headers.set('permissions-policy', 'microphone=(self)')
      return new Response(asset.body, {
        status: asset.status,
        statusText: asset.statusText,
        headers,
      })
    }

    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) {
      return jsonError('Cross-origin access to the Nocta relay is not allowed.', 403)
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }
    if (request.method !== 'POST' && request.method !== 'GET') {
      return jsonError('Method not allowed', 405)
    }

    const target = validateProxyTarget(request.headers.get(RELAY_HEADER))
    if (!target) {
      return jsonError(
        'This AI host is not allowed by the Nocta relay. Disable the relay for a CORS-enabled custom endpoint.',
        403,
      )
    }

    const forwardedHeaders = new Headers()
    for (const name of [
      'authorization',
      'content-type',
      'accept',
      'x-api-key',
      'openai-organization',
      'x-opencode-session',
    ]) {
      const value = request.headers.get(name)
      if (value) forwardedHeaders.set(name, value)
    }
    forwardedHeaders.set('user-agent', 'nocta-calendar/1.0')

    const body =
      request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer()
    if (body && body.byteLength > 20 * 1024 * 1024) {
      return jsonError('Request body too large', 413)
    }

    let upstream: Response
    try {
      upstream = await fetch(target.toString(), {
        method: request.method,
        headers: forwardedHeaders,
        body,
        redirect: 'follow',
      })
    } catch {
      return jsonError('The AI provider could not be reached from the relay.', 502)
    }

    const responseHeaders = new Headers()
    for (const name of [
      'content-type',
      'cache-control',
      'x-request-id',
      'request-id',
      'openai-processing-ms',
      'x-ratelimit-limit-requests',
      'x-ratelimit-remaining-requests',
      'x-ratelimit-reset-requests',
    ]) {
      const value = upstream.headers.get(name)
      if (value) responseHeaders.set(name, value)
    }
    for (const [name, value] of Object.entries(CORS_HEADERS)) responseHeaders.set(name, value)
    responseHeaders.set('x-nocta-relay', '1')

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    })
  },
}
