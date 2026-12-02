import {
  BrowserWindow,
  desktopCapturer,
  screen,
  shell
} from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { attachmentsRoot, ensureDir } from './paths'
import { getSettings } from './settings'
import { addAttachmentBuffer } from './attachments'
import {
  attachmentKind,
  extractAttachment,
  imageDataUrl,
  mimeOf,
  renderPdfPages
} from './tools/extract'
import { fileKindOf, resolveSafePath } from './tools/paths'
import { isInside } from './paths'
import type { AttachmentRef, FileEntry, FilePreview, TranscriptionResult } from '../shared/types'
import { translate } from '../shared/i18n'

const MAX_PREVIEW_TEXT = 80_000

export function listWorkspaceTree(query = ''): FileEntry[] {
  const workspace = getSettings().workspace
  ensureDir(workspace)
  const entries: FileEntry[] = []
  const needle = query.trim().toLowerCase()

  const walk = (dir: string): void => {
    if (entries.length >= 2000) return
    let items: fs.Dirent[] = []
    try {
      items = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    items
      .filter((item) => !item.name.startsWith('.') && item.name !== 'node_modules')
      .sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
        return a.name.localeCompare(b.name)
      })
      .forEach((item) => {
        const full = path.join(dir, item.name)
        const relative = path.relative(workspace, full)
        if (needle && !relative.toLowerCase().includes(needle)) {
          if (item.isDirectory()) walk(full)
          return
        }
        try {
          const stat = fs.statSync(full)
          entries.push({
            name: item.name,
            path: full,
            relative,
            isDirectory: item.isDirectory(),
            size: item.isDirectory() ? 0 : stat.size,
            mtime: stat.mtimeMs,
            kind: item.isDirectory() ? 'other' : fileKindOf(full)
          })
        } catch {
          // ignore
        }
        if (item.isDirectory() && entries.length < 2000) walk(full)
      })
  }

  walk(workspace)
  return entries
}

export async function previewFile(rawPath: string, locale: 'ru' | 'en'): Promise<FilePreview> {
  try {
    const ctx = {
      workspace: getSettings().workspace,
      attachmentsDir: attachmentsRoot(),
      conversationId: 'preview',
      locale
    }
    const file = resolveSafePath(ctx, rawPath)
    if (!fs.existsSync(file)) {
      return {
        ok: false,
        name: path.basename(file),
        path: file,
        kind: 'other',
        error: translate(locale, 'Файл не найден')
      }
    }
    const stat = fs.statSync(file)
    if (stat.isDirectory()) {
      return {
        ok: false,
        name: path.basename(file),
        path: file,
        kind: 'other',
        error: translate(locale, 'Это папка, а не файл')
      }
    }

    const kind = fileKindOf(file)
    const base: FilePreview = {
      ok: true,
      name: path.basename(file),
      path: file,
      kind
    }

    if (kind === 'image') {
      const imageUrl = imageDataUrl(file, 1800)
      return imageUrl
        ? { ...base, imageUrl }
        : { ...base, ok: false, error: translate(locale, 'Предпросмотр недоступен') }
    }

    const ref = await extractAttachment({
      id: 'preview',
      name: path.basename(file),
      path: file,
      size: stat.size,
      kind: attachmentKind(file),
      mime: mimeOf(file)
    })
    const text = (ref.extractedText ?? '').slice(0, MAX_PREVIEW_TEXT)
    if (kind === 'pdf') {
      const pages = await renderPdfPages(file, 1)
      return {
        ...base,
        text,
        imageUrl: pages[0]
      }
    }

    if (ref.error && !text) {
      return { ...base, ok: false, error: ref.error }
    }
    return { ...base, text }
  } catch (error) {
    return {
      ok: false,
      name: path.basename(rawPath),
      path: rawPath,
      kind: 'other',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function trashFile(rawPath: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const workspace = getSettings().workspace
    if (!isInside(workspace, rawPath)) {
      return { ok: false, error: 'Файл находится вне рабочей папки' }
    }
    if (!fs.existsSync(rawPath)) return { ok: false, error: 'Файл не найден' }
    await shell.trashItem(rawPath)
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function captureScreen(
  conversationId: string,
  window: BrowserWindow | null
): Promise<{ added: AttachmentRef | null; error?: string }> {
  try {
    window?.hide()
    await new Promise((resolve) => setTimeout(resolve, 280))
    const display = screen.getPrimaryDisplay()
    const width = Math.round(display.size.width * display.scaleFactor)
    const height = Math.round(display.size.height * display.scaleFactor)
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height }
    })
    const source =
      sources.find((item) => item.display_id === String(display.id)) ?? sources[0]
    window?.show()
    if (!source) return { added: null, error: 'Не удалось сделать снимок экрана' }
    const png = source.thumbnail.toPNG()
    if (!png.length) return { added: null, error: 'Пустой снимок экрана' }
    const saved = addAttachmentBuffer(
      conversationId,
      png,
      `Screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`,
      'image/png'
    )
    return saved
  } catch (error) {
    window?.show()
    return {
      added: null,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function transcribeAudio(
  data: Uint8Array,
  mime: string,
  language: 'auto' | 'ru' | 'en'
): Promise<TranscriptionResult> {
  try {
    const settings = getSettings()
    const provider = settings.provider
    const preset = provider.presetId
    const model =
      settings.voice.transcriptionModel.trim() ||
      (preset === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1')
    const base = provider.baseUrl.trim().replace(/\/+$/, '')
    if (!base) return { ok: false, error: 'Не настроен адрес API' }

    const form = new FormData()
    const audioBuffer = data.buffer.slice(
      data.byteOffset,
      data.byteOffset + data.byteLength
    ) as ArrayBuffer
    form.append('file', new Blob([audioBuffer], { type: mime || 'audio/webm' }), 'audio.webm')
    form.append('model', model)
    if (language !== 'auto') form.append('language', language)

    const headers: Record<string, string> = {}
    if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`
    if (preset === 'openrouter') {
      headers['HTTP-Referer'] = 'https://pomoshchnik.app'
      headers['X-Title'] = 'Pomoshchnik'
    }

    const response = await fetch(`${base}/audio/transcriptions`, {
      method: 'POST',
      headers,
      body: form,
      signal: AbortSignal.timeout(120_000)
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      return {
        ok: false,
        error: `HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`
      }
    }
    const result = (await response.json()) as { text?: string }
    return { ok: true, text: (result.text ?? '').trim() }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
