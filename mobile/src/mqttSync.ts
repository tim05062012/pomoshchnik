import mqtt, { type MqttClient } from 'mqtt'
import type { Config, Conversation } from './api'

const CHUNK_SIZE = 90_000
const PUBLISH_INTERVAL = 15_000

export interface MqttStatus {
  connected: boolean
  message: string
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
  const base = await crypto.subtle.importKey(
    'raw',
    encoder.encode(code),
    'PBKDF2',
    false,
    ['deriveKey']
  )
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
  return { topic: `assistant/v1/${hash}`, key }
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
  const combined = raw.tag
    ? new Uint8Array([...payload, ...fromBase64(raw.tag)])
    : payload
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(raw.iv) as BufferSource },
    key,
    combined as BufferSource
  )
  return new TextDecoder().decode(data)
}

function snapshot(conversations: Conversation[], prefs: Record<string, unknown>) {
  return {
    version: 1,
    updatedAt: Date.now(),
    prefs,
    conversations: conversations.filter((conversation) => conversation.messages.length)
  }
}

function merge(
  local: Conversation[],
  remote: Conversation[]
): Conversation[] {
  const byId = new Map<string, Conversation>()
  for (const conversation of local) byId.set(conversation.id, conversation)
  for (const conversation of remote) {
    const existing = byId.get(conversation.id)
    if (!existing || (conversation.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
      byId.set(conversation.id, conversation)
    }
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

export class MqttSync {
  private client: MqttClient | null = null
  private timer: number | null = null
  private initialTimer: number | null = null
  private topic = ''
  private key: CryptoKey | null = null
  private pendingMeta: { updatedAt: number; chunks: number } | null = null
  private chunks = new Map<number, string>()
  private lastHash = ''
  private lastChunks = 0
  private publishing = false
  private publishTask: Promise<void> = Promise.resolve()

  constructor(
    private readonly config: Config,
    private readonly getConversations: () => Conversation[],
    private readonly applyConversations: (conversations: Conversation[]) => void,
    private readonly onStatus: (status: MqttStatus) => void
  ) {}

  async start(): Promise<void> {
    this.stop()
    const code = this.config.mqttCode.trim()
    if (!code) return
    const derived = await derive(code)
    this.topic = derived.topic
    this.key = derived.key
    const url = this.config.mqttUrl.trim() || 'wss://broker.hivemq.com:8884/mqtt'
    this.client = mqtt.connect(url, {
      clientId: `assistant-mobile-${this.config.mqttDeviceId || buildDeviceId()}`,
      clean: true,
      reconnectPeriod: 5000,
      connectTimeout: 15000
    })
    this.client.on('connect', () => {
      this.onStatus({ connected: true, message: 'MQTT подключён' })
      this.client?.subscribe([`${this.topic}/meta`, `${this.topic}/chunk/+`], { qos: 0 })
      if (this.initialTimer !== null) window.clearTimeout(this.initialTimer)
      this.initialTimer = window.setTimeout(() => void this.publish(true), 3000)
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
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
    if (this.initialTimer !== null) {
      window.clearTimeout(this.initialTimer)
      this.initialTimer = null
    }
    if (this.client) {
      try {
        this.client.end(true)
      } catch {
        // ignore
      }
      this.client = null
    }
  }

  async publish(force = false): Promise<void> {
    if (this.publishing) return this.publishTask
    this.publishing = true
    this.publishTask = this.doPublish(force).finally(() => {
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

  private async doPublish(force: boolean): Promise<void> {
    const client = this.client
    if (!client || !this.key) return
    const payload = snapshot(this.getConversations(), { ui: { locale: this.config.locale } })
    if (!payload.conversations.length) return
    const hash = await hashText(JSON.stringify(payload))
    if (!force && hash === this.lastHash) return
    const encrypted = await encrypt(JSON.stringify(payload), this.key)
    const chunks: string[] = []
    for (let index = 0; index < encrypted.length; index += CHUNK_SIZE) {
      chunks.push(encrypted.slice(index, index + CHUNK_SIZE))
    }
    const writes: Promise<void>[] = []
    for (let index = 0; index < chunks.length; index++) {
      writes.push(this.publishMessage(`${this.topic}/chunk/${index}`, chunks[index]))
    }
    for (let index = chunks.length; index < this.lastChunks; index++) {
      writes.push(this.publishMessage(`${this.topic}/chunk/${index}`, ''))
    }
    await Promise.all(writes)
    await this.publishMessage(
      `${this.topic}/meta`,
      JSON.stringify({ updatedAt: payload.updatedAt, chunks: chunks.length })
    )
    this.lastChunks = chunks.length
    this.lastHash = hash
    this.onStatus({ connected: true, message: 'Отправлено в MQTT' })
  }

  private async onMessage(topic: string, payload: string): Promise<void> {
    if (!this.key) return
    if (topic === `${this.topic}/meta`) {
      try {
        const meta = JSON.parse(payload) as { updatedAt: number; chunks: number }
        if (!meta || !Number.isFinite(meta.chunks)) return
        this.pendingMeta = meta
        for (const key of [...this.chunks.keys()]) {
          if (key >= meta.chunks) this.chunks.delete(key)
        }
        await this.applyRemote()
      } catch {
        // ignore
      }
      return
    }
    const match = new RegExp(
      `^${this.topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/chunk/(\\d+)$`
    ).exec(topic)
    if (!match) return
    this.chunks.set(Number(match[1]), payload)
    await this.applyRemote()
  }

  private async applyRemote(): Promise<void> {
    if (!this.pendingMeta || !this.key) return
    if (this.chunks.size < this.pendingMeta.chunks) return
    const parts: string[] = []
    for (let index = 0; index < this.pendingMeta.chunks; index++) {
      const part = this.chunks.get(index)
      if (part === undefined) return
      parts.push(part)
    }
    try {
      const remote = JSON.parse(await decrypt(parts.join(''), this.key)) as {
        updatedAt: number
        prefs?: Record<string, unknown>
        conversations?: Conversation[]
      }
      if (this.initialTimer !== null) {
        window.clearTimeout(this.initialTimer)
        this.initialTimer = null
      }
      const merged = merge(this.getConversations(), remote.conversations ?? [])
      this.applyConversations(merged)
      this.onStatus({ connected: true, message: 'Получено из MQTT' })
      this.pendingMeta = null
      this.chunks.clear()
      const payload = snapshot(merged, remote.prefs ?? {})
      const hash = await hashText(JSON.stringify(payload))
      const remoteHash = await hashText(
        JSON.stringify({
          version: 1,
          updatedAt: remote.updatedAt,
          prefs: remote.prefs ?? {},
          conversations: remote.conversations ?? []
        })
      )
      if (hash !== remoteHash) {
        window.setTimeout(() => void this.publish(true), 800)
      } else {
        this.lastHash = hash
      }
    } catch (error) {
    }
  }
}

async function hashText(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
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

