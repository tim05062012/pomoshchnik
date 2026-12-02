import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, isInside } from '../paths'
import type { FileKind } from '../../shared/types'
import type { ToolContext } from './types'

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

function sanitizeSegment(segment: string): string {
  let clean = segment.replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/g, '')
  if (!clean) clean = 'файл'
  if (RESERVED.test(clean)) clean = '_' + clean
  return clean
}

function sanitizeRelative(input: string): string {
  return input
    .split(/[\\/]+/)
    .filter((part) => part && part !== '.' && part !== '..')
    .map(sanitizeSegment)
    .join(path.sep)
}

/**
 * Разрешает путь внутри рабочей папки или папки вложений текущей беседы.
 * Абсолютные пути вне этих папок запрещены.
 */
export function resolveSafePath(ctx: ToolContext, input: unknown): string {
  const raw = typeof input === 'string' ? input.trim() : ''
  if (!raw) throw new Error('Не указан путь к файлу')
  const expanded = raw.replace(/^~[\\/]/, '')
  let absolute: string
  if (path.isAbsolute(expanded)) {
    absolute = path.resolve(expanded)
  } else {
    const clean = sanitizeRelative(expanded)
    if (!clean) throw new Error('Некорректный путь к файлу')
    absolute = path.resolve(ctx.workspace, clean)
  }
  if (!isInside(ctx.workspace, absolute) && !isInside(ctx.attachmentsDir, absolute)) {
    throw new Error(
      'Этот путь находится вне рабочей папки. Я могу работать только внутри неё и с прикреплёнными файлами.'
    )
  }
  return absolute
}

export function ensureParent(filePath: string): void {
  ensureDir(path.dirname(filePath))
}

export function relativeDisplay(ctx: ToolContext, filePath: string): string {
  if (isInside(ctx.workspace, filePath)) {
    return path.relative(ctx.workspace, filePath) || path.basename(filePath)
  }
  return path.basename(filePath)
}

export function withExtension(filePath: string, extension: string): string {
  const ext = extension.startsWith('.') ? extension : `.${extension}`
  const current = path.extname(filePath)
  if (current.toLowerCase() === ext.toLowerCase()) return filePath
  const base = current ? filePath.slice(0, -current.length) : filePath
  return base + ext
}

export function uniquePath(filePath: string): string {
  if (!fs.existsSync(filePath)) return filePath
  const dir = path.dirname(filePath)
  const ext = path.extname(filePath)
  const base = path.basename(filePath, ext)
  for (let i = 2; i < 1000; i++) {
    const candidate = path.join(dir, `${base} (${i})${ext}`)
    if (!fs.existsSync(candidate)) return candidate
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`)
}

export function fileKindOf(filePath: string): FileKind {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.docx' || ext === '.doc') return 'docx'
  if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') return 'xlsx'
  if (ext === '.pptx' || ext === '.ppt') return 'pptx'
  if (ext === '.pdf') return 'pdf'
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext)) return 'image'
  if (['.txt', '.md', '.json', '.html', '.xml', '.csv'].includes(ext)) return 'text'
  return 'other'
}

export function describeSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}
