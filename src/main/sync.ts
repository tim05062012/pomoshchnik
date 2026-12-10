import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getSettings, saveSettings } from './settings'
import {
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

interface SyncPrefs {
  ui: UiSettings
  knowledge: KnowledgeSettings
  chat: ChatSettings
  voice: VoiceSettings
}

interface SyncPayload {
  version: 1
  updatedAt: number
  prefs: SyncPrefs
  conversations: Conversation[]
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

function localPrefs(settings: AppSettings): SyncPrefs {
  return {
    ui: settings.ui,
    knowledge: settings.knowledge,
    chat: settings.chat,
    voice: settings.voice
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

function localConversations(): Conversation[] {
  const result: Conversation[] = []
  for (const meta of listConversations()) {
    const conversation = getConversation(meta.id)
    if (conversation) result.push(conversation)
  }
  return result
}

function mergeConversations(
  local: Conversation[],
  remote: Conversation[]
): Conversation[] {
  const byId = new Map<string, Conversation>()
  for (const conversation of local) byId.set(conversation.id, conversation)
  for (const conversation of remote) {
    const existing = byId.get(conversation.id)
    if (!existing) {
      byId.set(conversation.id, conversation)
      continue
    }
    if (conversation.updatedAt > existing.updatedAt) {
      byId.set(conversation.id, conversation)
    }
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt)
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
  if (!settings.sync.folder.trim()) {
    lastError = 'Sync folder is not selected'
    return getSyncStatus()
  }
  if (syncing) return getSyncStatus()

  syncing = true
  lastError = undefined
  lastMessage = undefined
  try {
    const folder = settings.sync.folder
    const passphrase = settings.sync.passphrase
    const remote = readRemote(folder, passphrase)
    const local = localConversations()
    const conversations = mergeConversations(local, remote?.conversations ?? [])

    const remoteIsNewer =
      remote &&
      remote.updatedAt > (settings.sync.localUpdatedAt ?? settings.sync.lastSyncAt ?? 0)
    const prefs = remoteIsNewer ? remote.prefs : localPrefs(settings)

    const updatedAt = Date.now()
    const payload: SyncPayload = {
      version: 1,
      updatedAt,
      prefs,
      conversations
    }
    writeRemote(folder, payload, passphrase)
    importConversations(conversations)
    saveSettings({
      ui: prefs.ui,
      knowledge: prefs.knowledge,
      chat: prefs.chat,
      voice: prefs.voice,
      sync: {
        ...settings.sync,
        lastSyncAt: updatedAt,
        localUpdatedAt: updatedAt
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
