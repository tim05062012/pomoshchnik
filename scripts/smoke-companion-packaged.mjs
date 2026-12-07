import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
const profile = path.join(os.tmpdir(), 'opencode', `assistant-companion-${Date.now()}`)
const workspace = path.join(profile, 'workspace')
const exePath = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18082
const companionPort = 47831
const debugPort = 9232

if (!fs.existsSync(exePath)) throw new Error(`Нет собранного приложения: ${exePath}`)

fs.mkdirSync(workspace, { recursive: true })
fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'custom',
        baseUrl: `http://127.0.0.1:${mockPort}/v1`,
        apiKey: 'test-key',
        model: 'mock-model',
        temperature: 0.4
      },
      search: { tavilyKey: '', braveKey: '', searxUrl: '' },
      workspace,
      mcpServers: [],
      plugins: [],
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      companion: { enabled: true, port: companionPort },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: true
    },
    null,
    2
  )
)

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(url, timeoutMs = 60_000, options) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, options)
      if (response.ok) return response
    } catch {
      // not ready
    }
    await wait(400)
  }
  return null
}

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  cwd: root,
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'pipe', 'pipe']
})
mock.stdout.on('data', (data) => process.stdout.write(`[mock] ${data}`))
mock.stderr.on('data', (data) => process.stderr.write(`[mock] ${data}`))

const appProcess = spawn(exePath, [], {
  cwd: path.dirname(exePath),
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: profile,
    POMOSHCHNIK_DEBUG_PORT: String(debugPort),
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
appProcess.stdout.on('data', (data) => process.stdout.write(`[app] ${data}`))
appProcess.stderr.on('data', (data) => process.stderr.write(`[app] ${data}`))

let failed = false
try {
  if (!(await waitFor(`http://127.0.0.1:${mockPort}/v1/models`, 20_000))) {
    throw new Error('Mock server did not start')
  }
  const health = await waitFor(`http://127.0.0.1:${companionPort}/api/health`, 60_000)
  if (!health) throw new Error('Companion server did not start')
  const healthJson = await health.json()
  if (healthJson.name !== 'Assistant') throw new Error('Unexpected health payload')

  let code = ''
  for (let index = 0; index < 50; index++) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(profile, 'companion.json'), 'utf8'))
      if (raw.pairingCode) {
        code = raw.pairingCode
        break
      }
    } catch {
      // not written yet
    }
    await wait(200)
  }
  if (!code) throw new Error('Pairing code was not created')

  const wrong = await fetch(`http://127.0.0.1:${companionPort}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: '000000' })
  })
  if (wrong.status !== 401) throw new Error('Wrong pairing code was accepted')

  const paired = await fetch(`http://127.0.0.1:${companionPort}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code })
  })
  if (!paired.ok) throw new Error(`Pairing failed: HTTP ${paired.status}`)
  const pairData = await paired.json()
  if (!pairData.token) throw new Error('Pairing returned no token')
  const auth = { Authorization: `Bearer ${pairData.token}` }

  const unauthorized = await fetch(`http://127.0.0.1:${companionPort}/api/conversations`)
  if (unauthorized.status !== 401) throw new Error('Conversations are not protected')

  const created = await fetch(`http://127.0.0.1:${companionPort}/api/conversations`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: '{}'
  })
  if (!created.ok) throw new Error(`Could not create a conversation: ${created.status}`)
  const createdData = await created.json()
  const conversationId = createdData.conversation?.id
  if (!conversationId) throw new Error('Conversation id is missing')

  const chat = await fetch(`http://127.0.0.1:${companionPort}/api/chat`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversationId,
      text: 'Hello from the phone',
      attachments: []
    })
  })
  if (!chat.ok) throw new Error(`Chat failed: HTTP ${chat.status}`)
  const reader = chat.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let doneMessage = null
  let sawText = false
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload) continue
      const event = JSON.parse(payload)
      if (event.type === 'text-delta' && event.text) sawText = true
      if (event.type === 'done') doneMessage = event.message
      if (event.type === 'error') throw new Error(`Agent error: ${event.message}`)
    }
  }
  if (!sawText) throw new Error('Chat stream had no text deltas')
  if (!doneMessage?.content) throw new Error('Chat stream had no final message')

  const loaded = await fetch(
    `http://127.0.0.1:${companionPort}/api/conversations/${conversationId}`,
    { headers: auth }
  )
  const loadedData = await loaded.json()
  const messages = loadedData.conversation?.messages ?? []
  if (messages.length < 2) throw new Error('Conversation did not persist both messages')

  console.log('COMPANION SMOKE OK')
  console.log('paired model:', pairData.server?.model)
  console.log('chat answer:', String(doneMessage.content).slice(0, 120))
} catch (error) {
  failed = true
  console.error('COMPANION SMOKE FAIL:', error)
} finally {
  try {
    spawn('taskkill', ['/PID', String(appProcess.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    // ignore
  }
  try {
    spawn('taskkill', ['/PID', String(mock.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    // ignore
  }
  await wait(800)
  process.exitCode = failed ? 1 : 0
}
