import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { RELAY_HEADER, validateProxyTarget } from './shared/aiProxy.ts'

function aiRelayPlugin(): Plugin {
  return {
    name: 'nocta-ai-relay',
    configureServer(server) {
      server.middlewares.use('/api/ai', async (req, res) => {
        const allowedHeaders = {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers':
            'authorization, content-type, x-nocta-target, x-opencode-session',
        }
        if (req.method === 'OPTIONS') {
          res.writeHead(204, allowedHeaders)
          res.end()
          return
        }
        if (req.method !== 'POST' && req.method !== 'GET') {
          res.writeHead(405, { ...allowedHeaders, 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'Method not allowed' } }))
          return
        }
        const target = validateProxyTarget(req.headers[RELAY_HEADER] as string | undefined)
        if (!target) {
          res.writeHead(403, { ...allowedHeaders, 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'AI host not allowed by the local relay.' } }))
          return
        }

        const chunks: Buffer[] = []
        let size = 0
        for await (const chunk of req) {
          size += chunk.length
          if (size > 20 * 1024 * 1024) {
            res.writeHead(413, allowedHeaders)
            res.end()
            return
          }
          chunks.push(Buffer.from(chunk))
        }
        const body = chunks.length ? Buffer.concat(chunks) : undefined
        const headers = new Headers()
        for (const name of [
          'authorization',
          'content-type',
          'accept',
          'x-api-key',
          'openai-organization',
          'x-opencode-session',
        ]) {
          const value = req.headers[name]
          if (typeof value === 'string') headers.set(name, value)
        }
        headers.set('user-agent', 'nocta-calendar/1.0')

        try {
          const upstream = await fetch(target.toString(), {
            method: req.method,
            headers,
            body: req.method === 'GET' ? undefined : body,
            redirect: 'follow',
          })
          const responseHeaders: Record<string, string> = { ...allowedHeaders }
          const contentType = upstream.headers.get('content-type')
          if (contentType) responseHeaders['content-type'] = contentType
          responseHeaders['x-nocta-relay'] = '1'
          res.writeHead(upstream.status, responseHeaders)
          const buffer = Buffer.from(await upstream.arrayBuffer())
          res.end(buffer)
        } catch {
          res.writeHead(502, { ...allowedHeaders, 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'The AI provider could not be reached.' } }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), aiRelayPlugin()],
  server: {
    port: 5173,
  },
})
