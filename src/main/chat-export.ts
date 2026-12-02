import fs from 'node:fs'
import path from 'node:path'
import { getConversation } from './store'
import { getSettings } from './settings'
import { buildDocx } from './tools/docs'
import { renderPdf } from './tools/pdf'
import { uniquePath, fileKindOf, withExtension } from './tools/paths'
import { ensureDir } from './paths'
import { dateLocale, translate, type Locale } from '../shared/i18n'
import type { GeneratedFile } from '../shared/types'

function safeFileName(value: string): string {
  return (
    value
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'chat'
  )
}

function toMarkdown(conversationId: string, locale: Locale): string | null {
  const conversation = getConversation(conversationId)
  if (!conversation) return null
  const lines: string[] = [`# ${conversation.title}`, '']
  const formatter = new Intl.DateTimeFormat(dateLocale(locale), {
    dateStyle: 'medium',
    timeStyle: 'short'
  })

  for (const message of conversation.messages) {
    const who =
      message.role === 'user' ? translate(locale, 'Вы') : translate(locale, 'Помощник')
    lines.push(`## ${who} · ${formatter.format(new Date(message.createdAt))}`)
    if (message.content.trim()) lines.push('', message.content.trim())
    if (message.attachments?.length) {
      lines.push('', `**${translate(locale, 'Файлы')}:**`)
      for (const attachment of message.attachments) {
        lines.push(`- ${attachment.name}`)
      }
    }
    if (message.toolCalls?.length) {
      lines.push('', `**${translate(locale, 'Инструменты')}:**`)
      for (const call of message.toolCalls) {
        lines.push(`- ${call.label}: ${call.status === 'error' ? '✗' : '✓'}`)
      }
    }
    if (message.error) lines.push('', `> ${message.error}`)
    lines.push('')
  }

  return lines.join('\n')
}

export async function exportConversation(
  conversationId: string,
  format: 'docx' | 'pdf',
  locale: Locale
): Promise<{ ok: boolean; file?: GeneratedFile; error?: string }> {
  try {
    const markdown = toMarkdown(conversationId, locale)
    if (!markdown) return { ok: false, error: translate(locale, 'Беседа не найдена') }
    const conversation = getConversation(conversationId)
    if (!conversation) return { ok: false, error: translate(locale, 'Беседа не найдена') }

    const workspace = getSettings().workspace
    ensureDir(workspace)
    const base = safeFileName(conversation.title)
    const suffix = translate(locale, 'Чат')
    const target = uniquePath(
      withExtension(path.join(workspace, `${base} — ${suffix}`), `.${format}`)
    )
    const buffer =
      format === 'pdf'
        ? await renderPdf(conversation.title, markdown)
        : await buildDocx(conversation.title, markdown)
    fs.writeFileSync(target, buffer)
    return {
      ok: true,
      file: {
        path: target,
        name: path.basename(target),
        kind: fileKindOf(target),
        size: fs.statSync(target).size
      }
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
