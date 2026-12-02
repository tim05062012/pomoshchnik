import { app } from 'electron'
import { isAbsolute, join, relative, resolve } from 'node:path'
import fs from 'node:fs'

export function dataDir(): string {
  return app.getPath('userData')
}

export function settingsFile(): string {
  return join(dataDir(), 'settings.json')
}

export function conversationsDir(): string {
  return join(dataDir(), 'conversations')
}

export function attachmentsRoot(): string {
  return join(dataDir(), 'attachments')
}

export function conversationAttachmentsDir(conversationId: string): string {
  return join(attachmentsRoot(), conversationId)
}

export function cacheDir(): string {
  return join(dataDir(), 'cache')
}

export function defaultWorkspace(): string {
  return join(app.getPath('documents'), 'Assistant')
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** true, если child находится внутри parent (или совпадает с ним). */
export function isInside(parent: string, child: string): boolean {
  const from = resolve(parent)
  const to = resolve(child)
  const rel = relative(from, to)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}
