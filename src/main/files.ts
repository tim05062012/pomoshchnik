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
import { transcribeLocalAudio } from './local-speech'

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

interface SpeechTarget {
  baseUrl: string
  apiKey: string
  model: string
}

function speechEndpoint(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  return /\/v\d+(?:\.\d+)?$/.test(base)
    ? `${base}/audio/transcriptions`
    : `${base}/v1/audio/transcriptions`
}

function speechModelFor(baseUrl: string, presetId: string, configured: string): string {
  const explicit = configured.trim()
  if (explicit) return explicit
  let host = ''
  try {
    host = new URL(baseUrl).hostname.toLowerCase()
  } catch {
    host = ''
  }
  if (presetId === 'groq' || host === 'api.groq.com' || host.endsWith('.groq.com')) {
    return 'whisper-large-v3-turbo'
  }
  if (host === 'api.provod.ai' || presetId === 'provod') {
    return 'yandex/speechkit-stt-general'
  }
  return 'whisper-1'
}

function isSpeechBase(baseUrl: string, presetId: string): boolean {
  if (['openai', 'groq', 'mistral', 'provod', 'aitunnel'].includes(presetId)) return true
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    return [
      'api.openai.com',
      'api.groq.com',
      'api.mistral.ai',
      'api.provod.ai',
      'api.aitunnel.ru',
      'ru-api.aitunnel.ru'
    ].includes(host)
  } catch {
    return false
  }
}

function pickSpeechTarget(): { target?: SpeechTarget; error?: string } {
  const settings = getSettings()
  const locale = settings.ui.locale
  const voice = settings.voice
  const active = settings.provider
  const profiles = settings.providerProfiles
  const sttPresets = new Set(['openai', 'groq', 'mistral'])
  const explicitBase = voice.baseUrl.trim()

  if (explicitBase) {
    const sameAsActive =
      active.baseUrl.trim().replace(/\/+$/, '') === explicitBase.replace(/\/+$/, '')
    const key =
      voice.apiKey.trim() ||
      (sameAsActive
        ? active.authMethod === 'oauth'
          ? active.oauth?.accessToken ?? ''
          : active.apiKey
        : '')
    return {
      target: {
        baseUrl: explicitBase,
        apiKey: key,
        model: speechModelFor(explicitBase, active.presetId, voice.transcriptionModel)
      }
    }
  }

  if (
    active.authMethod !== 'oauth' &&
    active.apiKey.trim() &&
    isSpeechBase(active.baseUrl, active.presetId)
  ) {
    return {
      target: {
        baseUrl: active.baseUrl,
        apiKey: active.apiKey,
        model: speechModelFor(active.baseUrl, active.presetId, voice.transcriptionModel)
      }
    }
  }

  for (const presetId of ['openai', 'groq', 'mistral'] as const) {
    const profile = profiles[presetId]
    if (!profile?.apiKey.trim()) continue
    return {
      target: {
        baseUrl: profile.baseUrl,
        apiKey: profile.apiKey,
        model: speechModelFor(profile.baseUrl, presetId, voice.transcriptionModel)
      }
    }
  }

  for (const profile of Object.values(profiles)) {
    if (!profile?.apiKey.trim() || !isSpeechBase(profile.baseUrl, profile.presetId)) continue
    return {
      target: {
        baseUrl: profile.baseUrl,
        apiKey: profile.apiKey,
        model: speechModelFor(profile.baseUrl, profile.presetId, voice.transcriptionModel)
      }
    }
  }

  if (sttPresets.has(active.presetId) && active.oauth?.accessToken) {
    return {
      target: {
        baseUrl: active.baseUrl,
        apiKey: active.oauth.accessToken,
        model: speechModelFor(active.baseUrl, active.presetId, voice.transcriptionModel)
      }
    }
  }

  return {
    error: translate(
      locale,
      'Распознавание речи не настроено: выберите активного провайдера OpenAI/Groq/Mistral с API-ключом или укажите отдельный Whisper-совместимый API в настройках.'
    )
  }
}

export async function transcribeAudio(
  data: Uint8Array,
  mime: string,
  language: 'auto' | 'ru' | 'en'
): Promise<TranscriptionResult> {
  try {
    const initial = getSettings()
    if (initial.voice.engine !== 'cloud') {
      return transcribeLocalAudio(
        data,
        mime,
        language,
        initial.voice.localModel ?? 'base',
        initial.ui.locale
      )
    }
    const selected = pickSpeechTarget()
    if (!selected.target) return { ok: false, error: selected.error }
    const target = selected.target
    const settings = getSettings()
    const locale = settings.ui.locale

    if (!target.baseUrl) {
      return {
        ok: false,
        error: translate(locale, 'Не настроен адрес API для распознавания речи.')
      }
    }

    const form = new FormData()
    const audioBuffer = data.buffer.slice(
      data.byteOffset,
      data.byteOffset + data.byteLength
    ) as ArrayBuffer
    const extension = mime.includes('ogg')
      ? '.ogg'
      : mime.includes('wav')
        ? '.wav'
        : mime.includes('mp4') || mime.includes('m4a')
          ? '.m4a'
          : '.webm'
    form.append('file', new Blob([audioBuffer], { type: mime || 'audio/webm' }), `audio${extension}`)
    form.append('model', target.model)
    if (language !== 'auto') form.append('language', language)

    const headers: Record<string, string> = {}
    if (target.apiKey) headers.Authorization = `Bearer ${target.apiKey}`

    const response = await fetch(speechEndpoint(target.baseUrl), {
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
