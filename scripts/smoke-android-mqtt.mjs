import { createCipheriv, createDecipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto'
import mqtt from 'mqtt'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import { Aedes } from 'aedes'
import { WebSocketServer } from 'ws'
import websocketStream from 'websocket-stream'
import { chromium } from 'playwright-core'

const code = `android-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const androidUrl = 'ws://10.0.2.2:18886/mqtt'
const localUrl = 'ws://127.0.0.1:18886/mqtt'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
function adb(...args) { return execFileSync('adb', args, { encoding: 'utf8' }).trim() }

const broker = await Aedes.createBroker()
const brokerServer = http.createServer()
const brokerWs = new WebSocketServer({
  server: brokerServer,
  path: '/mqtt',
  handleProtocols: () => 'mqtt'
})
brokerWs.on('connection', (socket) => broker.handle(websocketStream(socket)))
await new Promise((resolve) => brokerServer.listen(18886, '0.0.0.0', resolve))

const account = createHash('sha256').update(`account:${code}`).digest('hex').slice(0, 32)
const key = pbkdf2Sync(code, 'assistant-mqtt-v1', 150000, 32, 'sha256')
const base = `assistant/v2/${account}`

function encrypt(value) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
    cipher.getAuthTag()
  ])
  return JSON.stringify({ iv: iv.toString('base64'), data: data.toString('base64') })
}

function decrypt(value) {
  const raw = JSON.parse(value)
  const combined = Buffer.from(raw.data, 'base64')
  const tag = combined.subarray(combined.length - 16)
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(raw.iv, 'base64'))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(combined.subarray(0, combined.length - 16)), decipher.final()]).toString('utf8')
}

const matter = {
  version: 1,
  updatedAt: Date.now(),
  prefs: { ui: { locale: 'ru' }, chat: { insultGuard: false } },
  conversations: [{
    id: 'android-mqtt-test',
    title: 'MQTT test chat',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messageCount: 2,
    pinned: false,
    messages: [
      { id: 'm1', role: 'user', content: 'hello', createdAt: Date.now() - 1000 },
      { id: 'm2', role: 'assistant', content: 'world', createdAt: Date.now() }
    ]
  }]
}
const encrypted = encrypt(JSON.stringify(matter))
const chunks = []
for (let i = 0; i < encrypted.length; i += 90000) chunks.push(encrypted.slice(i, i + 90000))

const client = mqtt.connect(localUrl, { clientId: `publisher-${Date.now()}`, clean: true })
await new Promise((resolve, reject) => {
  client.on('connect', resolve)
  client.on('error', reject)
})
for (let i = 0; i < chunks.length; i++) {
  client.publish(`${base}/device/node-publisher/chunk/${i}`, chunks[i], { retain: true, qos: 1 })
}
client.publish(
  `${base}/device/node-publisher/meta`,
  encrypt(JSON.stringify({ updatedAt: matter.updatedAt, chunks: chunks.length })),
  { retain: true, qos: 1 }
)
console.log('published to broker')
await wait(1000)

let browser
try {
  adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
  adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
  await wait(2500)
  const unix = adb('shell', 'cat', '/proc/net/unix')
  const m = /@webview_devtools_remote_(\d+)/.exec(unix)
  adb('forward', 'tcp:9246', `localabstract:webview_devtools_remote_${m[1]}`)
  browser = await chromium.connectOverCDP('http://127.0.0.1:9246')
  const page = browser.contexts().flatMap((c) => c.pages())[0]
  page.on('pageerror', (error) => console.log('[pageerror]', error.message))
  const config = {
    mode: 'standalone',
    presetId: 'custom',
    baseUrl: 'http://10.0.2.2:9/v1',
    apiKey: 'x',
    model: 'mock-model',
    serverUrl: '',
    token: '',
    locale: 'ru',
    syncServerUrl: '',
    syncEmail: '',
    syncPassword: '',
    syncToken: '',
    syncKdfSalt: '',
    syncLastVersion: 0,
    mqttUrl: androidUrl,
    mqttCode: code,
    mqttDeviceId: 'android-mqtt-device',
    mqttDeviceName: 'Android test',
    knownDevices: [],
    lastDecisionAt: 0,
    mqttUpdatedAt: 0,
    insultGuard: false
  }
  await page.evaluate((config) => {
    localStorage.clear()
    localStorage.setItem('assistant.config', JSON.stringify(config))
  }, config)
  await page.reload()
  await page.waitForSelector('.composer textarea')
  let chats = []
  for (let i = 0; i < 60; i++) {
    chats = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.chats') ?? '[]'))
    if (chats.some((c) => c.title.includes('MQTT test chat'))) break
    await wait(1000)
  }
  console.log('chats', chats.map((c) => c.title))
  if (!chats.some((c) => c.title.includes('MQTT test chat'))) throw new Error('not received')

  const before = Date.now()
  const subscriber = mqtt.connect(localUrl, { clientId: `android-sub-${Date.now()}`, clean: true })
  await new Promise((resolve, reject) => {
    subscriber.on('connect', resolve)
    subscriber.on('error', reject)
  })
  const metaTopic = `${base}/device/android-mqtt-device/meta`
  subscriber.subscribe(metaTopic, { qos: 1 })
  const received = new Promise((resolve) => {
    subscriber.on('message', (topic, payload) => {
      if (topic !== metaTopic) return
      try {
        const meta = JSON.parse(decrypt(payload.toString()))
        if (meta.updatedAt >= before) resolve(meta.updatedAt)
      } catch {
        // ignore malformed meta
      }
    })
  })
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.topbar-actions button')]
    buttons[buttons.length - 1]?.click()
  })
  await wait(800)
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === 'Отправить'
    )
    button?.click()
  })
  const updatedAt = await Promise.race([received, wait(25_000).then(() => 0)])
  subscriber.end(true)
  if (!updatedAt || updatedAt < before) throw new Error('publish from Android was not received')
  console.log('ANDROID MQTT OK')
} catch (e) {
  console.error('FAIL', e)
  process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  client.end(true)
  await broker.close()
  brokerServer.close()
  await wait(300)
}
