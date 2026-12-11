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
const base = path.join(os.tmpdir(), 'opencode', `assistant-choice-${Date.now()}`)
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mqttUrl = process.env.MQTT_TEST_URL || 'ws://127.0.0.1:18885/mqtt'
const code = `choice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const broker = await Aedes.createBroker()
const brokerServer = http.createServer()
const brokerWs = new WebSocketServer({
  server: brokerServer,
  path: '/mqtt',
  handleProtocols: () => 'mqtt'
})
brokerWs.on('connection', (socket) => broker.handle(websocketStream(socket)))
await new Promise((resolve) => brokerServer.listen(18885, '127.0.0.1', resolve))
console.log('local mqtt broker on', mqttUrl)

function profile(name, title, deviceId) {
  const dir = path.join(base, name)
  fs.mkdirSync(path.join(dir, 'conversations'), { recursive: true })
  const now = Date.now()
  const conversation = {
    id: name === 'Device A' ? 'chat-device-a' : 'chat-device-b',
    title,
    createdAt: now,
    updatedAt: now,
    messageCount: 2,
    pinned: false,
    messages: [
      { id: 'm1', role: 'user', content: `Hello from ${name}`, createdAt: now - 1000 },
      { id: 'm2', role: 'assistant', content: `Answer from ${name}`, createdAt: now }
    ]
  }
  fs.writeFileSync(
    path.join(dir, 'conversations', `${conversation.id}.json`),
    JSON.stringify(conversation, null, 2),
    'utf8'
  )
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify(
      {
        provider: {
          presetId: 'custom',
          baseUrl: 'http://127.0.0.1:18099/v1',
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
          mqttUrl,
          mqttCode: code,
          mqttDeviceId: deviceId,
          mqttDeviceName: name,
          knownDevices: [],
          lastDecisionAt: 0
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

async function open(dir, debugPort) {
  const child = spawn(exe, [], {
    env: {
      ...process.env,
      POMOSHCHNIK_USER_DATA: dir,
      POMOSHCHNIK_DEBUG_PORT: String(debugPort),
      POMOSHCHNIK_DISABLE_UPDATES: '1'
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
  await instance?.browser.close().catch(() => {})
  if (instance?.child) {
    try {
      spawn('taskkill', ['/PID', String(instance.child.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {}
  }
  await wait(800)
}

const dirA = profile('Device A', 'Chat from A', 'device-a-111111111111')
const dirB = profile('Device B', 'Chat from B', 'device-b-222222222222')
let a = null
let b = null
let failed = false
try {
  a = await open(dirA, 9261)
  b = await open(dirB, 9262)

  let choiceA = null
  let choiceB = null
  for (let index = 0; index < 60; index++) {
    choiceA = await a.page.evaluate(() => window.api.getSyncChoice())
    choiceB = await b.page.evaluate(() => window.api.getSyncChoice())
    if (choiceA?.open && choiceB?.open) break
    await wait(500)
  }
  console.log('choice A open:', choiceA?.open, 'devices:', choiceA?.devices?.map((d) => d.name))
  console.log('choice B open:', choiceB?.open, 'devices:', choiceB?.devices?.map((d) => d.name))
  if (!choiceA?.open || !choiceB?.open) throw new Error('choice dialog did not open on both devices')
  console.log('dialog visible A:', await a.page.evaluate(() => Boolean(document.querySelector('.sync-choice'))))
  console.log('dialog visible B:', await b.page.evaluate(() => Boolean(document.querySelector('.sync-choice'))))

  const target = choiceA.devices.find((device) => device.id !== 'device-a-111111111111')
  if (!target) throw new Error('other device is missing in the choice list')
  console.log('choosing source:', target.id)
  await a.page.evaluate((source) => window.api.syncChoose(source), target.id)

  let done = false
  let titlesA = []
  let titlesB = []
  for (let index = 0; index < 60; index++) {
    titlesA = (await a.page.evaluate(() => window.api.listConversations())).map((c) => c.title)
    titlesB = (await b.page.evaluate(() => window.api.listConversations())).map((c) => c.title)
    if (titlesA.length === 1 && titlesA[0] === 'Chat from B' && titlesB.length === 1 && titlesB[0] === 'Chat from B') {
      done = true
      break
    }
    await wait(500)
  }
  console.log('titles A:', titlesA, 'titles B:', titlesB)
  if (!done) throw new Error('devices did not take chats from the chosen device')
  const afterA = await a.page.evaluate(() => window.api.getSyncChoice())
  const afterB = await b.page.evaluate(() => window.api.getSyncChoice())
  console.log('choice closed A:', !afterA?.open, 'B:', !afterB?.open)
  if (afterA?.open || afterB?.open) throw new Error('choice dialog did not close everywhere')
  const settingsB = await b.page.evaluate(() => window.api.getSettings())
  console.log('known devices B:', settingsB.sync.knownDevices, 'decision:', Boolean(settingsB.sync.lastDecisionAt))
  console.log('MQTT CHOICE OK')
} catch (error) {
  failed = true
  console.error('MQTT CHOICE FAIL:', error)
} finally {
  await close(a)
  await close(b)
  await broker.close()
  brokerServer.close()
  process.exitCode = failed ? 1 : 0
}
