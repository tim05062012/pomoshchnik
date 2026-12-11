import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Aedes } from 'aedes'
import { WebSocketServer } from 'ws'
import websocketStream from 'websocket-stream'
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const code = `android-choice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const androidId = 'android-choice-device'
const desktopId = 'desktop-choice-device'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()

const broker = await Aedes.createBroker()
const brokerServer = http.createServer()
const brokerWs = new WebSocketServer({
  server: brokerServer,
  path: '/mqtt',
  handleProtocols: () => 'mqtt'
})
brokerWs.on('connection', (socket) => broker.handle(websocketStream(socket)))
await new Promise((resolve) => brokerServer.listen(18888, '0.0.0.0', resolve))

const desktopDir = path.join(os.tmpdir(), 'opencode', `assistant-android-choice-${Date.now()}`)
fs.mkdirSync(path.join(desktopDir, 'conversations'), { recursive: true })
const now = Date.now()
fs.writeFileSync(
  path.join(desktopDir, 'conversations', 'desktop-chat.json'),
  JSON.stringify({
    id: 'desktop-chat',
    title: 'Desktop chat',
    createdAt: now,
    updatedAt: now,
    messageCount: 2,
    pinned: false,
    messages: [
      { id: 'm1', role: 'user', content: 'from desktop', createdAt: now - 1000 },
      { id: 'm2', role: 'assistant', content: 'ok', createdAt: now }
    ]
  }),
  'utf8'
)
fs.writeFileSync(
  path.join(desktopDir, 'settings.json'),
  JSON.stringify({
    provider: {
      presetId: 'custom',
      baseUrl: 'http://127.0.0.1:18098/v1',
      apiKey: 'test',
      model: 'mock',
      temperature: 0.4
    },
    workspace: path.join(desktopDir, 'workspace'),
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
      mqttUrl: 'ws://127.0.0.1:18888/mqtt',
      mqttCode: code,
      mqttDeviceId: desktopId,
      mqttDeviceName: 'Desktop PC',
      knownDevices: [],
      lastDecisionAt: 0
    },
    ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
    onboardingDone: true
  }),
  null,
  2
)

let child = null
let browser = null
try {
  child = spawn(exe, [], {
    env: {
      ...process.env,
      POMOSHCHNIK_USER_DATA: desktopDir,
      POMOSHCHNIK_DEBUG_PORT: '9271',
      POMOSHCHNIK_DISABLE_UPDATES: '1'
    },
    stdio: ['ignore', 'ignore', 'ignore']
  })
  for (let index = 0; index < 80; index++) {
    try {
      if ((await fetch('http://127.0.0.1:9271/json/version')).ok) break
    } catch {}
    await wait(300)
  }
  browser = await chromium.connectOverCDP('http://127.0.0.1:9271')
  const desktop = browser.contexts().flatMap((context) => context.pages())[0]
  await desktop.waitForSelector('.app')

  adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
  adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
  await wait(2500)
  const unix = adb('shell', 'cat', '/proc/net/unix')
  const m = /@webview_devtools_remote_(\d+)/.exec(unix)
  adb('forward', 'tcp:9272', `localabstract:webview_devtools_remote_${m[1]}`)
  const androidBrowser = await chromium.connectOverCDP('http://127.0.0.1:9272')
  const android = androidBrowser.contexts().flatMap((context) => context.pages())[0]
  const chat = {
    id: 'android-chat',
    title: 'Android chat',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messageCount: 2,
    pinned: false,
    blockedUntil: undefined,
    messages: [
      { id: 'a1', role: 'user', content: 'from android', createdAt: Date.now() - 1000 },
      { id: 'a2', role: 'assistant', content: 'ok', createdAt: Date.now() }
    ]
  }
  await android.evaluate(
    ({ config, chat }) => {
      localStorage.clear()
      localStorage.setItem('assistant.config', JSON.stringify(config))
      localStorage.setItem('assistant.chats', JSON.stringify([chat]))
    },
    {
      config: {
        mode: 'standalone',
        presetId: 'custom',
        baseUrl: 'http://10.0.2.2:9/v1',
        apiKey: 'x',
        model: 'mock',
        serverUrl: '',
        token: '',
        locale: 'en',
        syncServerUrl: '',
        syncEmail: '',
        syncPassword: '',
        syncToken: '',
        syncKdfSalt: '',
        syncLastVersion: 0,
        mqttUrl: 'ws://10.0.2.2:18888/mqtt',
        mqttCode: code,
        mqttDeviceId: androidId,
        mqttDeviceName: 'Android Phone',
        knownDevices: [],
        lastDecisionAt: 0,
        mqttUpdatedAt: 0,
        insultGuard: false
      },
      chat
    }
  )
  await android.reload()
  await android.waitForSelector('.composer textarea')

  let desktopChoice = null
  let androidChoiceOpen = false
  for (let index = 0; index < 60; index++) {
    desktopChoice = await desktop.evaluate(() => window.api.getSyncChoice())
    androidChoiceOpen = await android.evaluate(() => Boolean(document.querySelector('.sync-dialog')))
    if (desktopChoice?.open && androidChoiceOpen) break
    await wait(500)
  }
  console.log('desktop choice:', desktopChoice?.devices?.map((d) => d.name))
  console.log('android dialog:', androidChoiceOpen)
  if (!desktopChoice?.open || !androidChoiceOpen) {
    throw new Error('choice dialog did not appear on both devices')
  }
  const target = desktopChoice.devices.find((device) => device.id === androidId)
  if (!target) throw new Error('Android device is missing from the choice list')
  await desktop.evaluate((source) => window.api.syncChoose(source), target.id)

  let desktopTitles = []
  let androidTitles = []
  let done = false
  for (let index = 0; index < 60; index++) {
    desktopTitles = (
      await desktop.evaluate(() => window.api.listConversations())
    ).map((c) => c.title)
    androidTitles = await android.evaluate(() =>
      JSON.parse(localStorage.getItem('assistant.chats') ?? '[]').map((c) => c.title)
    )
    if (
      desktopTitles.length === 1 &&
      desktopTitles[0] === 'Android chat' &&
      androidTitles.length === 1 &&
      androidTitles[0] === 'Android chat'
    ) {
      done = true
      break
    }
    await wait(500)
  }
  console.log('desktop titles:', desktopTitles)
  console.log('android titles:', androidTitles)
  if (!done) throw new Error('devices did not take chats from Android')
  const afterDesktop = await desktop.evaluate(() => window.api.getSyncChoice())
  const afterAndroid = await android.evaluate(() =>
    Boolean(document.querySelector('.sync-dialog'))
  )
  console.log('dialogs closed:', !afterDesktop?.open, !afterAndroid)
  if (afterDesktop?.open || afterAndroid) throw new Error('dialog did not close')
  console.log('ANDROID CHOICE OK')
  await androidBrowser.close().catch(() => {})
} catch (error) {
  console.error('ANDROID CHOICE FAIL:', error)
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  if (child) {
    try {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {}
  }
  await broker.close()
  brokerServer.close()
  await wait(500)
}
