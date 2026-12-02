import { nativeImage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import mammoth from 'mammoth'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { load } from 'cheerio'
import type { AttachmentKind, AttachmentRef } from '../../shared/types'

const MAX_TEXT = 120_000

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'])
const TEXT_EXT = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.xml',
  '.yaml',
  '.yml',
  '.log',
  '.ini',
  '.cfg',
  '.html',
  '.htm',
  '.js',
  '.ts',
  '.jsx',
  '.tsx',
  '.css',
  '.py',
  '.java',
  '.c',
  '.cpp',
  '.cs',
  '.go',
  '.rs',
  '.sql',
  '.sh',
  '.bat',
  '.ps1'
])

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.html': 'text/html'
}

export function extOf(filePath: string): string {
  return path.extname(filePath).toLowerCase()
}

export function mimeOf(filePath: string): string {
  return MIME_BY_EXT[extOf(filePath)] ?? 'application/octet-stream'
}

export function attachmentKind(filePath: string): AttachmentKind {
  const ext = extOf(filePath)
  if (IMAGE_EXT.has(ext)) return 'image'
  if (ext === '.pdf') return 'pdf'
  if (ext === '.docx') return 'docx'
  if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') return 'xlsx'
  if (ext === '.pptx') return 'pptx'
  if (TEXT_EXT.has(ext)) return 'text'
  return 'other'
}

function truncate(text: string, limit = MAX_TEXT): { text: string; truncated: boolean } {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (normalized.length <= limit) return { text: normalized, truncated: false }
  return {
    text:
      normalized.slice(0, limit).trimEnd() +
      `\n\n…[текст обрезан: показаны первые ${limit.toLocaleString('ru-RU')} символов]`,
    truncated: true
  }
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 4000))
  let zeroes = 0
  for (const byte of sample) if (byte === 0) zeroes++
  return zeroes > sample.length * 0.02
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
}

export async function extractPdfBuffer(
  buffer: Buffer
): Promise<{ text: string; truncated: boolean }> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(buffer))
  const pages = Math.min(pdf.numPages, 300)
  const result = await extractText(pdf, { mergePages: true })
  let text = result.text as string
  if (pdf.numPages > pages) {
    text += `\n\n…[PDF содержит ${pdf.numPages} страниц, обработаны первые ${pages}]`
  }
  return truncate(text)
}

async function extractDocx(buffer: Buffer): Promise<{ text: string; truncated: boolean }> {
  const result = await mammoth.extractRawText({ buffer })
  return truncate(result.value)
}

async function extractXlsx(buffer: Buffer): Promise<{ text: string; truncated: boolean }> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer)
  const chunks: string[] = []
  let total = 0
  workbook.eachSheet((sheet) => {
    if (chunks.length >= 20 || total > MAX_TEXT) return
    chunks.push(`### Лист: ${sheet.name}`)
    let rowIndex = 0
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (rowIndex >= 250 || total > MAX_TEXT) return
      const values: string[] = []
      const count = Math.min(row.cellCount, 40)
      for (let i = 1; i <= count; i++) {
        const cell = row.getCell(i)
        let value = cell.text
        if (!value && cell.value && typeof cell.value === 'object' && 'formula' in cell.value) {
          value = '=' + String((cell.value as { formula?: string }).formula ?? '')
        }
        values.push(value.replace(/\s+/g, ' ').trim())
      }
      const line = values.join('\t').trimEnd()
      if (line) {
        chunks.push(line)
        total += line.length + 1
      }
      rowIndex++
    })
    chunks.push('')
  })
  return truncate(chunks.join('\n'))
}

async function extractPptx(buffer: Buffer): Promise<{ text: string; truncated: boolean }> {
  const zip = await JSZip.loadAsync(buffer)
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/)?.[1] ?? 0)
      const nb = Number(b.match(/slide(\d+)\.xml/)?.[1] ?? 0)
      return na - nb
    })

  const chunks: string[] = []
  for (const [index, name] of slideNames.entries()) {
    const file = zip.file(name)
    if (!file) continue
    const xml = await file.async('string')
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXml(m[1]))
    const relsFile = zip.file(`ppt/slides/_rels/${path.posix.basename(name)}.rels`)
    let notes = ''
    if (relsFile) {
      const relsXml = await relsFile.async('string')
      const relTags = relsXml.match(/<Relationship\b[^>]*\/?>/g) ?? []
      for (const tag of relTags) {
        if (!/Type="[^"]*\/notesSlide"/.test(tag)) continue
        const target = /Target="([^"]+)"/.exec(tag)?.[1]
        if (!target) continue
        const notesPath = path.posix.normalize(path.posix.join('ppt/slides', target))
        const notesFile = zip.file(notesPath)
        if (!notesFile) continue
        const notesXml = await notesFile.async('string')
        notes = [...notesXml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
          .map((m) => decodeXml(m[1]).trim())
          .filter((text) => text && !/^\d+$/.test(text))
          .join(' ')
          .trim()
        break
      }
    }
    chunks.push(`### Слайд ${index + 1}`)
    chunks.push(texts.map((t) => t.trim()).filter(Boolean).join('\n'))
    if (notes) chunks.push(`Заметки: ${notes}`)
    chunks.push('')
  }
  if (slideNames.length === 0) throw new Error('В презентации не найден текст')
  return truncate(chunks.join('\n'))
}

function extractHtml(buffer: Buffer): { text: string; truncated: boolean } {
  const html = buffer.toString('utf8')
  const $ = load(html)
  $('script, style, noscript, svg').remove()
  return truncate($('body').text().replace(/[ \t]+/g, ' '))
}

export async function extractAttachment(ref: AttachmentRef): Promise<AttachmentRef> {
  const ext = extOf(ref.path)
  const result: AttachmentRef = { ...ref }

  try {
    const stat = fs.statSync(ref.path)
    result.size = stat.size
    const buffer = fs.readFileSync(ref.path)

    if (IMAGE_EXT.has(ext)) {
      const image = nativeImage.createFromPath(ref.path)
      if (!image.isEmpty()) {
        const size = image.getSize()
        result.width = size.width
        result.height = size.height
      }
      return result
    }

    let extracted: { text: string; truncated: boolean } | null = null
    if (ext === '.pdf') extracted = await extractPdfBuffer(buffer)
    else if (ext === '.docx') extracted = await extractDocx(buffer)
    else if (ext === '.xlsx' || ext === '.xls') extracted = await extractXlsx(buffer)
    else if (ext === '.pptx') extracted = await extractPptx(buffer)
    else if (ext === '.html' || ext === '.htm') extracted = extractHtml(buffer)
    else if (TEXT_EXT.has(ext)) {
      if (looksBinary(buffer)) throw new Error('Файл выглядит как двоичный')
      extracted = truncate(buffer.toString('utf8'))
    } else {
      result.error = `Формат ${ext || 'без расширения'} пока не поддерживается. Поддерживаются PDF, DOCX, XLSX, PPTX, CSV, HTML, TXT, MD и изображения.`
      return result
    }

    if (!extracted) {
      result.error = 'Не удалось прочитать файл'
      return result
    }
    result.extractedText = extracted.text
    result.truncated = extracted.truncated
    return result
  } catch (error) {
    result.error = `Не удалось прочитать файл: ${error instanceof Error ? error.message : String(error)}`
    return result
  }
}

export async function renderPdfPages(
  filePath: string,
  maxPages = 3
): Promise<string[]> {
  try {
    const { getDocumentProxy, renderPageAsImage } = await import('unpdf')
    const data = new Uint8Array(fs.readFileSync(filePath))
    const pdf = await getDocumentProxy(data)
    const count = Math.min(pdf.numPages, maxPages)
    const images: string[] = []
    for (let page = 1; page <= count; page++) {
      try {
        const url = await renderPageAsImage(pdf, page, {
          canvasImport: () => import('@napi-rs/canvas'),
          toDataURL: true,
          scale: 1.6
        })
        if (typeof url === 'string') images.push(url)
      } catch {
        // страница не отрендерилась — пропускаем
      }
    }
    return images
  } catch {
    return []
  }
}

export function imageDataUrl(filePath: string, maxWidth = 1400): string | null {
  try {
    let image = nativeImage.createFromPath(filePath)
    if (image.isEmpty()) return null
    const { width } = image.getSize()
    if (width > maxWidth) {
      image = image.resize({ width: maxWidth, quality: 'good' })
    }
    const jpeg = image.toJPEG(86)
    if (!jpeg.length) return null
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`
  } catch {
    return null
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б'
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}
