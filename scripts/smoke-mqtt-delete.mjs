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
const code = `delete-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const broker = await Aedes.createBroker()
const brokerServer = http.createServer()
const brokerWs = new WebSocketServer({
  server: brokerServer,
  path: '/mqtt',
  handleProtocols: () => 'mqtt'
})
brokerWs.on('connection', (socket) => broker.handle(websocketStream(socket)))
await new Promise((resolve) => brokerServer.listen(18889, '127.0.0.1', resolve))

const base = path.join(os.tmpdir(), 'opencode', `assistant-delete-${Date.now()}`)
function profile(name, deviceId) {
  const dir = path.join(base, name)
  fs.mkdirSync(path.join(dir, 'conversations'), { recursive: true })
  const now = Date.now()
  fs.writeFileSync(
    path.join(dir, 'conversations', 'shared-chat.json'),
    JSON.stringify({
      id: 'shared-chat',
      title: 'Shared chat',
      createdAt: now,
      updatedAt: now,
      messageCount: 2,
      pinned: false,
      messages: [
        { id: 'm1', role: 'user', content: 'hello', createdAt: now - 1000 },
        { id: 'm2', role: 'assistant', content: 'ok', createdAt: now }
      ]
    }),
    'utf8'
  )
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({
      provider: {
        presetId: 'custom',
        baseUrl: 'http://127.0.0.1:18097/v1',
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
        mqttUrl: 'ws://127.0.0.1:18889/mqtt',
        mqttCode: code,
        mqttDeviceId: deviceId,
        mqttDeviceName: name,
        knownDevices: ['device-a', 'device-b'],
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
  a = await open(profile('Device A', 'device-a'), 9265)
  b = await open(profile('Device B', 'device-b'), 9266)
  await wait(6000)
  console.log('before A:', (await a.page.evaluate(() => window.api.listConversations())).length)
  console.log('before B:', (await b.page.evaluate(() => window.api.listConversations())).length)
  await a.page.evaluate(() => window.api.deleteConversation('shared-chat'))
  let removed = false
  let bDeleted = {}
  for (let index = 0; index < 40; index++) {
    const listA = await a.page.evaluate(() => window.api.listConversations())
    const listB = await b.page.evaluate(() => window.api.listConversations())
    bDeleted = (await b.page.evaluate(() => window.api.getSettings())).sync.deletedChats ?? {}
    if (listA.length === 0 && listB.length === 0) {
      removed = true
      break
    }
    await wait(500)
  }
  console.log('removed everywhere:', removed)
  console.log('tombstone on B:', Boolean(bDeleted['shared-chat']))
  if (!removed || !bDeleted['shared-chat']) throw new Error('deletion did not propagate')
  console.log('MQTT DELETE OK')
} catch (error) {
  failed = true
  console.error('MQTT DELETE FAIL:', error)
} finally {
  await close(a)
  await close(b)
  await broker.close()
  brokerServer.close()
  process.exitCode = failed ? 1 : 0
}
