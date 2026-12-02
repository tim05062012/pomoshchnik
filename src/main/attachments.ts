import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { conversationAttachmentsDir, ensureDir } from './paths'
import { attachmentKind, mimeOf } from './tools/extract'
import type { AttachmentRef } from '../shared/types'

const MAX_FILES = 10
const MAX_FILE_SIZE = 30 * 1024 * 1024

function safeName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120) || 'файл'
}

export function addAttachmentFiles(
  conversationId: string,
  sourcePaths: string[]
): { added: AttachmentRef[]; errors: string[] } {
  if (!/^[a-zA-Z0-9_-]+$/.test(conversationId)) {
    return { added: [], errors: ['Некорректная беседа'] }
  }
  const dir = ensureDir(conversationAttachmentsDir(conversationId))
  const added: AttachmentRef[] = []
  const errors: string[] = []

  for (const sourcePath of sourcePaths.slice(0, MAX_FILES)) {
    try {
      const stat = fs.statSync(sourcePath)
      if (!stat.isFile()) {
        errors.push(`«${path.basename(sourcePath)}» — это не файл`)
        continue
      }
      if (stat.size > MAX_FILE_SIZE) {
        errors.push(
          `«${path.basename(sourcePath)}» больше 30 МБ — такие файлы пока не поддерживаются`
        )
        continue
      }
      const id = randomUUID()
      const original = path.basename(sourcePath)
      const destination = path.join(dir, `${id.slice(0, 8)}-${safeName(original)}`)
      fs.copyFileSync(sourcePath, destination)
      added.push({
        id,
        name: original,
        path: destination,
        size: stat.size,
        kind: attachmentKind(destination),
        mime: mimeOf(destination)
      })
    } catch (error) {
      errors.push(
        `Не удалось прикрепить «${path.basename(sourcePath)}»: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }

  if (sourcePaths.length > MAX_FILES) {
    errors.push(`За один раз можно прикрепить не больше ${MAX_FILES} файлов`)
  }

  return { added, errors }
}

export function addAttachmentBuffer(
  conversationId: string,
  data: Uint8Array,
  name: string,
  mime: string
): { added: AttachmentRef | null; error?: string } {
  if (!/^[a-zA-Z0-9_-]+$/.test(conversationId)) {
    return { added: null, error: 'Некорректная беседа' }
  }
  if (data.length > MAX_FILE_SIZE) {
    return { added: null, error: 'Файл больше 30 МБ' }
  }
  try {
    const dir = ensureDir(conversationAttachmentsDir(conversationId))
    const id = randomUUID()
    const safe = safeName(name)
    const destination = path.join(dir, `${id.slice(0, 8)}-${safe}`)
    fs.writeFileSync(destination, Buffer.from(data))
    return {
      added: {
        id,
        name,
        path: destination,
        size: data.length,
        kind: attachmentKind(destination),
        mime
      }
    }
  } catch (error) {
    return {
      added: null,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}


