import mqtt, { type MqttClient } from 'mqtt'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  pbkdf2Sync,
  randomBytes,
  randomUUID
} from 'node:crypto'
import { getSettings, saveSettings } from './settings'
import { importConversations } from './store'
import {
  localConversations,
  localPrefs,
  mergeConversations,
  type SyncPayload
} from './sync'
import type { SyncStatus } from '../shared/types'

const CHUNK_SIZE = 90_000
const PUBLISH_INTERVAL = 15_000

let client: MqttClient | null = null
let currentCode = ''
let currentUrl = ''
let connected = false
let lastError: string | undefined
let lastMessage: string | undefined
let lastSyncAt: number | undefined
let publishTimer: NodeJS.Timeout | null = null
let initialPublishTimer: NodeJS.Timeout | null = null
let publishTask: Promise<void> | null = null
let lastPublishedHash = ''
let lastPublishedChunks = 0
let pendingMeta: { updatedAt: number; chunks: number } | null = null
const pendingChunks = new Map<number, string>()

function accountCode(): string {
  return getSettings().sync.mqttCode.trim()
}

function brokerUrl(): string {
  return getSettings().sync.mqttUrl.trim() || 'wss://broker.hivemq.com:8884/mqtt'
}

function deviceId(): string {
  const settings = getSettings()
  if (settings.sync.mqttDeviceId) return settings.sync.mqttDeviceId
  const id = randomUUID()
  saveSettings({ sync: { ...settings.sync, mqttDeviceId: id } })
  return id
}

function derive(code: string): { topic: string; key: Buffer } {
  const account = createHash('sha256').update(`account:${code}`).digest('hex').slice(0, 32)
  const key = pbkdf2Sync(code, 'assistant-mqtt-v1', 150_000, 32, 'sha256')
  return { topic: `assistant/v1/${account}`, key }
}

function encrypt(value: string, key: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
    cipher.getAuthTag()
  ])
  return JSON.stringify({
    iv: iv.toString('base64'),
    data: data.toString('base64')
  })
}

function decrypt(value: string, key: Buffer): string {
  const raw = JSON.parse(value) as { iv: string; tag?: string; data: string }
  const payload = Buffer.from(raw.data, 'base64')
  const data = raw.tag ? Buffer.concat([payload, Buffer.from(raw.tag, 'base64')]) : payload
  const tag = data.subarray(data.length - 16)
  const ciphertext = data.subarray(0, data.length - 16)
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(raw.iv, 'base64'))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

function payloadHash(payload: SyncPayload): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

function snapshot(): SyncPayload {
  const settings = getSettings()
  return {
    version: 1,
    updatedAt: Date.now(),
    prefs: localPrefs(settings),
    conversations: localConversations()
  }
}

function publishMessage(target: MqttClient, topic: string, value: string): Promise<void> {
  return new Promise((resolve) => {
    target.publish(topic, value, { retain: true, qos: 1 }, (error) => {
      if (error) lastError = error.message
      resolve()
    })
  })
}

async function doPublish(force: boolean): Promise<void> {
  if (!client || !connected) return
  const code = accountCode()
  if (!code) return
  const target = client
  const { topic, key } = derive(code)
  try {
    const payload = snapshot()
    if (!payload.conversations.length) return
    const hash = payloadHash(payload)
    if (!force && hash === lastPublishedHash) return
    const encrypted = encrypt(JSON.stringify(payload), key)
    const chunks: string[] = []
    for (let index = 0; index < encrypted.length; index += CHUNK_SIZE) {
      chunks.push(encrypted.slice(index, index + CHUNK_SIZE))
    }
    const writes: Promise<void>[] = []
    for (let index = 0; index < chunks.length; index++) {
      writes.push(publishMessage(target, `${topic}/chunk/${index}`, chunks[index]))
    }
    for (let index = chunks.length; index < lastPublishedChunks; index++) {
      writes.push(publishMessage(target, `${topic}/chunk/${index}`, ''))
    }
    await Promise.all(writes)
    await publishMessage(
      target,
      `${topic}/meta`,
      JSON.stringify({ updatedAt: payload.updatedAt, chunks: chunks.length })
    )
    lastPublishedChunks = chunks.length
    lastPublishedHash = hash
    lastSyncAt = Date.now()
    lastMessage = 'Отправлено в MQTT'
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
}

function publishSnapshot(force = false): Promise<void> {
  if (publishTask) return publishTask
  publishTask = doPublish(force).finally(() => {
    publishTask = null
  })
  return publishTask
}

function applyRemote(): void {
  if (!pendingMeta || pendingChunks.size < pendingMeta.chunks) return
  const code = accountCode()
  if (!code) return
  const { key } = derive(code)
  try {
    const parts: string[] = []
    for (let index = 0; index < pendingMeta.chunks; index++) {
      const part = pendingChunks.get(index)
      if (part === undefined) return
      parts.push(part)
    }
    const remote = JSON.parse(decrypt(parts.join(''), key)) as SyncPayload
    if (initialPublishTimer) {
      clearTimeout(initialPublishTimer)
      initialPublishTimer = null
    }
    const settings = getSettings()
    const local = localConversations()
    const merged = mergeConversations(local, remote.conversations)
    const remoteIsNewer =
      remote.updatedAt > (settings.sync.localUpdatedAt ?? settings.sync.lastSyncAt ?? 0)
    const prefs = remoteIsNewer ? remote.prefs : localPrefs(settings)
    importConversations(merged)
    saveSettings({
      ui: prefs.ui,
      knowledge: prefs.knowledge,
      chat: prefs.chat,
      voice: prefs.voice,
      sync: {
        ...settings.sync,
        lastSyncAt: Date.now(),
        localUpdatedAt: Date.now()
      }
    })
    pendingMeta = null
    pendingChunks.clear()
    lastSyncAt = Date.now()
    lastMessage = 'Получено из MQTT'
    const mergedPayload: SyncPayload = {
      version: 1,
      updatedAt: Date.now(),
      prefs,
      conversations: merged
    }
    const mergedHash = payloadHash(mergedPayload)
    if (mergedHash !== payloadHash(remote)) {
      // Local had newer conversations: propagate the merged state.
      setTimeout(() => publishSnapshot(true), 800)
    } else {
      lastPublishedHash = mergedHash
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
}

function onMessage(topic: string, payload: Buffer): void {
  const code = accountCode()
  if (!code) return
  const base = derive(code).topic
  if (topic === `${base}/meta`) {
    try {
      const meta = JSON.parse(payload.toString()) as { updatedAt: number; chunks: number }
      if (!meta || !Number.isFinite(meta.chunks)) return
      pendingMeta = { updatedAt: meta.updatedAt, chunks: meta.chunks }
      for (const key of [...pendingChunks.keys()]) {
        if (key >= meta.chunks) pendingChunks.delete(key)
      }
      applyRemote()
    } catch {
      // ignore malformed meta
    }
    return
  }
  const match = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/chunk/(\\d+)$`).exec(
    topic
  )
  if (!match) return
  pendingChunks.set(Number(match[1]), payload.toString())
  applyRemote()
}

function disconnect(): void {
  if (publishTimer) {
    clearInterval(publishTimer)
    publishTimer = null
  }
  if (initialPublishTimer) {
    clearTimeout(initialPublishTimer)
    initialPublishTimer = null
  }
  if (client) {
    try {
      client.end(true)
    } catch {
      // ignore
    }
    client = null
  }
  connected = false
}

export function startMqttSync(): void {
  const settings = getSettings()
  if (!settings.sync.enabled || settings.sync.mode !== 'mqtt') {
    disconnect()
    return
  }
  const code = settings.sync.mqttCode.trim()
  const url = settings.sync.mqttUrl.trim()
  if (!code) return
  if (client && code === currentCode && url === currentUrl) return
  disconnect()
  currentCode = code
  currentUrl = url
  lastError = undefined
  client = mqtt.connect(url, {
    clientId: `assistant-${deviceId().slice(0, 20)}`,
    clean: true,
    reconnectPeriod: 5000,
    connectTimeout: 15_000
  })
  client.on('connect', () => {
    connected = true
    lastError = undefined
    const base = derive(code).topic
    client?.subscribe([`${base}/meta`, `${base}/chunk/+`], { qos: 0 })
    if (initialPublishTimer) clearTimeout(initialPublishTimer)
    initialPublishTimer = setTimeout(() => publishSnapshot(true), 3000)
  })
  client.on('reconnect', () => {
    connected = false
  })
  client.on('close', () => {
    connected = false
  })
  client.on('error', (error) => {
    lastError = error.message
    connected = false
  })
  client.on('message', onMessage)
  publishTimer = setInterval(() => publishSnapshot(false), PUBLISH_INTERVAL)
}

export function stopMqttSync(): void {
  currentCode = ''
  currentUrl = ''
  disconnect()
}

export async function syncMqttNow(): Promise<SyncStatus> {
  startMqttSync()
  const deadline = Date.now() + 10_000
  while (!connected && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  await publishSnapshot(true)
  return getMqttStatus()
}

export function getMqttStatus(): SyncStatus {
  const settings = getSettings()
  return {
    enabled: settings.sync.enabled && settings.sync.mode === 'mqtt',
    folder: settings.sync.mqttUrl,
    syncing: publishTask !== null,
    connected,
    lastSyncAt,
    message: lastMessage,
    error: lastError
  }
}
