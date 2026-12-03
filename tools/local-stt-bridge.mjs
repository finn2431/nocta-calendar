#!/usr/bin/env node
/**
 * Tiny local OpenAI-compatible /audio/transcriptions bridge for Hex or
 * Superwhisper. It accepts the multipart form from Nocta, writes the audio to a
 * temp file, invokes the local CLI, and returns { text }.
 *
 * Usage:
 *   STT_PROVIDER=hex node tools/local-stt-bridge.mjs
 *   STT_PROVIDER=superwhisper node tools/local-stt-bridge.mjs
 *
 * Then set in Nocta → Settings → AI:
 *   Voice engine: Cloud — recorded
 *   Transcription endpoint: http://127.0.0.1:4666/v1
 *   Transcription model: hex  (or superwhisper)
 *
 * Requirements: Node 22+, Hex (`hex` on PATH) or Superwhisper + its CLI.
 * The local bridge has no auth; it listens on loopback only.
 */
import http from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const execFileAsync = promisify(execFile)
const portArgIndex = process.argv.indexOf('--port')
const PORT = Number(portArgIndex !== -1 ? process.argv[portArgIndex + 1] : process.env.PORT || 4666)
const HOST = '127.0.0.1'
const DEFAULT_PROVIDER = (process.env.STT_PROVIDER || 'hex').toLowerCase()

function headers(extra = {}) {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400',
    ...extra,
  }
}

function send(res, status, payload) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload)
  res.writeHead(status, headers({ 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }))
  res.end(body)
}

function providerFor(model) {
  const value = `${model || ''} ${DEFAULT_PROVIDER}`.toLowerCase()
  if (value.includes('superwhisper')) return 'superwhisper'
  return 'hex'
}

async function transcribe(req) {
  // Build a web Request from the Node stream so Node's own multipart parser
  // can read the FormData sent by the browser.
  const webRequest = new Request(`http://${HOST}:${PORT}/v1/audio/transcriptions`, {
    method: 'POST',
    headers: req.headers,
    body: req,
    duplex: 'half',
  })
  const form = await webRequest.formData()
  const file = form.get('file')
  if (!(file instanceof File) || !file.size) throw new Error('No audio file received.')
  const model = String(form.get('model') || '')
  const provider = providerFor(model)
  const extension = (file.name.split('.').pop() || 'webm').replace(/[^a-z0-9]/gi, '')
  const dir = await mkdtemp(path.join(tmpdir(), 'nocta-stt-'))
  const audioPath = path.join(dir, `dictation.${extension || 'webm'}`)

  try {
    await writeFile(audioPath, Buffer.from(await file.arrayBuffer()))
    const binary = provider === 'superwhisper' ? 'superwhisper' : 'hex'
    const { stdout, stderr } = await execFileAsync(binary, ['transcribe', audioPath], {
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    })
    const text = String(stdout || '').trim()
    if (!text) {
      throw new Error(
        `${binary} returned an empty transcript${stderr ? `: ${String(stderr).slice(0, 240)}` : ''}`,
      )
    }
    return { text }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, headers())
    res.end()
    return
  }
  if (req.method === 'GET' && req.url?.startsWith('/health')) {
    send(res, 200, { ok: true, provider: DEFAULT_PROVIDER })
    return
  }
  if (req.method === 'POST' && req.url?.startsWith('/v1/audio/transcriptions')) {
    try {
      send(res, 200, await transcribe(req))
    } catch (error) {
      send(res, 500, { error: { message: error.message || 'Transcription failed.' } })
    }
    return
  }
  send(res, 404, { error: { message: 'Not found' } })
})

server.listen(PORT, HOST, () => {
  console.log(`Nocta local STT bridge listening at http://${HOST}:${PORT}/v1`)
  console.log(`Provider: ${DEFAULT_PROVIDER} (model name can override: hex / superwhisper)`)
})
