import mqtt, { type MqttClient } from 'mqtt'
import type { Config, Conversation } from './api'

const CHUNK_SIZE = 90_000
const PUBLISH_INTERVAL = 15_000
const PRESENCE_INTERVAL = 15_000
const PRESENCE_TTL = 90_000
const DECISION_WAIT = 15_000

export interface MqttStatus {
  connected: boolean
  message: string
}

export interface SyncDeviceInfo {
  id: string
  name: string
  platform: string
  snapshotUpdatedAt: number
}

export interface SyncChoiceState {
  open: boolean
  devices: SyncDeviceInfo[]
  requestedAt: number
}

export interface SyncMetaPatch {
  knownDevices?: string[]
  lastDecisionAt?: number
  mqttDeviceName?: string
  mqttUpdatedAt?: number
  deletedChats?: Record<string, number>
}

export interface SyncPrefs {
  ui?: { locale?: 'ru' | 'en' }
  chat?: { insultGuard?: boolean }
}

interface Device extends SyncDeviceInfo {
  lastSeen: number
}

interface RemoteSnapshot {
  updatedAt: number
  chunks: number
  parts: Map<number, string>
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function derive(code: string): Promise<{ topic: string; key: CryptoKey }> {
  const encoder = new TextEncoder()
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`account:${code}`))
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32)
  const base = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, [
    'deriveKey'
  ])
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: encoder.encode('assistant-mqtt-v1') as BufferSource,
      iterations: 150_000,
      hash: 'SHA-256'
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
  return { topic: `assistant/v2/${hash}`, key }
}

async function encrypt(value: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(value) as BufferSource
  )
  return JSON.stringify({ iv: base64(iv), data: base64(new Uint8Array(data)) })
}

async function decrypt(value: string, key: CryptoKey): Promise<string> {
  const raw = JSON.parse(value) as { iv: string; tag?: string; data: string }
  const payload = fromBase64(raw.data)
  const combined = raw.tag ? new Uint8Array([...payload, ...fromBase64(raw.tag)]) : payload
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(raw.iv) as BufferSource },
    key,
    combined as BufferSource
  )
  return new TextDecoder().decode(data)
}

async function hashText(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function snapshot(
  conversations: Conversation[],
  prefs: Record<string, unknown>,
  updatedAt = Date.now(),
  deleted: Record<string, number> = {}
) {
  return {
    version: 1,
    updatedAt,
    prefs,
    deleted,
    conversations: conversations.filter((conversation) => conversation.messages.length)
  }
}

function mergeDeleted(
  left: Record<string, number> | undefined,
  right: Record<string, number> | undefined
): Record<string, number> {
  const result: Record<string, number> = { ...(left ?? {}) }
  for (const [id, at] of Object.entries(right ?? {})) {
    if (!result[id] || at > result[id]) result[id] = at
  }
  return result
}

function applyDeletions(
  conversations: Conversation[],
  deleted: Record<string, number>
): Conversation[] {
  return conversations.filter((conversation) => {
    const at = deleted[conversation.id]
    return !at || at < (conversation.updatedAt ?? 0)
  })
}

function mergeMessage(
  local: Conversation['messages'][number],
  remote: Conversation['messages'][number]
): Conversation['messages'][number] {
  const byKey = new Map<string, NonNullable<Conversation['messages'][number]['attachments']>[number]>()
  for (const item of [...(local.attachments ?? []), ...(remote.attachments ?? [])]) {
    const key = `${item.name}|${(item as { dataUrl?: string }).dataUrl ?? ''}|${(
      (item as { text?: string }).text ?? ''
    ).slice(0, 64)}`
    if (!byKey.has(key)) byKey.set(key, item)
  }
  const attachments = [...byKey.values()]
  const base = (remote.content?.length ?? 0) >= (local.content?.length ?? 0) ? remote : local
  return { ...base, attachments: attachments.length ? attachments : undefined }
}

function mergeOne(local: Conversation, remote: Conversation): Conversation {
  const messages = new Map(local.messages.map((message) => [message.id, message]))
  for (const message of remote.messages) {
    const existing = messages.get(message.id)
    messages.set(message.id, existing ? mergeMessage(existing, message) : message)
  }
  const list = [...messages.values()].sort((a, b) => a.createdAt - b.createdAt)
  const base = (remote.updatedAt ?? 0) > (local.updatedAt ?? 0) ? remote : local
  return {
    ...base,
    title: base.title || local.title || remote.title,
    pinned: Boolean(local.pinned || remote.pinned),
    blockedUntil:
      Math.max(local.blockedUntil ?? 0, remote.blockedUntil ?? 0) || undefined,
    folder: base.folder ?? local.folder ?? remote.folder,
    tags: [...new Set([...(local.tags ?? []), ...(remote.tags ?? [])])],
    archived: Boolean(base.archived ?? local.archived ?? remote.archived),
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0),
    messageCount: list.length,
    messages: list
  }
}

function merge(local: Conversation[], remote: Conversation[]): Conversation[] {
  const byId = new Map<string, Conversation>()
  for (const conversation of local) byId.set(conversation.id, conversation)
  for (const conversation of remote) {
    const existing = byId.get(conversation.id)
    byId.set(conversation.id, existing ? mergeOne(existing, conversation) : conversation)
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export class MqttSync {
  private client: MqttClient | null = null
  private timer: number | null = null
  private presenceTimer: number | null = null
  private initialTimer: number | null = null
  private topic = ''
  private key: CryptoKey | null = null
  private devices = new Map<string, Device>()
  private snapshots = new Map<string, RemoteSnapshot>()
  private lastContent = ''
  private lastChunks = 0
  private publishing = false
  private publishTask: Promise<void> = Promise.resolve()
  private choice: SyncChoiceState = { open: false, devices: [], requestedAt: 0 }
  private applying = false
  private applyNotBefore = 0

  constructor(
    private readonly getConfig: () => Config,
    private readonly getConversations: () => Conversation[],
    private readonly applyConversations: (conversations: Conversation[]) => void,
    private readonly onStatus: (status: MqttStatus) => void,
    private readonly onChoice: (state: SyncChoiceState) => void,
    private readonly onMeta: (patch: SyncMetaPatch) => void,
    private readonly onPrefs: (prefs: SyncPrefs) => void
  ) {}

  private deviceId(): string {
    return this.getConfig().mqttDeviceId || buildDeviceId()
  }

  private deviceName(): string {
    return this.getConfig().mqttDeviceName?.trim() || 'Android device'
  }

  private self(): SyncDeviceInfo {
    return {
      id: this.deviceId(),
      name: this.deviceName(),
      platform: 'Android',
      snapshotUpdatedAt: this.getConfig().mqttUpdatedAt ?? 0
    }
  }

  private prefs(): Record<string, unknown> {
    return {
      ui: { locale: this.getConfig().locale },
      chat: { insultGuard: this.getConfig().insultGuard }
    }
  }

  async start(): Promise<void> {
    this.stop()
    const code = this.getConfig().mqttCode.trim()
    if (!code) return
    const derived = await derive(code)
    this.topic = derived.topic
    this.key = derived.key
    const url = this.getConfig().mqttUrl.trim() || 'wss://broker.hivemq.com:8884/mqtt'
    this.client = mqtt.connect(url, {
      clientId: `assistant-mobile-${this.deviceId()}`,
      clean: true,
      reconnectPeriod: 5000,
      connectTimeout: 15000,
      will: {
        topic: `${this.topic}/presence/${this.deviceId()}`,
        payload: '',
        retain: true,
        qos: 1
      }
    })
    this.client.on('connect', () => {
      this.onStatus({ connected: true, message: 'MQTT подключён' })
      this.applyNotBefore = Date.now() + 3000
      this.client?.subscribe(
        [
          `${this.topic}/presence/+`,
          `${this.topic}/device/+/meta`,
          `${this.topic}/device/+/chunk/+`,
          `${this.topic}/decision`
        ],
        { qos: 1 }
      )
      void this.publishPresence()
      if (this.initialTimer !== null) window.clearTimeout(this.initialTimer)
      this.initialTimer = window.setTimeout(() => void this.publish(true), 3000)
      window.setTimeout(() => {
        if (!this.client) return
        for (const id of this.snapshots.keys()) void this.autoApply(id)
        this.refreshChoice()
      }, 3500)
    })
    this.client.on('close', () => {
      this.onStatus({ connected: false, message: 'MQTT отключён' })
    })
    this.client.on('error', (error) => {
      this.onStatus({ connected: false, message: error.message })
    })
    this.client.on('message', (topic, payload) => {
      void this.onMessage(topic, payload.toString())
    })
    this.timer = window.setInterval(() => void this.publish(false), PUBLISH_INTERVAL)
    this.presenceTimer = window.setInterval(() => {
      void this.publishPresence()
      this.refreshChoice()
    }, PRESENCE_INTERVAL)
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
    if (this.presenceTimer !== null) {
      window.clearInterval(this.presenceTimer)
      this.presenceTimer = null
    }
    if (this.initialTimer !== null) {
      window.clearTimeout(this.initialTimer)
      this.initialTimer = null
    }
    if (this.client) {
      try {
        this.client.publish(`${this.topic}/presence/${this.deviceId()}`, '', {
          retain: true,
          qos: 1
        })
      } catch {
        // ignore
      }
      try {
        this.client.end(true)
      } catch {
        // ignore
      }
      this.client = null
    }
    this.devices.clear()
    this.snapshots.clear()
    this.choice = { open: false, devices: [], requestedAt: 0 }
  }

  private async publishPresence(): Promise<void> {
    if (!this.client || !this.key) return
    try {
      const presence = {
        id: this.deviceId(),
        name: this.deviceName(),
        platform: 'Android',
        lastSeen: Date.now(),
        snapshotUpdatedAt: this.getConfig().mqttUpdatedAt ?? 0
      }
      await this.publishMessage(
        `${this.topic}/presence/${this.deviceId()}`,
        await encrypt(JSON.stringify(presence), this.key)
      )
    } catch {
      // ignore presence errors
    }
  }

  async publish(force = false, updatedAt?: number): Promise<void> {
    if (this.publishing) return this.publishTask
    this.publishing = true
    this.publishTask = this.doPublish(force, updatedAt).finally(() => {
      this.publishing = false
    })
    return this.publishTask
  }

  private publishMessage(topic: string, value: string): Promise<void> {
    return new Promise((resolve) => {
      if (!this.client) {
        resolve()
        return
      }
      this.client.publish(topic, value, { retain: true, qos: 1 }, () => resolve())
    })
  }

  private async doPublish(force: boolean, updatedAt?: number): Promise<void> {
    const client = this.client
    if (!client || !this.key) return
    const payload = snapshot(
      this.getConversations(),
      this.prefs(),
      updatedAt,
      this.getConfig().deletedChats ?? {}
    )
    const hash = await hashText(
      JSON.stringify({
        prefs: payload.prefs,
        conversations: payload.conversations,
        deleted: payload.deleted
      })
    )
    if (!force && hash === this.lastContent) return
    const encrypted = await encrypt(JSON.stringify(payload), this.key)
    const chunks: string[] = []
    for (let index = 0; index < encrypted.length; index += CHUNK_SIZE) {
      chunks.push(encrypted.slice(index, index + CHUNK_SIZE))
    }
    const writes: Promise<void>[] = []
    for (let index = 0; index < chunks.length; index++) {
      writes.push(
        this.publishMessage(`${this.topic}/device/${this.deviceId()}/chunk/${index}`, chunks[index])
      )
    }
    for (let index = chunks.length; index < this.lastChunks; index++) {
      writes.push(
        this.publishMessage(`${this.topic}/device/${this.deviceId()}/chunk/${index}`, '')
      )
    }
    await Promise.all(writes)
    await this.publishMessage(
      `${this.topic}/device/${this.deviceId()}/meta`,
      await encrypt(JSON.stringify({ updatedAt: payload.updatedAt, chunks: chunks.length }), this.key)
    )
    this.lastChunks = chunks.length
    this.lastContent = hash
    this.onMeta({ mqttUpdatedAt: payload.updatedAt })
    this.onStatus({ connected: true, message: 'Отправлено в MQTT' })
  }

  private closeChoiceAndRetry(): void {
    const wasOpen = this.choice.open
    if (wasOpen) {
      this.choice = { open: false, devices: [], requestedAt: 0 }
      this.onChoice(this.choice)
    }
    if (!wasOpen) return
    for (const id of this.snapshots.keys()) void this.autoApply(id)
  }

  private refreshChoice(): void {
    if (this.applying) return
    const self = this.self()
    const others = [...this.devices.values()]
      .filter((device) => device.id !== self.id && Date.now() - device.lastSeen < PRESENCE_TTL)
      .sort((a, b) => a.name.localeCompare(b.name))
    if (!others.length) {
      this.closeChoiceAndRetry()
      return
    }
    const known = new Set(this.getConfig().knownDevices ?? [])
    const hasNew = others.some((device) => !known.has(device.id))
    const never = !this.getConfig().lastDecisionAt
    if (!hasNew && !never) {
      this.closeChoiceAndRetry()
      return
    }
    const list: SyncDeviceInfo[] = [
      { ...self, snapshotUpdatedAt: this.getConfig().mqttUpdatedAt ?? 0 },
      ...others.map((device) => ({
        id: device.id,
        name: device.name,
        platform: device.platform,
        snapshotUpdatedAt: device.snapshotUpdatedAt
      }))
    ]
    const same =
      this.choice.open &&
      this.choice.devices.map((item) => `${item.id}:${item.snapshotUpdatedAt}`).join('|') ===
        list.map((item) => `${item.id}:${item.snapshotUpdatedAt}`).join('|')
    if (same) return
    this.choice = { open: true, devices: list, requestedAt: Date.now() }
    this.onChoice(this.choice)
  }

  async choose(source: string): Promise<void> {
    if (!this.client || !this.key) return
    const at = Date.now()
    await this.publishMessage(
      `${this.topic}/decision`,
      await encrypt(JSON.stringify({ at, source, chooser: this.deviceId() }), this.key)
    )
    await this.applyDecision(at, source)
  }

  private async applyDecision(at: number, source: string): Promise<void> {
    if (this.applying) return
    this.applying = true
    this.onMeta({
      lastDecisionAt: at,
      knownDevices: [...new Set([this.deviceId(), ...this.devices.keys()])]
    })
    try {
      let payload: ReturnType<typeof snapshot> | null = null
      if (source === 'merge') {
        const started = Date.now()
        while (Date.now() - started < 3000) {
          if ([...this.devices.keys()].every((id) => this.snapshots.has(id))) break
          await delay(200)
        }
        payload = await this.mergeAll()
      } else if (source === this.deviceId()) {
        payload = snapshot(
          this.getConversations(),
          this.prefs(),
          Date.now(),
          this.getConfig().deletedChats ?? {}
        )
      } else {
        payload = await this.waitForSnapshot(source)
      }
      if (payload) {
        this.applyPayload(payload)
        await this.publish(true, payload.updatedAt)
      }
    } finally {
      this.applying = false
      this.choice = { open: false, devices: [], requestedAt: 0 }
      this.onChoice(this.choice)
    }
  }

  private applyPayload(payload: ReturnType<typeof snapshot>): void {
    const deleted = mergeDeleted(this.getConfig().deletedChats, payload.deleted)
    const conversations = applyDeletions(payload.conversations as Conversation[], deleted)
    this.applyConversations(conversations)
    this.onPrefs(payload.prefs as SyncPrefs)
    this.onMeta({ mqttUpdatedAt: payload.updatedAt, deletedChats: deleted })
    this.lastContent = ''
    this.onStatus({ connected: true, message: 'Синхронизировано по выбору' })
  }

  private async mergeAll(): Promise<ReturnType<typeof snapshot>> {
    let result = snapshot(
      this.getConversations(),
      this.prefs(),
      Date.now(),
      this.getConfig().deletedChats ?? {}
    )
    for (const [, remote] of this.snapshots) {
      const payload = await this.complete(remote)
      if (!payload) continue
      const deleted = mergeDeleted(result.deleted, payload.deleted)
      result = {
        version: 1,
        updatedAt: Math.max(result.updatedAt, payload.updatedAt),
        prefs: payload.prefs,
        deleted,
        conversations: applyDeletions(
          merge(result.conversations, payload.conversations as Conversation[]),
          deleted
        )
      }
    }
    return result
  }

  private async complete(remote: RemoteSnapshot): Promise<ReturnType<typeof snapshot> | null> {
    if (!this.key || remote.parts.size < remote.chunks) return null
    const parts: string[] = []
    for (let index = 0; index < remote.chunks; index++) {
      const part = remote.parts.get(index)
      if (part === undefined) return null
      parts.push(part)
    }
    try {
      return JSON.parse(await decrypt(parts.join(''), this.key)) as ReturnType<typeof snapshot>
    } catch {
      return null
    }
  }

  private async waitForSnapshot(
    device: string,
    timeout = DECISION_WAIT
  ): Promise<ReturnType<typeof snapshot> | null> {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const remote = this.snapshots.get(device)
      if (remote) {
        const payload = await this.complete(remote)
        if (payload) return payload
      }
      await delay(200)
    }
    return null
  }

  private async autoApply(device: string): Promise<void> {
    if (this.choice.open || this.applying) return
    if (Date.now() < this.applyNotBefore) return
    if (device === this.deviceId()) return
    const remote = this.snapshots.get(device)
    if (!remote) return
    const payload = await this.complete(remote)
    if (!payload) return
    const deleted = mergeDeleted(this.getConfig().deletedChats, payload.deleted)
    const merged = applyDeletions(
      merge(this.getConversations(), payload.conversations as Conversation[]),
      deleted
    )
    this.applyConversations(merged)
    this.onPrefs(payload.prefs as SyncPrefs)
    this.onMeta({ mqttUpdatedAt: payload.updatedAt, deletedChats: deleted })
    this.lastContent = ''
    await this.publish(false, payload.updatedAt)
  }

  private async onMessage(topic: string, payload: string): Promise<void> {
    if (!this.key) return
    if (topic === `${this.topic}/decision`) {
      if (!payload) return
      try {
        const decision = JSON.parse(await decrypt(payload, this.key)) as {
          at?: number
          source?: string
        }
        if (!decision?.at || !decision.source) return
        if (decision.at <= (this.getConfig().lastDecisionAt ?? 0)) return
        await this.applyDecision(decision.at, decision.source)
      } catch {
        // ignore
      }
      return
    }
    const presenceMatch = /\/presence\/([a-zA-Z0-9-]+)$/.exec(topic)
    if (presenceMatch) {
      if (!payload) {
        this.devices.delete(presenceMatch[1])
        this.refreshChoice()
        return
      }
      try {
        const presence = JSON.parse(await decrypt(payload, this.key)) as {
          id?: string
          name?: string
          platform?: string
          lastSeen?: number
          snapshotUpdatedAt?: number
        }
        if (!presence?.id || presence.id === this.deviceId()) return
        this.devices.set(presence.id, {
          id: presence.id,
          name: presence.name || presence.id.slice(0, 8),
          platform: presence.platform || 'device',
          snapshotUpdatedAt: presence.snapshotUpdatedAt ?? 0,
          lastSeen: presence.lastSeen ?? Date.now()
        })
        this.refreshChoice()
      } catch {
        // ignore
      }
      return
    }
    const metaMatch = /\/device\/([a-zA-Z0-9-]+)\/meta$/.exec(topic)
    if (metaMatch) {
      const id = metaMatch[1]
      try {
        const meta = JSON.parse(await decrypt(payload, this.key)) as {
          updatedAt?: number
          chunks?: number
        }
        if (!meta || !Number.isFinite(meta.chunks)) return
        const existing = this.snapshots.get(id)
        if (existing && existing.updatedAt === (meta.updatedAt ?? 0)) return
        const parts =
          existing && existing.updatedAt === 0 ? existing.parts : new Map<number, string>()
        for (const key of [...parts.keys()]) {
          if (key >= Number(meta.chunks)) parts.delete(key)
        }
        this.snapshots.set(id, {
          updatedAt: meta.updatedAt ?? 0,
          chunks: Number(meta.chunks),
          parts
        })
        const device = this.devices.get(id)
        if (device) device.snapshotUpdatedAt = meta.updatedAt ?? device.snapshotUpdatedAt
        this.refreshChoice()
        await this.autoApply(id)
      } catch {
        // ignore
      }
      return
    }
    const chunkMatch = /\/device\/([a-zA-Z0-9-]+)\/chunk\/(\d+)$/.exec(topic)
    if (chunkMatch) {
      const id = chunkMatch[1]
      let remote = this.snapshots.get(id)
      if (!remote) {
        remote = { updatedAt: 0, chunks: Number.MAX_SAFE_INTEGER, parts: new Map() }
        this.snapshots.set(id, remote)
      }
      const index = Number(chunkMatch[2])
      if (!payload) remote.parts.delete(index)
      else remote.parts.set(index, payload)
      await this.autoApply(id)
    }
  }
}

export function buildDeviceId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20)
  }
  return Math.random().toString(36).slice(2, 22)
}

export function buildAccountCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
