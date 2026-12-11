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
const base = path.join(os.tmpdir(), 'opencode', `assistant-mqtt-${Date.now()}`)
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18090
const mqttUrl = process.env.MQTT_TEST_URL || 'ws://127.0.0.1:18887/mqtt'
const code = `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`

const broker = await Aedes.createBroker()
const brokerServer = http.createServer()
const brokerWs = new WebSocketServer({
  server: brokerServer,
  path: '/mqtt',
  handleProtocols: () => 'mqtt'
})
brokerWs.on('connection', (socket) => broker.handle(websocketStream(socket)))
await new Promise((resolve) => brokerServer.listen(18887, '127.0.0.1', resolve))

function profile(name) {
  const dir = path.join(base, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify(
      {
        provider: {
          presetId: 'custom',
          baseUrl: `http://127.0.0.1:${mockPort}/v1`,
          apiKey: 'test-key',
          model: 'mock-model',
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
          mqttUrl,
          mqttCode: code,
          mqttDeviceId: ''
        },
        ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
        onboardingDone: true
      },
      null,
      2
    )
  )
  return dir
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function open(dir, debugPort) {
  const child = spawn(exe, [], {
    env: {
      ...process.env,
      POMOSHCHNIK_USER_DATA: dir,
      POMOSHCHNIK_DEBUG_PORT: String(debugPort),
      POMOSHCHNIK_DISABLE_UPDATES: '1',
      POMOSHCHNIK_RAG_ROOTS: dir
    },
    stdio: ['ignore', 'ignore', 'ignore']
  })
  for (let index = 0; index < 80; index++) {
    try {
      if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) break
    } catch {}
    await wait(300)
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
  const page = browser.contexts().flatMap((context) => context.pages())[0]
  await page.waitForSelector('.app')
  return { child, browser, page }
}
async function close(instance) {
  await instance.browser.close().catch(() => {})
  try {
    spawn('taskkill', ['/PID', String(instance.child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  await wait(800)
}

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'ignore', 'ignore']
})
let a = null
let b = null
let failed = false
try {
  await wait(700)
  a = await open(profile('a'), 9242)
  await a.page.fill('.composer-input', 'MQTT sync hello')
  await a.page.click('.send-button')
  await a.page.waitForFunction(() => document.body.innerText.includes('Готово!'), null, {
    timeout: 90_000
  })
  await a.page.waitForSelector('.send-button:not(.stop)')
  const statusA = await a.page.evaluate(() => window.api.syncNow())
  if (statusA.error) throw new Error(`MQTT publish failed: ${statusA.error}`)
  await wait(1500)
  console.log('mqtt publish OK')
  await close(a)
  a = null

  b = await open(profile('b'), 9243)
  let imported = false
  for (let index = 0; index < 40; index++) {
    const list = await b.page.evaluate(() => window.api.listConversations())
    if (list.some((conversation) => conversation.title.includes('MQTT sync hello'))) {
      imported = true
      break
    }
    await wait(500)
  }
  if (!imported) throw new Error('MQTT conversation was not received')
  console.log('mqtt receive OK')
} catch (error) {
  failed = true
  console.error('MQTT SYNC FAIL:', error)
} finally {
  if (a) await close(a)
  if (b) await close(b)
  try { mock.kill() } catch {}
  await broker.close()
  brokerServer.close()
  await wait(500)
  process.exitCode = failed ? 1 : 0
}
