import { dateLocale, formatBytesLocalized, type Locale } from '../../shared/i18n'
import type { FileKind, GeneratedFile } from '../../shared/types'

export function formatSize(bytes: number, locale: Locale = 'ru'): string {
  return formatBytesLocalized(bytes, locale)
}

export function formatDate(ts: number, locale: Locale = 'ru'): string {
  const date = new Date(ts)
  const now = new Date()
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear()
  if (sameDay) {
    return new Intl.DateTimeFormat(dateLocale(locale), {
      hour: '2-digit',
      minute: '2-digit'
    }).format(date)
  }
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: '2-digit',
    month: 'short'
  }).format(date)
}

export function groupLabel(ts: number, locale: Locale = 'ru'): string {
  const date = new Date(ts)
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfYesterday = startOfToday - 86_400_000
  const startOfWeek = startOfToday - 6 * 86_400_000
  if (date.getTime() >= startOfToday) {
    return locale === 'en' ? 'Today' : 'Сегодня'
  }
  if (date.getTime() >= startOfYesterday) {
    return locale === 'en' ? 'Yesterday' : 'Вчера'
  }
  if (date.getTime() >= startOfWeek) {
    return locale === 'en' ? 'This week' : 'На этой неделе'
  }
  return new Intl.DateTimeFormat(dateLocale(locale), {
    month: 'long',
    year: 'numeric'
  }).format(date)
}

export function fileKind(file: Pick<GeneratedFile, 'kind' | 'name'>): FileKind {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (['docx', 'doc'].includes(ext)) return 'docx'
  if (['xlsx', 'xls', 'csv'].includes(ext)) return 'xlsx'
  if (['pptx', 'ppt'].includes(ext)) return 'pptx'
  if (ext === 'pdf') return 'pdf'
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) return 'image'
  return file.kind
}

export function truncateMiddle(value: string, max = 46): string {
  if (value.length <= max) return value
  const head = Math.ceil((max - 1) / 2)
  const tail = Math.floor((max - 1) / 2)
  return `${value.slice(0, head)}…${value.slice(-tail)}`
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return 'Unknown error'
  }
}
