import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import {
  conversationAttachmentsDir,
  conversationsDir,
  ensureDir
} from './paths'
import type {
  ChatMessage,
  Conversation,
  ConversationMeta
} from '../shared/types'

const SAFE_ID = /^[a-zA-Z0-9_-]+$/

function conversationFile(id: string): string {
  if (!SAFE_ID.test(id)) throw new Error('Некорректный идентификатор беседы')
  return join(conversationsDir(), `${id}.json`)
}

function toMeta(conv: Conversation): ConversationMeta {
  const blockedUntil =
    typeof conv.blockedUntil === 'number' && conv.blockedUntil > Date.now()
      ? conv.blockedUntil
      : undefined
  return {
    id: conv.id,
    title: conv.title,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    messageCount: conv.messages.length,
    pinned: Boolean(conv.pinned),
    blockedUntil,
    folder: conv.folder,
    tags: conv.tags,
    archived: Boolean(conv.archived)
  }
}

function isEmptyConversation(conv: Conversation): boolean {
  return conv.messages.length === 0
}

function readConversation(id: string): Conversation | null {
  try {
    const raw = fs.readFileSync(conversationFile(id), 'utf8')
    const data = JSON.parse(raw) as Conversation
    if (!data || !Array.isArray(data.messages)) return null
    return {
      id: data.id ?? id,
      title: typeof data.title === 'string' ? data.title : 'Новый чат',
      createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
      updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
      messageCount: data.messages.length,
      pinned: Boolean(data.pinned),
      blockedUntil:
        typeof data.blockedUntil === 'number' && data.blockedUntil > Date.now()
          ? data.blockedUntil
          : undefined,
      folder: typeof data.folder === 'string' ? data.folder : undefined,
      tags: Array.isArray(data.tags)
        ? data.tags.filter((tag): tag is string => typeof tag === 'string')
        : undefined,
      archived: Boolean(data.archived),
      messages: data.messages
    }
  } catch {
    return null
  }
}

function writeConversation(conv: Conversation): void {
  ensureDir(conversationsDir())
  const file = conversationFile(conv.id)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(conv, null, 2), 'utf8')
  fs.renameSync(tmp, file)
}

function makeTitle(text: string): string {
  const clean = text
    .replace(/[#*_`>\[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return 'Новый чат'
  return clean.length > 58 ? clean.slice(0, 57).trimEnd() + '…' : clean
}

export function createConversation(): ConversationMeta {
  const now = Date.now()
  const conv: Conversation = {
    id: randomUUID(),
    title: 'Новый чат',
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
    pinned: false,
    messages: []
  }
  writeConversation(conv)
  return toMeta(conv)
}

export function listConversations(): ConversationMeta[] {
  ensureDir(conversationsDir())
  let files: string[] = []
  try {
    files = fs.readdirSync(conversationsDir()).filter((f) => f.endsWith('.json'))
  } catch {
    return []
  }
  const metas: ConversationMeta[] = []
  for (const file of files) {
    const id = file.slice(0, -5)
    if (!SAFE_ID.test(id)) continue
    const conv = readConversation(id)
    if (!conv) continue
    if (isEmptyConversation(conv)) {
      // Пустые черновики не показываем, но файл оставляем:
      // беседа может ещё наполняться, пока модель читает вложения.
      continue
    }
    metas.push(toMeta(conv))
  }
  metas.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    return b.updatedAt - a.updatedAt
  })
  return metas
}

export function searchConversations(query: string): ConversationMeta[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return listConversations()
  ensureDir(conversationsDir())
  const results: ConversationMeta[] = []
  let files: string[] = []
  try {
    files = fs.readdirSync(conversationsDir()).filter((file) => file.endsWith('.json'))
  } catch {
    return []
  }
  for (const file of files) {
    const id = file.slice(0, -5)
    if (!SAFE_ID.test(id)) continue
    const conv = readConversation(id)
    if (!conv || isEmptyConversation(conv)) continue
    const inTitle = conv.title.toLowerCase().includes(needle)
    const inMessages = conv.messages.some(
      (message) => message.content.toLowerCase().includes(needle)
    )
    if (inTitle || inMessages) results.push(toMeta(conv))
    if (results.length >= 100) break
  }
  results.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    return b.updatedAt - a.updatedAt
  })
  return results
}

export function getConversation(id: string): Conversation | null {
  return readConversation(id)
}

/** Replaces the whole local chat list with the given conversations. */
export function replaceConversations(conversations: Conversation[]): number {
  ensureDir(conversationsDir())
  const keep = new Set(
    conversations.map((conversation) => conversation.id).filter((id) => SAFE_ID.test(id))
  )
  try {
    for (const file of fs.readdirSync(conversationsDir()).filter((name) => name.endsWith('.json'))) {
      const id = file.slice(0, -5)
      if (!SAFE_ID.test(id) || keep.has(id)) continue
      try {
        fs.unlinkSync(join(conversationsDir(), file))
      } catch {
        // ignore locked files
      }
    }
  } catch {
    // ignore unreadable directory
  }
  return importConversations(conversations)
}

export function importConversations(conversations: Conversation[]): number {
  let written = 0
  for (const conversation of conversations) {
    if (!conversation || !SAFE_ID.test(conversation.id)) continue
    try {
      writeConversation({
        ...conversation,
        title: conversation.title || 'Новый чат',
        createdAt: conversation.createdAt || Date.now(),
        updatedAt: conversation.updatedAt || Date.now(),
        messageCount: conversation.messages.length,
        pinned: Boolean(conversation.pinned),
        messages: conversation.messages
      })
      written++
    } catch {
      // skip malformed conversation
    }
  }
  return written
}

export function getConversationMeta(id: string): ConversationMeta | null {
  const conv = readConversation(id)
  return conv ? toMeta(conv) : null
}

export function appendMessage(
  conversationId: string,
  message: ChatMessage
): { message: ChatMessage; meta: ConversationMeta } | null {
  const conv = readConversation(conversationId)
  if (!conv) return null
  conv.messages.push(message)
  if (conv.messages.filter((m) => m.role === 'user').length === 1) {
    const firstUser = conv.messages.find((m) => m.role === 'user')
    if (firstUser) {
      conv.title = makeTitle(
        firstUser.content || firstUser.attachments?.[0]?.name || ''
      )
    }
  }
  conv.updatedAt = Date.now()
  conv.messageCount = conv.messages.length
  writeConversation(conv)
  return { message, meta: toMeta(conv) }
}

export function updateConversation(
  conversationId: string,
  patch: Partial<
    Pick<
      Conversation,
      'title' | 'messages' | 'folder' | 'tags' | 'archived' | 'pinned'
    >
  >
): ConversationMeta | null {
  const conv = readConversation(conversationId)
  if (!conv) return null
  if (typeof patch.title === 'string' && patch.title.trim()) {
    conv.title = patch.title.trim().slice(0, 80)
  }
  if (Array.isArray(patch.messages)) {
    conv.messages = patch.messages
    conv.messageCount = patch.messages.length
  }
  if (patch.folder !== undefined) {
    conv.folder = typeof patch.folder === 'string' && patch.folder.trim()
      ? patch.folder.trim().slice(0, 40)
      : undefined
  }
  if (patch.tags !== undefined) {
    conv.tags = Array.isArray(patch.tags)
      ? [...new Set(patch.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 12)
      : undefined
  }
  if (typeof patch.archived === 'boolean') conv.archived = patch.archived
  if (typeof patch.pinned === 'boolean') conv.pinned = patch.pinned
  conv.updatedAt = Date.now()
  writeConversation(conv)
  return toMeta(conv)
}

export function deleteConversation(id: string): boolean {
  try {
    fs.rmSync(conversationFile(id), { force: true })
  } catch {
    return false
  }
  try {
    fs.rmSync(conversationAttachmentsDir(id), { recursive: true, force: true })
  } catch {
    // ignore
  }
  return true
}

export function renameConversation(id: string, title: string): ConversationMeta | null {
  return updateConversation(id, { title })
}

export function setPinned(id: string, pinned: boolean): ConversationMeta | null {
  const conv = readConversation(id)
  if (!conv) return null
  conv.pinned = pinned
  conv.updatedAt = Date.now()
  writeConversation(conv)
  return toMeta(conv)
}

export function blockConversation(id: string, until: number): ConversationMeta | null {
  const conv = readConversation(id)
  if (!conv) return null
  conv.blockedUntil = until
  conv.updatedAt = Date.now()
  writeConversation(conv)
  return toMeta(conv)
}

export function isConversationBlocked(id: string): number | null {
  const conv = readConversation(id)
  if (!conv?.blockedUntil || conv.blockedUntil <= Date.now()) return null
  return conv.blockedUntil
}

export function removeLastAssistant(
  id: string
): { conversation: Conversation; removed: ChatMessage | null } | null {
  const conv = readConversation(id)
  if (!conv) return null
  let removed: ChatMessage | null = null
  for (let i = conv.messages.length - 1; i >= 0; i--) {
    if (conv.messages[i].role === 'assistant') {
      removed = conv.messages[i]
      conv.messages.splice(i, 1)
      break
    }
  }
  conv.updatedAt = Date.now()
  conv.messageCount = conv.messages.length
  writeConversation(conv)
  return { conversation: conv, removed }
}

export function rewindToMessage(
  id: string,
  messageId: string
): { conversation: Conversation; message: ChatMessage } | null {
  const conv = readConversation(id)
  if (!conv) return null
  const index = conv.messages.findIndex((message) => message.id === messageId)
  if (index < 0) return null
  const message = conv.messages[index]
  conv.messages = conv.messages.slice(0, index)
  if (!conv.messages.some((item) => item.role === 'user')) {
    conv.title = 'Новый чат'
  }
  conv.updatedAt = Date.now()
  conv.messageCount = conv.messages.length
  writeConversation(conv)
  return { conversation: conv, message }
}
