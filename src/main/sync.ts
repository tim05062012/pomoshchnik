import {
  createCipheriv,
  createDecipheriv,
  pbkdf2Sync,
  randomBytes,
  scryptSync
} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getSettings, saveSettings } from './settings'
import {
  deleteConversation,
  getConversation,
  importConversations,
  listConversations
} from './store'
import type {
  AppSettings,
  ChatSettings,
  Conversation,
  KnowledgeSettings,
  SyncStatus,
  UiSettings,
  VoiceSettings
} from '../shared/types'

export interface SyncPrefs {
  ui: UiSettings
  knowledge: KnowledgeSettings
  chat: ChatSettings
  voice: VoiceSettings
}

export interface SyncPayload {
  version: 1
  updatedAt: number
  prefs: SyncPrefs
  conversations: Conversation[]
  /** Deleted conversation id -> deletion timestamp. */
  deleted?: Record<string, number>
}

interface EncryptedPayload {
  version: 1
  encrypted: true
  salt: string
  iv: string
  tag: string
  data: string
}

let syncing = false
let lastError: string | undefined
let lastMessage: string | undefined

function plainFile(folder: string): string {
  return path.join(folder, 'assistant-sync.json')
}

function encryptedFile(folder: string): string {
  return path.join(folder, 'assistant-sync.enc')
}

export function localPrefs(settings: AppSettings): SyncPrefs {
  return {
    ui: settings.ui,
    knowledge: settings.knowledge,
    chat: settings.chat,
    // STT endpoint and key stay local to each device.
    voice: { ...settings.voice, baseUrl: '', apiKey: '' }
  }
}

function encrypt(value: string, passphrase: string): EncryptedPayload {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(passphrase, salt, 32)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return {
    version: 1,
    encrypted: true,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  }
}

function decrypt(value: EncryptedPayload, passphrase: string): string {
  const key = scryptSync(passphrase, Buffer.from(value.salt, 'base64'), 32)
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(value.iv, 'base64')
  )
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'))
  return Buffer.concat([
    decipher.update(Buffer.from(value.data, 'base64')),
    decipher.final()
  ]).toString('utf8')
}

function readRemote(folder: string, passphrase: string): SyncPayload | null {
  const enc = encryptedFile(folder)
  if (passphrase && fs.existsSync(enc)) {
    const raw = JSON.parse(fs.readFileSync(enc, 'utf8')) as EncryptedPayload
    const parsed = JSON.parse(decrypt(raw, passphrase)) as SyncPayload
    return parsed
  }
  const plain = plainFile(folder)
  if (fs.existsSync(plain)) {
    return JSON.parse(fs.readFileSync(plain, 'utf8')) as SyncPayload
  }
  return null
}

function writeRemote(folder: string, payload: SyncPayload, passphrase: string): void {
  fs.mkdirSync(folder, { recursive: true })
  const json = JSON.stringify(payload)
  if (passphrase) {
    fs.writeFileSync(encryptedFile(folder), JSON.stringify(encrypt(json, passphrase)), 'utf8')
    try {
      fs.rmSync(plainFile(folder), { force: true })
    } catch {
      // ignore
    }
    return
  }
  fs.writeFileSync(plainFile(folder), json, 'utf8')
}

export function localConversations(): Conversation[] {
  const result: Conversation[] = []
  for (const meta of listConversations()) {
    const conversation = getConversation(meta.id)
    if (conversation) result.push(conversation)
  }
  return result
}

export function mergeDeleted(
  left: Record<string, number> | undefined,
  right: Record<string, number> | undefined
): Record<string, number> {
  const result: Record<string, number> = { ...(left ?? {}) }
  for (const [id, at] of Object.entries(right ?? {})) {
    if (!result[id] || at > result[id]) result[id] = at
  }
  return result
}

/** Removes conversations deleted at or after their last update. */
export function applyDeletions(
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
    const key = `${item.name}|${item.mime}|${item.dataUrl ?? ''}|${(item.text ?? '').slice(0, 64)}`
    const existing = byKey.get(key)
    if (!existing || (!existing.path && item.path)) byKey.set(key, item)
  }
  const attachments = [...byKey.values()]
  const base = (remote.content?.length ?? 0) >= (local.content?.length ?? 0) ? remote : local
  return {
    ...base,
    attachments: attachments.length ? attachments : undefined
  }
}

function mergeConversation(local: Conversation, remote: Conversation): Conversation {
  const messages = new Map(local.messages.map((message) => [message.id, message]))
  for (const message of remote.messages) {
    const existing = messages.get(message.id)
    messages.set(message.id, existing ? mergeMessage(existing, message) : message)
  }
  const merged = [...messages.values()].sort((a, b) => a.createdAt - b.createdAt)
  const base = remote.updatedAt > local.updatedAt ? remote : local
  return {
    ...base,
    title: base.title || local.title || remote.title,
    pinned: Boolean(local.pinned || remote.pinned),
    blockedUntil: Math.max(local.blockedUntil ?? 0, remote.blockedUntil ?? 0) || undefined,
    folder: base.folder ?? local.folder ?? remote.folder,
    tags: [...new Set([...(local.tags ?? []), ...(remote.tags ?? [])])],
    archived: Boolean(base.archived ?? local.archived ?? remote.archived),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    messageCount: merged.length,
    messages: merged
  }
}

export function mergeConversations(
  local: Conversation[],
  remote: Conversation[]
): Conversation[] {
  const byId = new Map<string, Conversation>()
  for (const conversation of local) byId.set(conversation.id, conversation)
  for (const conversation of remote) {
    const existing = byId.get(conversation.id)
    byId.set(
      conversation.id,
      existing ? mergeConversation(existing, conversation) : conversation
    )
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

function cloudBase(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

function deriveCloudKey(password: string, kdfSalt: string): Buffer {
  return pbkdf2Sync(password, Buffer.from(kdfSalt, 'base64'), 150_000, 32, 'sha256')
}

function encryptCloud(payload: SyncPayload, password: string, kdfSalt: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', deriveCloudKey(password, kdfSalt), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()])
  return JSON.stringify({
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  })
}

function decryptCloud(value: string, password: string, kdfSalt: string): SyncPayload {
  const raw = JSON.parse(value) as {
    iv: string
    tag: string
    data: string
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    deriveCloudKey(password, kdfSalt),
    Buffer.from(raw.iv, 'base64')
  )
  decipher.setAuthTag(Buffer.from(raw.tag, 'base64'))
  const text = Buffer.concat([
    decipher.update(Buffer.from(raw.data, 'base64')),
    decipher.final()
  ]).toString('utf8')
  return JSON.parse(text) as SyncPayload
}

async function cloudRequest(
  base: string,
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<any> {
  const response = await fetch(`${cloudBase(base)}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {})
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(30_000)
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

async function cloudAuth(
  settings: AppSettings,
  action: 'login' | 'register'
): Promise<{ token: string; kdfSalt: string }> {
  const base = settings.sync.serverUrl
  if (!base) throw new Error('Sync server URL is empty')
  if (!settings.sync.email.trim()) throw new Error('Email is empty')
  if (!settings.sync.password) throw new Error('Password is empty')
  const data = await cloudRequest(base, `/api/${action}`, {
    method: 'POST',
    body: { email: settings.sync.email, password: settings.sync.password }
  })
  return { token: data.token, kdfSalt: data.kdfSalt }
}

export async function registerCloudAccount(): Promise<SyncStatus> {
  const settings = getSettings()
  lastError = undefined
  try {
    const session = await cloudAuth(settings, 'register')
    saveSettings({
      sync: {
        ...settings.sync,
        enabled: true,
        mode: 'cloud',
        token: session.token,
        kdfSalt: session.kdfSalt,
        lastVersion: 0
      }
    })
    lastMessage = 'Аккаунт создан'
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
  return getSyncStatus()
}

export async function loginCloudAccount(): Promise<SyncStatus> {
  const settings = getSettings()
  lastError = undefined
  try {
    const session = await cloudAuth(settings, 'login')
    saveSettings({
      sync: {
        ...settings.sync,
        enabled: true,
        mode: 'cloud',
        token: session.token,
        kdfSalt: session.kdfSalt,
        lastVersion: 0
      }
    })
    lastMessage = 'Вход выполнен'
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
  return getSyncStatus()
}

async function syncCloud(): Promise<void> {
  let settings = getSettings()
  if (!settings.sync.serverUrl.trim()) throw new Error('Sync server URL is empty')
  if (!settings.sync.password) throw new Error('Sync password is empty')

  if (!settings.sync.token || !settings.sync.kdfSalt) {
    const session = await cloudAuth(settings, 'login')
    settings = saveSettings({
      sync: { ...settings.sync, token: session.token, kdfSalt: session.kdfSalt }
    })
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await cloudRequest(settings.sync.serverUrl, '/api/blob', {
      token: settings.sync.token
    })
    const remotePayload =
      remote.data && settings.sync.kdfSalt
        ? decryptCloud(remote.data, settings.sync.password, settings.sync.kdfSalt)
        : null
    const local = localConversations()
    const deleted = mergeDeleted(settings.sync.deletedChats, remotePayload?.deleted)
    const conversations = applyDeletions(
      mergeConversations(local, remotePayload?.conversations ?? []),
      deleted
    )
    const remoteIsNewer =
      remotePayload &&
      remotePayload.updatedAt >
        (settings.sync.localUpdatedAt ?? settings.sync.lastSyncAt ?? 0)
    const prefs = remoteIsNewer ? remotePayload.prefs : localPrefs(settings)
    const updatedAt = Date.now()
    const payload: SyncPayload = { version: 1, updatedAt, prefs, conversations, deleted }
    const encrypted = encryptCloud(payload, settings.sync.password, settings.sync.kdfSalt)

    try {
      const saved = await cloudRequest(settings.sync.serverUrl, '/api/blob', {
        method: 'PUT',
        token: settings.sync.token,
        body: { version: remote.version, data: encrypted }
      })
      importConversations(conversations)
      for (const conversation of localConversations()) {
        const at = deleted[conversation.id]
        if (at && at >= conversation.updatedAt) deleteConversation(conversation.id)
      }
      settings = saveSettings({
        ui: prefs.ui,
        knowledge: prefs.knowledge,
        chat: prefs.chat,
        voice: { ...prefs.voice, baseUrl: settings.voice.baseUrl, apiKey: settings.voice.apiKey },
        sync: {
          ...settings.sync,
          lastVersion: saved.version,
          lastSyncAt: updatedAt,
          localUpdatedAt: updatedAt,
          deletedChats: deleted
        }
      })
      lastMessage =
        remoteIsNewer
          ? 'Чаты и настройки загружены из облака'
          : 'Чаты и настройки отправлены в облако'
      return
    } catch (error) {
      if ((error as { status?: number }).status !== 409) throw error
      // Another device wrote in the meantime. Re-read and merge again.
    }
  }
  throw new Error('Sync conflict: too many retries')
}

export function getSyncStatus(): SyncStatus {
  const settings = getSettings()
  return {
    enabled: settings.sync.enabled,
    folder: settings.sync.folder,
    syncing,
    lastSyncAt: settings.sync.lastSyncAt,
    message: lastMessage,
    error: lastError
  }
}

export async function syncNow(): Promise<SyncStatus> {
  const settings = getSettings()
  if (!settings.sync.enabled) {
    lastError = 'Sync is disabled'
    return getSyncStatus()
  }
  if (settings.sync.mode !== 'cloud' && !settings.sync.folder.trim()) {
    lastError = 'Sync folder is not selected'
    return getSyncStatus()
  }
  if (syncing) return getSyncStatus()

  syncing = true
  lastError = undefined
  lastMessage = undefined
  if (settings.sync.mode === 'cloud') {
    try {
      await syncCloud()
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    } finally {
      syncing = false
    }
    return getSyncStatus()
  }
  try {
    const folder = settings.sync.folder
    const passphrase = settings.sync.passphrase
    const remote = readRemote(folder, passphrase)
    const local = localConversations()
    const deleted = mergeDeleted(settings.sync.deletedChats, remote?.deleted)
    const conversations = applyDeletions(
      mergeConversations(local, remote?.conversations ?? []),
      deleted
    )

    const remoteIsNewer =
      remote &&
      remote.updatedAt > (settings.sync.localUpdatedAt ?? settings.sync.lastSyncAt ?? 0)
    const prefs = remoteIsNewer ? remote.prefs : localPrefs(settings)

    const updatedAt = Date.now()
    const payload: SyncPayload = {
      version: 1,
      updatedAt,
      prefs,
      conversations,
      deleted
    }
    writeRemote(folder, payload, passphrase)
    importConversations(conversations)
    for (const conversation of localConversations()) {
      const at = deleted[conversation.id]
      if (at && at >= conversation.updatedAt) deleteConversation(conversation.id)
    }
    saveSettings({
      ui: prefs.ui,
      knowledge: prefs.knowledge,
      chat: prefs.chat,
      voice: { ...prefs.voice, baseUrl: settings.voice.baseUrl, apiKey: settings.voice.apiKey },
      sync: {
        ...settings.sync,
        lastSyncAt: updatedAt,
        localUpdatedAt: updatedAt,
        deletedChats: deleted
      }
    })
    lastMessage =
      remoteIsNewer
        ? 'Настройки и чаты загружены из облака'
        : 'Настройки и чаты отправлены в облако'
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  } finally {
    syncing = false
  }
  return getSyncStatus()
}
