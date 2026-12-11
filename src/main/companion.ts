import { app } from 'electron'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { dataDir, ensureDir } from './paths'
import { getSettings } from './settings'
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  searchConversations,
  unblockConversation
} from './store'
import { abortAgentRun, startAgentRun, startRegeneration } from './agent/runtime'
import { getModelInfo } from './provider-client'
import type {
  AgentEvent,
  CompanionInfo,
  CompanionSettings,
  SendMessagePayload
} from '../shared/types'

const PAIRING_TTL = 10 * 60 * 1000
const MAX_BODY = 256 * 1024
const MAX_PAIR_FAILURES = 12

interface CompanionState {
  token: string
  pairingCode: string
  pairingExpiresAt: number
}

let server: http.Server | null = null
let actualPort = 0
let lastError: string | undefined
let activeStreams = 0
let pairFailures = 0
let pairFailureWindow = 0

function stateFile(): string {
  return path.join(dataDir(), 'companion.json')
}

function loadState(): CompanionState {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as Partial<CompanionState>
    if (typeof raw.token === 'string' && raw.token) {
      return {
        token: raw.token,
        pairingCode:
          typeof raw.pairingCode === 'string' ? raw.pairingCode : makePairingCode(),
        pairingExpiresAt:
          typeof raw.pairingExpiresAt === 'number'
            ? raw.pairingExpiresAt
            : Date.now() + PAIRING_TTL
      }
    }
  } catch {
    // create below
  }
  return {
    token: randomBytes(32).toString('hex'),
    pairingCode: makePairingCode(),
    pairingExpiresAt: Date.now() + PAIRING_TTL
  }
}

function saveState(state: CompanionState): void {
  ensureDir(dataDir())
  const tmp = `${stateFile()}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
  fs.renameSync(tmp, stateFile())
}

let state: CompanionState | null = null

function stateValue(): CompanionState {
  if (!state) {
    state = loadState()
    saveState(state)
  }
  return state
}

function makePairingCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

function ensurePairingCode(): void {
  const current = stateValue()
  if (Date.now() > current.pairingExpiresAt) {
    state = {
      ...current,
      pairingCode: makePairingCode(),
      pairingExpiresAt: Date.now() + PAIRING_TTL
    }
    saveState(state)
  }
}

function localAddresses(): string[] {
  const result: string[] = []
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) result.push(entry.address)
    }
  }
  return [...new Set(result)]
}

function setCors(response: http.ServerResponse): void {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  response.setHeader('Cache-Control', 'no-store')
}

function sendJson(
  response: http.ServerResponse,
  status: number,
  body: unknown
): void {
  setCors(response)
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function authorized(request: http.IncomingMessage): boolean {
  const header = request.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  return Boolean(token && safeEqual(token, stateValue().token))
}

function readBody(request: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('Request body is too large'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (!chunks.length) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('Invalid JSON'))
      }
    })
    request.on('error', reject)
  })
}

function publicInfo(): CompanionInfo {
  ensurePairingCode()
  const settings = getSettings()
  return {
    enabled: settings.companion.enabled,
    running: Boolean(server),
    port: actualPort || settings.companion.port,
    addresses: localAddresses(),
    pairingCode: stateValue().pairingCode,
    pairingExpiresAt: stateValue().pairingExpiresAt,
    clients: activeStreams,
    error: lastError
  }
}

export function getCompanionInfo(): CompanionInfo {
  return publicInfo()
}

export function rotateCompanionPairingCode(): CompanionInfo {
  const current = stateValue()
  state = {
    ...current,
    pairingCode: makePairingCode(),
    pairingExpiresAt: Date.now() + PAIRING_TTL
  }
  saveState(state)
  return publicInfo()
}

export function resetCompanionAccess(): CompanionInfo {
  state = {
    token: randomBytes(32).toString('hex'),
    pairingCode: makePairingCode(),
    pairingExpiresAt: Date.now() + PAIRING_TTL
  }
  saveState(state)
  return publicInfo()
}

async function handleChat(
  request: http.IncomingMessage,
  response: http.ServerResponse
): Promise<void> {
  let body: Record<string, unknown>
  try {
    body = await readBody(request)
  } catch (error) {
    sendJson(response, 400, {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    })
    return
  }

  const conversationId =
    typeof body.conversationId === 'string' ? body.conversationId : ''
  const text = typeof body.text === 'string' ? body.text : ''
  if (!conversationId || !text.trim()) {
    sendJson(response, 400, { ok: false, error: 'conversationId and text are required' })
    return
  }

  const payload: SendMessagePayload = {
    conversationId,
    text,
    attachments: Array.isArray(body.attachments) ? (body.attachments as any) : [],
    research: body.research === true
  }

  setCors(response)
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  response.write(': connected\n\n')
  activeStreams++

  let finished = false
  let heartbeat: NodeJS.Timeout | null = null
  const finish = (): void => {
    if (finished) return
    finished = true
    if (heartbeat) clearInterval(heartbeat)
    activeStreams = Math.max(0, activeStreams - 1)
    try {
      response.end()
    } catch {
      // already closed
    }
  }

  const emit = (event: AgentEvent): void => {
    if (!response.writableEnded) {
      response.write(`data: ${JSON.stringify(event)}\n\n`)
    }
    if (event.type === 'done' || event.type === 'aborted') finish()
  }

  heartbeat = setInterval(() => {
    if (!response.writableEnded) response.write(': ping\n\n')
  }, 15_000)

  request.on('close', () => {
    if (!finished) {
      abortAgentRun(conversationId)
      finish()
    }
  })

  const result = startAgentRun(payload, emit)
  if (!result.ok) {
    emit({
      type: 'error',
      message: result.error ?? 'Could not start the assistant'
    })
    finish()
  }
}

async function handleRequest(
  request: http.IncomingMessage,
  response: http.ServerResponse
): Promise<void> {
  setCors(response)
  if (request.method === 'OPTIONS') {
    response.writeHead(204)
    response.end()
    return
  }

  const url = new URL(request.url ?? '/', 'http://localhost')
  const pathname = url.pathname

  if (request.method === 'GET' && pathname === '/api/health') {
    sendJson(response, 200, {
      ok: true,
      name: 'Assistant',
      version: app.getVersion()
    })
    return
  }

  if (request.method === 'POST' && pathname === '/api/pair') {
    const now = Date.now()
    if (now - pairFailureWindow > 60_000) {
      pairFailureWindow = now
      pairFailures = 0
    }
    if (pairFailures >= MAX_PAIR_FAILURES) {
      sendJson(response, 429, { ok: false, error: 'Too many attempts. Try again later.' })
      return
    }
    let body: Record<string, unknown>
    try {
      body = await readBody(request)
    } catch {
      sendJson(response, 400, { ok: false, error: 'Invalid request' })
      return
    }
    const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : ''
    ensurePairingCode()
    const current = stateValue()
    if (!code || !safeEqual(code, current.pairingCode)) {
      pairFailures++
      sendJson(response, 401, { ok: false, error: 'Wrong pairing code' })
      return
    }
    pairFailures = 0
    state = {
      ...current,
      pairingCode: makePairingCode(),
      pairingExpiresAt: Date.now() + PAIRING_TTL
    }
    saveState(state)
    sendJson(response, 200, {
      ok: true,
      token: stateValue().token,
      server: {
        name: 'Assistant',
        version: app.getVersion(),
        model: getSettings().provider.model
      }
    })
    return
  }

  if (!authorized(request)) {
    sendJson(response, 401, { ok: false, error: 'Pairing required' })
    return
  }

  if (request.method === 'GET' && pathname === '/api/info') {
    const settings = getSettings()
    const info = getModelInfo(settings.provider)
    sendJson(response, 200, {
      ok: true,
      name: 'Assistant',
      version: app.getVersion(),
      model: settings.provider.model,
      contextWindow: info.contextWindow,
      workspace: settings.workspace
    })
    return
  }

  if (request.method === 'GET' && pathname === '/api/conversations') {
    const query = url.searchParams.get('q') ?? ''
    sendJson(response, 200, {
      ok: true,
      conversations: query ? searchConversations(query) : listConversations()
    })
    return
  }

  if (request.method === 'POST' && pathname === '/api/conversations') {
    sendJson(response, 200, { ok: true, conversation: createConversation() })
    return
  }

  const unblockMatch = /^\/api\/conversations\/([a-zA-Z0-9_-]+)\/unblock$/.exec(pathname)
  if (request.method === 'POST' && unblockMatch) {
    const meta = unblockConversation(unblockMatch[1])
    sendJson(response, 200, { ok: Boolean(meta), conversation: meta })
    return
  }

  const conversationMatch = /^\/api\/conversations\/([a-zA-Z0-9_-]+)$/.exec(pathname)
  if (conversationMatch) {
    const id = conversationMatch[1]
    if (request.method === 'GET') {
      const conversation = getConversation(id)
      if (!conversation) {
        sendJson(response, 404, { ok: false, error: 'Conversation not found' })
        return
      }
      sendJson(response, 200, { ok: true, conversation })
      return
    }
    if (request.method === 'DELETE') {
      sendJson(response, 200, { ok: deleteConversation(id) })
      return
    }
  }

  if (request.method === 'POST' && pathname === '/api/chat') {
    await handleChat(request, response)
    return
  }

  if (request.method === 'POST' && pathname === '/api/chat/abort') {
    let body: Record<string, unknown> = {}
    try {
      body = await readBody(request)
    } catch {
      // ignore
    }
    const conversationId =
      typeof body.conversationId === 'string' ? body.conversationId : ''
    sendJson(response, 200, {
      ok: conversationId ? abortAgentRun(conversationId) : false
    })
    return
  }

  if (request.method === 'POST' && pathname === '/api/chat/regenerate') {
    let body: Record<string, unknown> = {}
    try {
      body = await readBody(request)
    } catch {
      // ignore
    }
    const conversationId =
      typeof body.conversationId === 'string' ? body.conversationId : ''
    if (!conversationId) {
      sendJson(response, 400, { ok: false, error: 'conversationId is required' })
      return
    }

    setCors(response)
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    })
    response.write(': connected\n\n')
    let finished = false
    const finish = (): void => {
      if (finished) return
      finished = true
      try {
        response.end()
      } catch {
        // closed
      }
    }
    const emit = (event: AgentEvent): void => {
      if (!response.writableEnded) {
        response.write(`data: ${JSON.stringify(event)}\n\n`)
      }
      if (event.type === 'done' || event.type === 'aborted') finish()
    }
    request.on('close', () => {
      if (!finished) {
        abortAgentRun(conversationId)
        finish()
      }
    })
    const result = startRegeneration(conversationId, emit)
    if (!result.ok) {
      emit({ type: 'error', message: result.error ?? 'Could not regenerate' })
      finish()
    }
    return
  }

  if (request.method === 'GET' && pathname === '/api/search') {
    const query = url.searchParams.get('q') ?? ''
    sendJson(response, 200, { ok: true, conversations: searchConversations(query) })
    return
  }

  sendJson(response, 404, { ok: false, error: 'Not found' })
}

function listen(instance: http.Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    instance.once('error', reject)
    instance.listen(port, '0.0.0.0', () => {
      instance.off('error', reject)
      const address = instance.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Could not determine the server port'))
        return
      }
      resolve(address.port)
    })
  })
}

export async function startCompanionServer(
  settings: CompanionSettings = getSettings().companion
): Promise<CompanionInfo> {
  if (server) return publicInfo()
  lastError = undefined
  const instance = http.createServer((request, response) => {
    void handleRequest(request, response).catch((error) => {
      console.error('Companion request failed:', error)
      if (!response.headersSent) {
        sendJson(response, 500, { ok: false, error: 'Internal server error' })
      } else {
        try {
          response.end()
        } catch {
          // ignore
        }
      }
    })
  })
  instance.on('clientError', (_error, socket) => {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
  })

  let port = settings.port
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      actualPort = await listen(instance, port)
      server = instance
      ensurePairingCode()
      console.log(`Companion server listening on ${actualPort}`)
      return publicInfo()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
        lastError = error instanceof Error ? error.message : String(error)
        throw error
      }
      port++
    }
  }

  lastError = 'No free port found for the companion server'
  throw new Error(lastError)
}

export async function stopCompanionServer(): Promise<void> {
  if (!server) return
  const instance = server
  server = null
  actualPort = 0
  await new Promise<void>((resolve) => {
    instance.close(() => resolve())
    instance.closeAllConnections?.()
  })
}

export async function restartCompanionServer(): Promise<CompanionInfo> {
  await stopCompanionServer()
  const settings = getSettings()
  if (!settings.companion.enabled) return publicInfo()
  try {
    return await startCompanionServer(settings.companion)
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
    return publicInfo()
  }
}

export function companionTokenForTests(): string {
  return stateValue().token
}
