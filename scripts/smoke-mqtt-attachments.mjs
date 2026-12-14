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
const code = `attach-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const broker = await Aedes.createBroker()
const brokerServer = http.createServer()
const brokerWs = new WebSocketServer({
  server: brokerServer,
  path: '/mqtt',
  handleProtocols: () => 'mqtt'
})
brokerWs.on('connection', (socket) => broker.handle(websocketStream(socket)))
await new Promise((resolve) => brokerServer.listen(18891, '127.0.0.1', resolve))

const base = path.join(os.tmpdir(), 'opencode', `assistant-attach-${Date.now()}`)
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)
function profile(name, deviceId, withAttachment) {
  const dir = path.join(base, name)
  const convDir = path.join(dir, 'conversations')
  fs.mkdirSync(convDir, { recursive: true })
  const now = Date.now()
  let attachment = null
  if (withAttachment) {
    const attachDir = path.join(dir, 'attachments', 'shared')
    fs.mkdirSync(attachDir, { recursive: true })
    const file = path.join(attachDir, 'att1-pixel.png')
    fs.writeFileSync(file, png)
    attachment = {
      id: 'att1',
      name: 'pixel.png',
      path: file,
      size: png.length,
      kind: 'image',
      mime: 'image/png'
    }
  }
  fs.writeFileSync(
    path.join(convDir, 'shared.json'),
    JSON.stringify({
      id: 'shared',
      title: 'Attachment chat',
      createdAt: now,
      updatedAt: now,
      messageCount: 2,
      pinned: false,
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'look',
          createdAt: now - 1000,
          attachments: attachment ? [attachment] : undefined
        },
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
        baseUrl: 'http://127.0.0.1:18095/v1',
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
        mqttUrl: 'ws://127.0.0.1:18891/mqtt',
        mqttCode: code,
        mqttDeviceId: deviceId,
        mqttDeviceName: name,
        knownDevices: ['attach-a', 'attach-b'],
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
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stdout.on('data', (data) => process.stdout.write(`[${path.basename(dir)}] ${data}`))
  child.stderr.on('data', (data) => process.stderr.write(`[${path.basename(dir)}] ${data}`))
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
  a = await open(profile('A', 'attach-a', true), 9277)
  b = await open(profile('B', 'attach-b', false), 9278)
  let received = false
  let filePath = ''
  for (let index = 0; index < 60; index++) {
    const conv = await b.page.evaluate(() => window.api.getConversation('shared'))
    const attachment = conv?.messages?.[0]?.attachments?.[0]
    if (attachment?.path) {
      filePath = attachment.path
      if (fs.existsSync(filePath) && fs.statSync(filePath).size === png.length) {
        received = true
        break
      }
    }
    await wait(500)
  }
  if (!received) {
    const debug = await b.page.evaluate(() => window.api.getConversation('shared'))
    console.log('B conversation:', JSON.stringify(debug).slice(0, 1200))
  }
  console.log('attachment path on B:', filePath)
  console.log('attachment bytes match:', received)
  if (!received) throw new Error('attachment was not synced')
  console.log('ATTACHMENT SYNC OK')
} catch (error) {
  failed = true
  console.error('ATTACHMENT SYNC FAIL:', error)
} finally {
  await close(a)
  await close(b)
  await broker.close()
  brokerServer.close()
  process.exitCode = failed ? 1 : 0
}
