import { shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {
  ensureParent,
  fileKindOf,
  relativeDisplay,
  resolveSafePath,
  uniquePath
} from './paths'
import { attachmentKind, extractAttachment, formatBytes, mimeOf } from './extract'
import { translate } from '../../shared/i18n'
import type { ToolDefinition, ToolOutcome } from './types'

function ok(summary: string, files?: ToolOutcome['files'], details?: string): ToolOutcome {
  return { ok: true, summary, files, details }
}

function fail(summary: string): ToolOutcome {
  return { ok: false, summary }
}

function dateLabel(ms: number): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(new Date(ms))
}

function listDirectoryLines(root: string, current: string, depth: number, lines: string[]): void {
  if (lines.length >= 300) return
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(current, { withFileTypes: true })
  } catch {
    return
  }
  entries = entries
    .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
    .sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
      return a.name.localeCompare(b.name, 'ru')
    })

  for (const entry of entries) {
    if (lines.length >= 300) return
    const full = path.join(current, entry.name)
    const rel = path.relative(root, full)
    const indent = '  '.repeat(depth)
    if (entry.isDirectory()) {
      lines.push(`${indent}📁 ${rel}/`)
      if (depth < 2) listDirectoryLines(root, full, depth + 1, lines)
    } else {
      try {
        const stat = fs.statSync(full)
        lines.push(
          `${indent}📄 ${rel} — ${formatBytes(stat.size)}, ${dateLabel(stat.mtimeMs)}`
        )
      } catch {
        lines.push(`${indent}📄 ${rel}`)
      }
    }
  }
}

export const fsTools: ToolDefinition[] = [
  {
    name: 'list_files',
    description:
      'Показать файлы и папки в рабочей папке (или в её подпапке). Помогает понять, что уже создано и где лежат файлы.',
    parameters: {
      type: 'object',
      properties: {
        folder: {
          type: 'string',
          description:
            'Подпапка относительно рабочей папки. Необязательно; по умолчанию — корень рабочей папки.'
        }
      },
      additionalProperties: false
    },
    label: (args, locale) => {
      const folder = typeof args.folder === 'string' ? args.folder : ''
      return folder
        ? translate(locale, 'Смотрю папку «{folder}»', { folder })
        : translate(locale, 'Смотрю рабочую папку')
    },
    run: async (args, ctx) => {
      try {
        const target = args.folder ? resolveSafePath(ctx, args.folder) : ctx.workspace
        if (!fs.existsSync(target)) return fail(`Папка не найдена: ${args.folder}`)
        if (!fs.statSync(target).isDirectory()) return fail('Это не папка')
        const lines: string[] = []
        listDirectoryLines(target, target, 0, lines)
        const header = `Содержимое «${relativeDisplay(ctx, target) || 'рабочая папка'}»:`
        return ok(
          lines.length
            ? `${header}\n${lines.join('\n')}`
            : `${header}\nПока пусто. Здесь можно создавать файлы.`
        )
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  },
  {
    name: 'read_file',
    description:
      'Прочитать текстовый файл или документ (PDF, DOCX, XLSX, PPTX, CSV, HTML, TXT, MD). Возвращает извлечённый текст, чтобы можно было ответить на вопросы по содержимому.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Путь к файлу (относительно рабочей папки).' },
        max_chars: {
          type: 'number',
          description: 'Сколько символов текста вернуть. По умолчанию 40000.'
        }
      },
      required: ['path'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Читаю «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
    run: async (args, ctx) => {
      try {
        const file = resolveSafePath(ctx, args.path)
        if (!fs.existsSync(file)) return fail(`Файл не найден: ${args.path}`)
        const stat = fs.statSync(file)
        if (!stat.isFile()) return fail('Это папка, а не файл')
        const ref = await extractAttachment({
          id: '',
          name: path.basename(file),
          path: file,
          size: stat.size,
          kind: attachmentKind(file),
          mime: mimeOf(file)
        })
        if (ref.kind === 'image') {
          return ok(
            `«${ref.name}» — изображение${ref.width ? ` ${ref.width}×${ref.height}` : ''}. Оно уже передано модели вместе с сообщением, если было прикреплено.`
          )
        }
        if (ref.error) return fail(ref.error)
        const limit = Math.min(
          Math.max(Number(args.max_chars) || 40000, 1000),
          120000
        )
        const text = (ref.extractedText ?? '').slice(0, limit)
        const note = ref.truncated
          ? '\n\n[Файл большой, текст показан не полностью.]'
          : ''
        return ok(
          `Файл «${relativeDisplay(ctx, file)}» (${formatBytes(stat.size)}):\n\n${text}${note}`
        )
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  },
  {
    name: 'write_file',
    description:
      'Сохранить текстовый файл: заметку, список, HTML, CSV, Markdown, JSON или код. Для Word/Excel/презентаций/PDF используй специальные инструменты создания документов.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Путь и имя файла, например «Заметки/идеи.md».'
        },
        content: { type: 'string', description: 'Текст файла целиком.' }
      },
      required: ['path', 'content'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Сохраняю «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
    run: async (args, ctx) => {
      try {
        const file = resolveSafePath(ctx, args.path)
        const content = typeof args.content === 'string' ? args.content : ''
        if (content.length > 5_000_000)
          return fail('Файл слишком большой: максимум 5 МБ текста.')
        ensureParent(file)
        fs.writeFileSync(file, content, 'utf8')
        const stat = fs.statSync(file)
        return ok(
          `Файл сохранён: «${relativeDisplay(ctx, file)}» (${formatBytes(stat.size)}).`,
          [
            {
              path: file,
              name: path.basename(file),
              kind: fileKindOf(file),
              size: stat.size
            }
          ]
        )
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  },
  {
    name: 'make_folder',
    description: 'Создать папку в рабочей папке.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Путь новой папки, например «Презентации».' }
      },
      required: ['path'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Создаю папку «{name}»', { name: String(args.path ?? '') }),
    run: async (args, ctx) => {
      try {
        const dir = resolveSafePath(ctx, args.path)
        fs.mkdirSync(dir, { recursive: true })
        return ok(`Папка создана: «${relativeDisplay(ctx, dir)}».`)
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  },
  {
    name: 'move_file',
    description: 'Переместить или переименовать файл внутри рабочей папки.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Текущий путь файла.' },
        to: { type: 'string', description: 'Новый путь файла.' }
      },
      required: ['from', 'to'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Перемещаю «{name}»', {
        name: path.basename(String(args.from ?? ''))
      }),
    run: async (args, ctx) => {
      try {
        const from = resolveSafePath(ctx, args.from)
        const to = resolveSafePath(ctx, args.to)
        if (!fs.existsSync(from)) return fail('Исходный файл не найден')
        ensureParent(to)
        const destination = uniquePath(to)
        try {
          fs.renameSync(from, destination)
        } catch {
          fs.copyFileSync(from, destination)
          fs.unlinkSync(from)
        }
        return ok(`Файл перемещён в «${relativeDisplay(ctx, destination)}».`, [
          {
            path: destination,
            name: path.basename(destination),
            kind: fileKindOf(destination),
            size: fs.statSync(destination).size
          }
        ])
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  },
  {
    name: 'open_file',
    description: 'Открыть файл или папку в программе по умолчанию на компьютере пользователя.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Путь к файлу или папке.' }
      },
      required: ['path'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Открываю «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
    run: async (args, ctx) => {
      try {
        const target = resolveSafePath(ctx, args.path)
        if (!fs.existsSync(target)) return fail('Файл не найден')
        const error = await shell.openPath(target)
        if (error) return fail(`Не удалось открыть: ${error}`)
        return ok(`Открыл «${path.basename(target)}» на компьютере.`)
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  },
  {
    name: 'get_current_datetime',
    description: 'Узнать текущую дату, время и день недели на компьютере пользователя.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    label: (_args, locale) => translate(locale, 'Смотрю дату и время'),
    run: async () => {
      const now = new Date()
      const formatted = new Intl.DateTimeFormat('ru-RU', {
        dateStyle: 'full',
        timeStyle: 'short'
      }).format(now)
      return ok(`Сейчас ${formatted} (часовой пояс: ${Intl.DateTimeFormat().resolvedOptions().timeZone}).`)
    }
  }
]
