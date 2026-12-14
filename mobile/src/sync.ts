import type { Config, Conversation } from './api'
import { normalizeUrl } from './api'

interface SyncPayload {
  version: 1
  updatedAt: number
  prefs: Record<string, unknown>
  conversations: Conversation[]
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function deriveKey(password: string, salt: string): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const base = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: base64ToBytes(salt) as BufferSource,
      iterations: 150_000,
      hash: 'SHA-256'
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function encryptPayload(
  payload: SyncPayload,
  password: string,
  salt: string
): Promise<string> {
  const key = await deriveKey(password, salt)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(JSON.stringify(payload))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded as BufferSource
  )
  return JSON.stringify({
    version: 1,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(encrypted))
  })
}

async function decryptPayload(
  value: string,
  password: string,
  salt: string
): Promise<SyncPayload> {
  const raw = JSON.parse(value) as { iv: string; data: string }
  const key = await deriveKey(password, salt)
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(raw.iv) as BufferSource },
    key,
    base64ToBytes(raw.data) as BufferSource
  )
  return JSON.parse(new TextDecoder().decode(decrypted)) as SyncPayload
}

function server(config: Config): string {
  return normalizeUrl(config.syncServerUrl)
}

async function request(
  config: Config,
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<any> {
  const response = await fetch(`${server(config)}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(config.syncToken ? { Authorization: `Bearer ${config.syncToken}` } : {})
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data?.error ?? `HTTP ${response.status}`) as Error & {
      status?: number
    }
    error.status = response.status
    throw error
  }
  return data
}

export async function authenticate(
  config: Config,
  action: 'login' | 'register'
): Promise<Partial<Config>> {
  if (!config.syncServerUrl.trim()) throw new Error('Укажите адрес сервера')
  if (!config.syncEmail.trim()) throw new Error('Укажите email')
  if (!config.syncPassword) throw new Error('Укажите пароль')
  const data = await request(config, `/api/${action}`, {
    method: 'POST',
    body: { email: config.syncEmail, password: config.syncPassword }
  })
  return {
    syncToken: String(data.token),
    syncKdfSalt: String(data.kdfSalt),
    syncLastVersion: 0
  }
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

function mergeConversations(
  local: Conversation[],
  remote: Conversation[]
): Conversation[] {
  const byId = new Map<string, Conversation>()
  for (const conversation of local) byId.set(conversation.id, conversation)
  for (const conversation of remote) {
    const existing = byId.get(conversation.id)
    byId.set(conversation.id, existing ? mergeOne(existing, conversation) : conversation)
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

export interface CloudSyncResult {
  conversations: Conversation[]
  lastVersion: number
  message: string
  token: string
  kdfSalt: string
}

export async function syncCloud(
  config: Config,
  localConversations: Conversation[]
): Promise<CloudSyncResult> {
  let token = config.syncToken
  let kdfSalt = config.syncKdfSalt
  if (!token || !kdfSalt) {
    const session = await authenticate(config, 'login')
    token = session.syncToken ?? ''
    kdfSalt = session.syncKdfSalt ?? ''
  }
  if (!token || !kdfSalt) throw new Error('Не удалось войти в аккаунт')

  let version = 0
  let remote: any = null
  let merged = localConversations
  let prefs: Record<string, unknown> = { ui: { locale: config.locale } }

  for (let attempt = 0; attempt < 3; attempt++) {
    remote = await request(
      { ...config, syncToken: token },
      '/api/blob'
    )
    version = Number(remote.version ?? 0)
    const remotePayload =
      remote.data && kdfSalt
        ? await decryptPayload(String(remote.data), config.syncPassword, kdfSalt)
        : null
    merged = mergeConversations(localConversations, remotePayload?.conversations ?? [])
    prefs = remotePayload?.prefs ?? prefs
    const payload: SyncPayload = {
      version: 1,
      updatedAt: Date.now(),
      prefs,
      conversations: merged
    }
    const encrypted = await encryptPayload(payload, config.syncPassword, kdfSalt)
    try {
      const saved = await request(
        { ...config, syncToken: token },
        '/api/blob',
        {
          method: 'PUT',
          body: { version, data: encrypted }
        }
      )
      return {
        conversations: merged,
        lastVersion: Number(saved.version ?? version + 1),
        message: remote.data ? 'Чаты синхронизированы' : 'Чаты отправлены в облако',
        token,
        kdfSalt
      }
    } catch (error) {
      if ((error as { status?: number }).status !== 409) throw error
    }
  }
  throw new Error('Конфликт синхронизации: слишком много попыток')
}
