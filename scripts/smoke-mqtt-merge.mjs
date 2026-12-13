import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Aedes } from 'aedes'
import { WebSocketServer } from 'ws'
import websocketStream from 'websocket-stream'
import { chromium } from 'playwright-core'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const code = `merge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const broker = await Aedes.createBroker()
const brokerServer = http.createServer()
const brokerWs = new WebSocketServer({
  server: brokerServer,
  path: '/mqtt',
  handleProtocols: () => 'mqtt'
})
brokerWs.on('connection', (socket) => broker.handle(websocketStream(socket)))
await new Promise((resolve) => brokerServer.listen(18890, '127.0.0.1', resolve))

const base = path.join(os.tmpdir(), 'opencode', `assistant-merge-${Date.now()}`)
function profile(name, deviceId, message) {
  const dir = path.join(base, name)
  fs.mkdirSync(path.join(dir, 'conversations'), { recursive: true })
  const now = Date.now()
  fs.writeFileSync(
    path.join(dir, 'conversations', 'shared.json'),
    JSON.stringify({
      id: 'shared',
      title: 'Shared',
      createdAt: now,
      updatedAt: now,
      messageCount: 1,
      pinned: false,
      messages: [{ id: message.id, role: 'user', content: message.text, createdAt: now }]
    }),
    'utf8'
  )
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({
      provider: {
        presetId: 'custom',
        baseUrl: 'http://127.0.0.1:18096/v1',
        apiKey: 'test',
        model: 'mock',
        temperature: 0.4
      },
      workspace: path.join(dir, 'workspace'),
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      chat: { insultGuard: false, blockMinutes: 10 },
      sync: {
        enabled: true,
        mode: 'mqtt',
        folder: '',
        passphrase: '',
        serverUrl: '',
        email: '',
        password: '',
        token: '',
        kdfSalt: '',
        lastVersion: 0,
        mqttUrl: 'ws://127.0.0.1:18890/mqtt',
        mqttCode: code,
        mqttDeviceId: deviceId,
        mqttDeviceName: name,
        knownDevices: ['merge-a', 'merge-b'],
        lastDecisionAt: Date.now()
      },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: true
    }),
    null,
    2
  )
  return dir
}
async function open(dir, port) {
  const child = spawn(exe, [], {
    env: {
      ...process.env,
      POMOSHCHNIK_USER_DATA: dir,
      POMOSHCHNIK_DEBUG_PORT: String(port),
      POMOSHCHNIK_DISABLE_UPDATES: '1'
    },
    stdio: ['ignore', 'ignore', 'ignore']
  })
  for (let index = 0; index < 80; index++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break
    } catch {}
    await wait(300)
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const page = browser.contexts().flatMap((context) => context.pages())[0]
  await page.waitForSelector('.app')
  return { child, browser, page }
}
async function close(instance) {
  await instance?.browser.close().catch(() => {})
  if (instance?.child) {
    try {
      spawn('taskkill', ['/PID', String(instance.child.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {}
  }
  await wait(700)
}

let a = null
let b = null
let failed = false
try {
  a = await open(profile('A', 'merge-a', { id: 'msg-a', text: 'Message from A' }), 9273)
  b = await open(profile('B', 'merge-b', { id: 'msg-b', text: 'Message from B' }), 9274)
  let merged = false
  let countA = 0
  let countB = 0
  for (let index = 0; index < 60; index++) {
    const convA = await a.page.evaluate(() => window.api.getConversation('shared'))
    const convB = await b.page.evaluate(() => window.api.getConversation('shared'))
    countA = convA?.messages.length ?? 0
    countB = convB?.messages.length ?? 0
    const textA = (convA?.messages ?? []).map((m) => m.content).join('|')
    const textB = (convB?.messages ?? []).map((m) => m.content).join('|')
    if (
      countA === 2 &&
      countB === 2 &&
      textA.includes('Message from A') &&
      textA.includes('Message from B') &&
      textB.includes('Message from A') &&
      textB.includes('Message from B')
    ) {
      merged = true
      break
    }
    await wait(500)
  }
  console.log('messages A:', countA, 'B:', countB)
  if (!merged) throw new Error('messages were not merged')
  console.log('MESSAGE MERGE OK')
} catch (error) {
  failed = true
  console.error('MESSAGE MERGE FAIL:', error)
} finally {
  await close(a)
  await close(b)
  await broker.close()
  brokerServer.close()
  process.exitCode = failed ? 1 : 0
}
