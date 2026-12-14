import fs from 'node:fs'
import path from 'node:path'
import { addAttachmentBuffer } from './attachments'
import type { AttachmentRef, Conversation } from '../shared/types'

const MAX_FILE = 2 * 1024 * 1024
const MAX_TEXT = 200_000
const MAX_TOTAL = 8 * 1024 * 1024

function readDataUrl(ref: AttachmentRef): string | undefined {
  if (ref.dataUrl) return ref.dataUrl
  if (!ref.path) return undefined
  try {
    const stats = fs.statSync(ref.path)
    if (stats.size > MAX_FILE) return undefined
    const data = fs.readFileSync(ref.path)
    const mime = ref.mime || 'application/octet-stream'
    return `data:${mime};base64,${data.toString('base64')}`
  } catch {
    return undefined
  }
}

function readText(ref: AttachmentRef): string | undefined {
  if (ref.text) return ref.text.slice(0, MAX_TEXT)
  if (ref.extractedText) return ref.extractedText.slice(0, MAX_TEXT)
  if (/^text\//.test(ref.mime) || /\.(txt|md|csv|json|html|xml|log|ini)$/i.test(ref.name)) {
    try {
      const stats = ref.path ? fs.statSync(ref.path) : null
      if (stats && stats.size <= MAX_FILE) {
        return fs.readFileSync(ref.path, 'utf8').slice(0, MAX_TEXT)
      }
    } catch {
      return undefined
    }
  }
  return undefined
}

/** Packs attachment bytes/text into the conversation so other devices can use them. */
export function serializeConversations(conversations: Conversation[]): Conversation[] {
  let budget = MAX_TOTAL
  return conversations.map((conversation) => ({
    ...conversation,
    messages: conversation.messages.map((message) => {
      if (!message.attachments?.length) return message
      return {
        ...message,
        attachments: message.attachments.map((attachment) => {
          if (budget <= 0) return { ...attachment, path: '' }
          const isImage = attachment.kind === 'image' || /^image\//.test(attachment.mime)
          if (isImage) {
            const dataUrl = readDataUrl(attachment)
            if (dataUrl && dataUrl.length <= MAX_FILE) {
              budget -= dataUrl.length
              return { ...attachment, dataUrl, path: '' }
            }
            return { ...attachment, path: '' }
          }
          const text = readText(attachment)
          if (text) {
            budget -= text.length
            return { ...attachment, text, path: '' }
          }
          return { ...attachment, path: '' }
        })
      }
    })
  }))
}

/** Writes synced attachment payloads to local files so they can be opened. */
export function hydrateConversations(conversations: Conversation[]): Conversation[] {
  return conversations.map((conversation) => ({
    ...conversation,
    messages: conversation.messages.map((message) => {
      if (!message.attachments?.length) return message
      return {
        ...message,
        attachments: message.attachments
          .map((attachment): AttachmentRef | null => {
            if (attachment.path && fs.existsSync(attachment.path)) return attachment
            const name = attachment.name || 'attachment'
            const mime =
              attachment.mime ||
              (attachment as AttachmentRef & { mediaType?: string }).mediaType ||
              'application/octet-stream'
            try {
              if (attachment.dataUrl) {
                const base64 = attachment.dataUrl.split(',')[1] ?? ''
                if (!base64) return null
                const data = Buffer.from(base64, 'base64')
                const result = addAttachmentBuffer(conversation.id, data, name, mime)
                return result.added ? { ...result.added, dataUrl: attachment.dataUrl } : null
              }
              if (attachment.text) {
                const data = Buffer.from(attachment.text, 'utf8')
                const ref = addAttachmentBuffer(conversation.id, data, name, 'text/plain').added
                return ref
                  ? { ...ref, text: attachment.text, extractedText: attachment.text }
                  : null
              }
              if (attachment.extractedText) {
                const data = Buffer.from(attachment.extractedText, 'utf8')
                const ref = addAttachmentBuffer(
                  conversation.id,
                  data,
                  `${path.parse(name).name}.txt`,
                  'text/plain'
                ).added
                return ref ? { ...ref, extractedText: attachment.extractedText } : null
              }
              return null
            } catch {
              return null
            }
          })
          .filter((item): item is AttachmentRef => Boolean(item))
      }
    })
  }))
}
