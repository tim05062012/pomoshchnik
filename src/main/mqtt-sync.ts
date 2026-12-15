import mqtt, { type MqttClient } from 'mqtt'
import os from 'node:os'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  pbkdf2Sync,
  randomBytes,
  randomUUID
} from 'node:crypto'
import { getSettings, saveSettings } from './settings'
import { deleteConversation, importConversations, replaceConversations } from './store'
import {
  applyDeletions,
  localConversations,
  localPrefs,
  mergeConversations,
  mergeDeleted,
  type SyncPayload
} from './sync'
import { hydrateConversations, serializeConversations } from './sync-attachments'
import type { SyncChoiceState, SyncDevice, SyncStatus } from '../shared/types'

const CHUNK_SIZE = 90_000
const PUBLISH_INTERVAL = 15_000
const PRESENCE_INTERVAL = 15_000
const PRESENCE_TTL = 90_000
const DECISION_WAIT = 15_000

let client: MqttClient | null = null
let currentCode = ''
let currentUrl = ''
let connected = false
let lastError: string | undefined
let lastMessage: string | undefined
let lastSyncAt: number | undefined
let publishTimer: NodeJS.Timeout | null = null
let presenceTimer: NodeJS.Timeout | null = null
let initialPublishTimer: NodeJS.Timeout | null = null
let publishTask: Promise<void> | null = null
let lastPublishedChunks = 0
let lastPublishedContent = ''

interface RemoteSnapshot {
  updatedAt: number
  chunks: number
  parts: Map<number, string>
}

interface Device extends SyncDevice {
  lastSeen: number
}

const devices = new Map<string, Device>()
let remoteSnapshots = new Map<string, RemoteSnapshot>()
let choiceState: SyncChoiceState = { open: false, devices: [], requestedAt: 0 }
let choiceListener: ((state: SyncChoiceState) => void) | null = null
let applyingDecision = false
/** Lets retained presence arrive before applying snapshots from other devices. */
let applyNotBefore = 0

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

function deviceName(): string {
  const settings = getSettings()
  if (settings.sync.mqttDeviceName?.trim()) return settings.sync.mqttDeviceName.trim()
  const name = os.hostname() || 'Windows PC'
  saveSettings({ sync: { ...settings.sync, mqttDeviceName: name } })
  return name
}

function platformName(): string {
  if (process.platform === 'win32') return 'Windows'
  if (process.platform === 'darwin') return 'macOS'
  return 'Linux'
}

function baseTopic(): string {
  const account = createHash('sha256')
    .update(`account:${accountCode()}`)
    .digest('hex')
    .slice(0, 32)
  return `assistant/v2/${account}`
}

function derive(code: string): { topic: string; key: Buffer } {
  const account = createHash('sha256').update(`account:${code}`).digest('hex').slice(0, 32)
  const key = pbkdf2Sync(code, 'assistant-mqtt-v1', 150_000, 32, 'sha256')
  return { topic: `assistant/v2/${account}`, key }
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

/** Hash of what actually matters, without timestamps. */
function contentHash(payload: SyncPayload): string {
  const conversations = payload.conversations.map((conversation) => ({
    ...conversation,
    messages: conversation.messages.map((message) => ({
      ...message,
      attachments: message.attachments?.map((attachment) => ({
        name: attachment.name,
        mime: attachment.mime,
        kind: attachment.kind,
        dataUrl: attachment.dataUrl,
        text: attachment.text,
        extractedText: attachment.extractedText
      }))
    }))
  }))
  return createHash('sha256')
    .update(
      JSON.stringify({
        prefs: payload.prefs,
        conversations,
        deleted: payload.deleted ?? {}
      })
    )
    .digest('hex')
}

function snapshot(updatedAt = Date.now()): SyncPayload {
  const settings = getSettings()
  return {
    version: 1,
    updatedAt,
    prefs: localPrefs(settings),
    conversations: localConversations(),
    deleted: settings.sync.deletedChats ?? {}
  }
}

function selfDevice(): SyncDevice {
  const updatedAt = getSettings().sync.localUpdatedAt ?? 0
  return {
    id: deviceId(),
    name: deviceName(),
    platform: platformName(),
    snapshotUpdatedAt: updatedAt
  }
}

export function setMqttChoiceListener(listener: (state: SyncChoiceState) => void): void {
  choiceListener = listener
}

export function getMqttChoice(): SyncChoiceState {
  return choiceState
}

function emitChoice(next: SyncChoiceState): void {
  choiceState = next
  choiceListener?.(next)
}

function closeChoice(): void {
  if (!choiceState.open && !choiceState.devices.length) return
  emitChoice({ open: false, devices: [], requestedAt: 0 })
}

function closeChoiceAndRetry(): void {
  const wasOpen = choiceState.open
  closeChoice()
  if (!wasOpen) return
  for (const id of remoteSnapshots.keys()) void autoApplyRemote(id)
}

function refreshChoice(): void {
  if (applyingDecision) return
  const self = selfDevice()
  const others = [...devices.values()]
    .filter((device) => device.id !== self.id && Date.now() - device.lastSeen < PRESENCE_TTL)
    .sort((a, b) => a.name.localeCompare(b.name))
  if (!others.length) {
    closeChoiceAndRetry()
    return
  }
  const settings = getSettings()
  const known = new Set(settings.sync.knownDevices ?? [])
  const hasNewDevice = others.some((device) => !known.has(device.id))
  const neverChosen = !settings.sync.lastDecisionAt
  if (!hasNewDevice && !neverChosen) {
    closeChoiceAndRetry()
    return
  }
  if (choiceState.open && applyingDecision) return
  const list: SyncDevice[] = [
    { ...self, snapshotUpdatedAt: self.snapshotUpdatedAt },
    ...others.map((device) => ({
      id: device.id,
      name: device.name,
      platform: device.platform,
      snapshotUpdatedAt: device.snapshotUpdatedAt
    }))
  ]
  const same =
    choiceState.open &&
    choiceState.devices.map((item) => `${item.id}:${item.snapshotUpdatedAt}`).join('|') ===
      list.map((item) => `${item.id}:${item.snapshotUpdatedAt}`).join('|')
  if (same) return
  emitChoice({ open: true, devices: list, requestedAt: Date.now() })
}

function publishMessage(target: MqttClient, topic: string, value: string): Promise<void> {
  return new Promise((resolve) => {
    target.publish(topic, value, { retain: true, qos: 1 }, (error) => {
      if (error) lastError = error.message
      resolve()
    })
  })
}

function publishPresence(): void {
  if (!client || !connected) return
  try {
    const { key } = derive(accountCode())
    const id = deviceId()
    const presence = {
      id,
      name: deviceName(),
      platform: platformName(),
      lastSeen: Date.now(),
      snapshotUpdatedAt: getSettings().sync.localUpdatedAt ?? 0
    }
    void publishMessage(
      client,
      `${baseTopic()}/presence/${id}`,
      encrypt(JSON.stringify(presence), key)
    )
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
}

async function doPublish(force: boolean, updatedAt?: number): Promise<void> {
  if (!client || !connected) return
  const code = accountCode()
  if (!code) return
  const target = client
  const { topic, key } = derive(code)
  try {
    const payload = snapshot(updatedAt)
    const wire: SyncPayload = {
      ...payload,
      conversations: serializeConversations(payload.conversations)
    }
    const hash = contentHash(wire)
    if (!force && hash === lastPublishedContent) return
    const id = deviceId()
    const encrypted = encrypt(JSON.stringify(wire), key)
    const chunks: string[] = []
    for (let index = 0; index < encrypted.length; index += CHUNK_SIZE) {
      chunks.push(encrypted.slice(index, index + CHUNK_SIZE))
    }
    const writes: Promise<void>[] = []
    for (let index = 0; index < chunks.length; index++) {
      writes.push(publishMessage(target, `${topic}/device/${id}/chunk/${index}`, chunks[index]))
    }
    for (let index = chunks.length; index < lastPublishedChunks; index++) {
      writes.push(publishMessage(target, `${topic}/device/${id}/chunk/${index}`, ''))
    }
    await Promise.all(writes)
    await publishMessage(
      target,
      `${topic}/device/${id}/meta`,
      encrypt(JSON.stringify({ updatedAt: payload.updatedAt, chunks: chunks.length }), key)
    )
    lastPublishedChunks = chunks.length
    lastPublishedContent = hash
    lastSyncAt = Date.now()
    lastMessage = 'Отправлено в MQTT'
    const settings = getSettings()
    if ((settings.sync.localUpdatedAt ?? 0) < payload.updatedAt) {
      saveSettings({
        sync: { ...settings.sync, localUpdatedAt: payload.updatedAt }
      })
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
}

function publishSnapshot(force = false, updatedAt?: number): Promise<void> {
  if (publishTask) return publishTask
  publishTask = doPublish(force, updatedAt).finally(() => {
    publishTask = null
  })
  return publishTask
}

function applyPayload(payload: SyncPayload, replace: boolean): void {
  const settings = getSettings()
  const deleted = mergeDeleted(settings.sync.deletedChats, payload.deleted)
  const conversations = hydrateConversations(
    applyDeletions(payload.conversations, deleted)
  )
  if (replace) {
    replaceConversations(conversations)
  } else {
    const merged = applyDeletions(
      mergeConversations(localConversations(), conversations),
      deleted
    )
    importConversations(merged)
  }
  for (const conversation of localConversations()) {
    if (deleted[conversation.id] && deleted[conversation.id] >= conversation.updatedAt) {
      deleteConversation(conversation.id)
    }
  }
  saveSettings({
    ui: payload.prefs.ui,
    knowledge: payload.prefs.knowledge,
    chat: payload.prefs.chat,
    voice: { ...payload.prefs.voice, baseUrl: settings.voice.baseUrl, apiKey: settings.voice.apiKey },
    sync: {
      ...settings.sync,
      deletedChats: deleted,
      lastSyncAt: Date.now(),
      localUpdatedAt: payload.updatedAt
    }
  })
  lastPublishedContent = contentHash(payload)
  lastMessage = 'Получено из MQTT'
  lastSyncAt = Date.now()
}

function completeSnapshot(remote: RemoteSnapshot): SyncPayload | null {
  if (remote.parts.size < remote.chunks) return null
  const parts: string[] = []
  for (let index = 0; index < remote.chunks; index++) {
    const part = remote.parts.get(index)
    if (part === undefined) return null
    parts.push(part)
  }
  try {
    const { key } = derive(accountCode())
    return JSON.parse(decrypt(parts.join(''), key)) as SyncPayload
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
    return null
  }
}

async function autoApplyRemote(device: string): Promise<void> {
  if (choiceState.open || applyingDecision) return
  if (Date.now() < applyNotBefore) return
  if (device === deviceId()) return
  const remote = remoteSnapshots.get(device)
  if (!remote) return
  const payload = completeSnapshot(remote)
  if (!payload) return
  const settings = getSettings()
  const localUpdated = settings.sync.localUpdatedAt ?? 0
  if (contentHash(payload) === lastPublishedContent) return
  const local = snapshot(localUpdated)
  const deleted = mergeDeleted(local.deleted, payload.deleted)
  const merged = applyDeletions(
    mergeConversations(local.conversations, payload.conversations),
    deleted
  )
  const prefs =
    payload.updatedAt > localUpdated ? payload.prefs : localPrefs(settings)
  const mergedPayload: SyncPayload = {
    version: 1,
    updatedAt: Math.max(payload.updatedAt, Date.now()),
    prefs,
    conversations: merged,
    deleted
  }
  applyPayload(mergedPayload, true)
  await publishSnapshot(false, mergedPayload.updatedAt)
}

function mergeAllSnapshots(): SyncPayload | null {
  let result: SyncPayload | null = snapshot(getSettings().sync.localUpdatedAt ?? Date.now())
  for (const [, remote] of remoteSnapshots) {
    const payload = completeSnapshot(remote)
    if (!payload) continue
    if (!result) {
      result = payload
      continue
    }
    const deleted = mergeDeleted(result.deleted, payload.deleted)
    const merged = applyDeletions(
      mergeConversations(result.conversations, payload.conversations),
      deleted
    )
    result = {
      version: 1,
      updatedAt: Math.max(result.updatedAt, payload.updatedAt),
      prefs: payload.updatedAt > result.updatedAt ? payload.prefs : result.prefs,
      conversations: merged,
      deleted
    }
  }
  return result
}

async function waitForSnapshot(device: string, timeout = DECISION_WAIT): Promise<SyncPayload | null> {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const remote = remoteSnapshots.get(device)
    if (remote) {
      const payload = completeSnapshot(remote)
      if (payload) return payload
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return null
}

async function applyDecision(at: number, source: string): Promise<void> {
  if (applyingDecision) return
  applyingDecision = true
  const settings = getSettings()
  const known = [deviceId(), ...[...devices.keys()]]
  saveSettings({
    sync: { ...settings.sync, lastDecisionAt: at, knownDevices: [...new Set(known)] }
  })
  try {
    let payload: SyncPayload | null = null
    if (source === 'merge') {
      const started = Date.now()
      while (Date.now() - started < 3_000) {
        if ([...devices.keys()].every((id) => remoteSnapshots.has(id))) break
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
      payload = mergeAllSnapshots() ?? snapshot()
    } else if (source === deviceId()) {
      payload = snapshot()
    } else {
      payload = await waitForSnapshot(source)
    }
    if (payload) {
      applyPayload(payload, true)
      await publishSnapshot(true, payload.updatedAt)
    } else {
      lastError = 'Не удалось получить данные выбранного устройства'
    }
  } finally {
    applyingDecision = false
    closeChoice()
  }
}

export async function chooseMqttSource(source: string): Promise<void> {
  if (!client || !connected) {
    lastError = 'Нет подключения к MQTT'
    return
  }
  const at = Date.now()
  try {
    const { key } = derive(accountCode())
    const decision = {
      at,
      source,
      chooser: deviceId(),
      mode: source === 'merge' ? 'merge' : 'take'
    }
    await publishMessage(
      client,
      `${baseTopic()}/decision`,
      encrypt(JSON.stringify(decision), key)
    )
    await applyDecision(at, source)
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
}

function onMessage(topic: string, payload: Buffer): void {
  const code = accountCode()
  if (!code) return
  const base = baseTopic()
  const key = derive(code).key
  if (topic === `${base}/decision`) {
    if (!payload.length) return
    try {
      const decision = JSON.parse(decrypt(payload.toString(), key)) as {
        at: number
        source: string
      }
      if (!decision?.at || decision.at <= (getSettings().sync.lastDecisionAt ?? 0)) return
      void applyDecision(decision.at, decision.source)
    } catch {
      // ignore malformed decision
    }
    return
  }
  const presenceMatch = /^assistant\/v2\/[^/]+\/presence\/([a-zA-Z0-9-]+)$/.exec(topic)
  if (presenceMatch) {
    if (!payload.length) {
      devices.delete(presenceMatch[1])
      refreshChoice()
      return
    }
    try {
      const presence = JSON.parse(decrypt(payload.toString(), key)) as {
        id?: string
        name?: string
        platform?: string
        lastSeen?: number
        snapshotUpdatedAt?: number
      }
      if (!presence?.id || presence.id === deviceId()) return
      devices.set(presence.id, {
        id: presence.id,
        name: presence.name || presence.id.slice(0, 8),
        platform: presence.platform || 'device',
        snapshotUpdatedAt: presence.snapshotUpdatedAt ?? 0,
        lastSeen: presence.lastSeen ?? Date.now()
      })
      refreshChoice()
    } catch {
      // ignore malformed presence
    }
    return
  }
  const metaMatch = /^assistant\/v2\/[^/]+\/device\/([a-zA-Z0-9-]+)\/meta$/.exec(topic)
  if (metaMatch) {
    const id = metaMatch[1]
    try {
      const meta = JSON.parse(decrypt(payload.toString(), key)) as {
        updatedAt?: number
        chunks?: number
      }
      if (!meta || !Number.isFinite(meta.chunks)) return
      const existing = remoteSnapshots.get(id)
      if (existing && existing.updatedAt === (meta.updatedAt ?? 0)) return
      const parts =
        existing && existing.updatedAt === 0 ? existing.parts : new Map<number, string>()
      for (const key of [...parts.keys()]) {
        if (key >= Number(meta.chunks)) parts.delete(key)
      }
      remoteSnapshots.set(id, {
        updatedAt: meta.updatedAt ?? 0,
        chunks: Number(meta.chunks),
        parts
      })
      const device = devices.get(id)
      if (device) device.snapshotUpdatedAt = meta.updatedAt ?? device.snapshotUpdatedAt
      refreshChoice()
      void autoApplyRemote(id)
    } catch {
      // ignore malformed meta
    }
    return
  }
  const chunkMatch = /^assistant\/v2\/[^/]+\/device\/([a-zA-Z0-9-]+)\/chunk\/(\d+)$/.exec(topic)
  if (chunkMatch) {
    const id = chunkMatch[1]
    let remote = remoteSnapshots.get(id)
    if (!remote) {
      remote = { updatedAt: 0, chunks: Number.MAX_SAFE_INTEGER, parts: new Map() }
      remoteSnapshots.set(id, remote)
    }
    const index = Number(chunkMatch[2])
    if (!payload.length) {
      remote.parts.delete(index)
    } else {
      remote.parts.set(index, payload.toString())
    }
    void autoApplyRemote(id)
  }
}

function resetState(): void {
  devices.clear()
  remoteSnapshots = new Map()
  lastPublishedChunks = 0
  lastPublishedContent = ''
  closeChoice()
}

function disconnect(): void {
  if (publishTimer) {
    clearInterval(publishTimer)
    publishTimer = null
  }
  if (presenceTimer) {
    clearInterval(presenceTimer)
    presenceTimer = null
  }
  if (initialPublishTimer) {
    clearTimeout(initialPublishTimer)
    initialPublishTimer = null
  }
  if (client) {
    try {
      client.publish(`${baseTopic()}/presence/${deviceId()}`, '', { retain: true, qos: 1 })
    } catch {
      // ignore
    }
    try {
      client.end(true)
    } catch {
      // ignore
    }
    client = null
  }
  connected = false
  resetState()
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
  deviceId()
  deviceName()
  client = mqtt.connect(url, {
    clientId: `assistant-${deviceId().slice(0, 20)}`,
    clean: true,
    reconnectPeriod: 5000,
    connectTimeout: 15_000,
    will: {
      topic: `${baseTopic()}/presence/${deviceId()}`,
      payload: Buffer.from(''),
      retain: true,
      qos: 1
    }
  })
  const base = baseTopic()
  client.on('connect', () => {
    connected = true
    lastError = undefined
    applyNotBefore = Date.now() + 3000
    const all = [
      `${base}/presence/+`,
      `${base}/device/+/meta`,
      `${base}/device/+/chunk/+`,
      `${base}/decision`
    ]
    client?.subscribe(all, { qos: 1 })
    publishPresence()
    if (initialPublishTimer) clearTimeout(initialPublishTimer)
    initialPublishTimer = setTimeout(() => void publishSnapshot(true), 3000)
    setTimeout(() => {
      if (!connected) return
      for (const id of remoteSnapshots.keys()) void autoApplyRemote(id)
      refreshChoice()
    }, 3500)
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
  publishTimer = setInterval(() => void publishSnapshot(false), PUBLISH_INTERVAL)
  presenceTimer = setInterval(() => {
    publishPresence()
    refreshChoice()
  }, PRESENCE_INTERVAL)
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
