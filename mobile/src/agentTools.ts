import type { Config } from './api'
import {
  buildDocx,
  buildPresentation,
  buildXlsx,
  createPdf,
  saveBytes,
  shareBytes,
  type PresentationSlide
} from './documents'
import { searchKnowledge } from './knowledge'
import {
  formatPhoneSnapshot,
  formatPhoneNotifications,
  openPhoneApp,
  phoneAction,
  phoneNotificationStatus,
  phoneNotifications,
  phoneSnapshot,
  phoneStatus,
  phoneSystemAction
} from './phone'
import { deleteDownload, downloadsSupported, listDownloads, openDownload } from './downloads'
import {
  cancelReminder,
  listReminders,
  remindersSupported,
  scheduleReminder
} from './reminders'
import { openExternal } from './updater'
import { searchWeb } from './websearch'

export interface AgentConfirmRequest {
  title: string
  detail: string
  kind: 'phone' | 'file' | 'tool'
}

export interface MobileToolContext {
  config: Config
  locale: 'ru' | 'en'
  onStatus: (text: string) => void
  confirm: (request: AgentConfirmRequest) => Promise<boolean>
  confirmPhone: () => Promise<boolean>
}

export interface MobileToolResult {
  ok: boolean
  result: string
  files?: string[]
}

export interface MobileToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  label: (args: Record<string, unknown>, locale: 'ru' | 'en') => string
  run: (args: Record<string, unknown>, ctx: MobileToolContext) => Promise<MobileToolResult>
}

const FILE_ACTIONS = ['save', 'share'] as const
const THEMES = ['warm', 'navy', 'forest', 'midnight', 'sunset', 'minimal'] as const
const MEMORY_KEY = 'assistant.memory'

export function loadAgentMemory(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 60)
  } catch {
    return []
  }
}

function saveAgentMemory(items: string[]): void {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(items.slice(-60)))
  } catch {
    // Storage may be unavailable in private mode.
  }
}

function textArg(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  return typeof value === 'string' ? value : ''
}

function safeName(value: string, fallback: string, extension: string): string {
  const cleaned = value
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64)
  return `${cleaned || fallback}.${extension}`
}

function actionArg(args: Record<string, unknown>): 'save' | 'share' {
  return args.action === 'share' ? 'share' : 'save'
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseRows(value: string): string[][] {
  const lines = value
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return lines.map((line) => {
    if (line.includes('\t')) return line.split('\t').map((cell) => cell.trim())
    if (line.includes('|')) return line.split('|').map((cell) => cell.trim())
    return [line]
  })
}

export function parsePresentationSlides(value: string): PresentationSlide[] {
  const lines = value.replace(/\r/g, '').split('\n')
  const slides: PresentationSlide[] = []
  let current: PresentationSlide | null = null
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    const heading = /^(?:#{1,4}\s+|slide\s*\d+\s*[:.)-]\s*)(.+)$/i.exec(line)
    if (heading) {
      current = { title: heading[1].trim(), bullets: [] }
      slides.push(current)
      continue
    }
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line)
    if (bullet) {
      if (!current) {
        current = { title: 'Key points', bullets: [] }
        slides.push(current)
      }
      current.bullets.push(bullet[1].trim())
      continue
    }
    if (!current) {
      current = { title: 'Overview', bullets: [] }
      slides.push(current)
    }
    current.bullets.push(line)
  }
  return slides
    .map((slide) => ({ title: slide.title, bullets: slide.bullets.slice(0, 8) }))
    .filter((slide) => slide.title.trim() || slide.bullets.length)
}

async function deliver(
  name: string,
  mime: string,
  bytes: Uint8Array,
  action: 'save' | 'share'
): Promise<string> {
  if (action === 'share') {
    await shareBytes(name, mime, bytes)
    return `Opened the Android share sheet for ${name}.`
  }
  await saveBytes(name, mime, bytes)
  return `Saved ${name} to Downloads.`
}

function fail(message: string): MobileToolResult {
  return { ok: false, result: message }
}

export const mobileTools: MobileToolDefinition[] = [
  {
    name: 'create_document',
    description:
      'Create a Word .docx document and save it to Downloads (or open the share sheet). Use Markdown-like text: headings, lists and paragraphs are flattened into Word paragraphs.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Document title and file name.' },
        content: { type: 'string', description: 'Full document text.' },
        action: { type: 'string', enum: FILE_ACTIONS, description: 'save or share.' }
      },
      required: ['title', 'content']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Create document: ${textArg(args, 'title').slice(0, 60)}`
        : `Создать документ: ${textArg(args, 'title').slice(0, 60)}`,
    async run(args, ctx) {
      const title = textArg(args, 'title').trim() || 'Assistant document'
      const content = textArg(args, 'content')
      if (!content.trim()) return fail('Document content is empty.')
      ctx.onStatus(ctx.locale === 'en' ? 'Creating Word document…' : 'Создаю документ Word…')
      const bytes = await buildDocx(title, content)
      const name = safeName(title, 'Assistant document', 'docx')
      const message = await deliver(
        name,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        bytes,
        actionArg(args)
      )
      return { ok: true, result: message, files: [name] }
    }
  },
  {
    name: 'create_spreadsheet',
    description:
      'Create an Excel .xlsx spreadsheet and save it to Downloads (or share it). Rows are separated by new lines; cells by tab or |. The first row is used as headers.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Spreadsheet title and file name.' },
        rows: { type: 'string', description: 'TSV/pipe-separated rows.' },
        action: { type: 'string', enum: FILE_ACTIONS, description: 'save or share.' }
      },
      required: ['title', 'rows']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Create spreadsheet: ${textArg(args, 'title').slice(0, 60)}`
        : `Создать таблицу: ${textArg(args, 'title').slice(0, 60)}`,
    async run(args, ctx) {
      const title = textArg(args, 'title').trim() || 'Assistant spreadsheet'
      const rows = parseRows(textArg(args, 'rows'))
      if (!rows.length) return fail('Spreadsheet rows are empty.')
      ctx.onStatus(ctx.locale === 'en' ? 'Creating Excel spreadsheet…' : 'Создаю таблицу Excel…')
      const bytes = await buildXlsx(title, rows)
      const name = safeName(title, 'Assistant spreadsheet', 'xlsx')
      const message = await deliver(
        name,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes,
        actionArg(args)
      )
      return { ok: true, result: message, files: [name] }
    }
  },
  {
    name: 'create_presentation',
    description:
      'Create a PowerPoint .pptx presentation. The slides field must use Markdown-like headings: each slide starts with "## Slide title", followed by "- bullet" lines. Use 3-6 short bullets per slide.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Presentation title.' },
        subtitle: { type: 'string', description: 'Subtitle for the cover slide.' },
        slides: {
          type: 'string',
          description: 'Slides as ## headings with - bullet lines.'
        },
        theme: { type: 'string', enum: THEMES, description: 'Visual theme.' },
        action: { type: 'string', enum: FILE_ACTIONS, description: 'save or share.' }
      },
      required: ['title', 'slides']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Create presentation: ${textArg(args, 'title').slice(0, 60)}`
        : `Создать презентацию: ${textArg(args, 'title').slice(0, 60)}`,
    async run(args, ctx) {
      const title = textArg(args, 'title').trim() || 'Assistant presentation'
      const subtitle = textArg(args, 'subtitle').trim()
      const slides = parsePresentationSlides(textArg(args, 'slides'))
      if (!slides.length) return fail('Presentation has no slides.')
      const theme = THEMES.includes(args.theme as (typeof THEMES)[number])
        ? String(args.theme)
        : 'warm'
      ctx.onStatus(
        ctx.locale === 'en' ? 'Creating PowerPoint presentation…' : 'Создаю презентацию PowerPoint…'
      )
      const bytes = await buildPresentation(title, subtitle, slides, theme)
      const name = safeName(title, 'Assistant presentation', 'pptx')
      const message = await deliver(
        name,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        bytes,
        actionArg(args)
      )
      return { ok: true, result: message, files: [name] }
    }
  },
  {
    name: 'create_pdf',
    description: 'Create a PDF document and save it to Downloads (or share it).',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'PDF title and file name.' },
        content: { type: 'string', description: 'PDF text.' },
        action: { type: 'string', enum: FILE_ACTIONS, description: 'save or share.' }
      },
      required: ['title', 'content']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Create PDF: ${textArg(args, 'title').slice(0, 60)}`
        : `Создать PDF: ${textArg(args, 'title').slice(0, 60)}`,
    async run(args, ctx) {
      const title = textArg(args, 'title').trim() || 'Assistant PDF'
      const content = textArg(args, 'content')
      if (!content.trim()) return fail('PDF content is empty.')
      ctx.onStatus(ctx.locale === 'en' ? 'Creating PDF…' : 'Создаю PDF…')
      const name = safeName(title, 'Assistant PDF', 'pdf')
      await createPdf(name, title, content, actionArg(args))
      return {
        ok: true,
        result:
          actionArg(args) === 'share'
            ? `Opened the Android share sheet for ${name}.`
            : `Saved ${name} to Downloads.`,
        files: [name]
      }
    }
  },
  {
    name: 'web_search',
    description: 'Search the web and return result titles, URLs and snippets.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query.' }
      },
      required: ['query']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Search: ${textArg(args, 'query').slice(0, 60)}`
        : `Поиск: ${textArg(args, 'query').slice(0, 60)}`,
    async run(args, ctx) {
      const query = textArg(args, 'query').trim()
      if (!query) return fail('Search query is empty.')
      ctx.onStatus(ctx.locale === 'en' ? 'Searching the web…' : 'Ищу в интернете…')
      const result = await searchWeb(query)
      return result.trim()
        ? { ok: true, result: result.slice(0, 14_000) }
        : { ok: true, result: 'No web results found.' }
    }
  },
  {
    name: 'search_knowledge',
    description: "Search the phone's local knowledge base of indexed files.",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for.' }
      },
      required: ['query']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Search knowledge: ${textArg(args, 'query').slice(0, 50)}`
        : `Поиск в знаниях: ${textArg(args, 'query').slice(0, 50)}`,
    async run(args, ctx) {
      const query = textArg(args, 'query').trim()
      if (!query) return fail('Knowledge query is empty.')
      const result = await searchKnowledge(query, 6)
      return result.trim()
        ? { ok: true, result: result.slice(0, 14_000) }
        : { ok: true, result: 'Nothing relevant found in the knowledge base.' }
    }
  },
  {
    name: 'get_current_datetime',
    description: 'Get the current date and time on this phone.',
    parameters: { type: 'object', properties: {} },
    label: (_args, locale) =>
      locale === 'en' ? 'Get current date and time' : 'Узнать текущую дату и время',
    async run(_args, ctx) {
      const now = new Date()
      return {
        ok: true,
        result:
          ctx.locale === 'en'
            ? now.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })
            : now.toLocaleString('ru-RU', { dateStyle: 'full', timeStyle: 'short' })
      }
    }
  },
  {
    name: 'open_url',
    description: 'Open a web page in the phone browser.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'HTTP or HTTPS URL.' }
      },
      required: ['url']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Open: ${textArg(args, 'url').slice(0, 70)}`
        : `Открыть: ${textArg(args, 'url').slice(0, 70)}`,
    async run(args) {
      const url = textArg(args, 'url').trim()
      if (!/^https?:\/\//i.test(url)) return fail('Only HTTP/HTTPS URLs can be opened.')
      await openExternal(url)
      return { ok: true, result: `Opened ${url}` }
    }
  },
  {
    name: 'phone_status',
    description:
      'Check whether Android Accessibility access for phone control is enabled. Use this first if the user asks to control or inspect another app.',
    parameters: { type: 'object', properties: {} },
    label: (_args, locale) =>
      locale === 'en' ? 'Check phone control access' : 'Проверить доступ к управлению телефоном',
    async run(_args, ctx) {
      const status = await phoneStatus()
      if (!status.supported) {
        return fail('Phone control is only available in the Android app.')
      }
      if (status.enabled) {
        return {
          ok: true,
          result:
            ctx.locale === 'en'
              ? 'Phone control is enabled. Use phone_open_app and phone_snapshot.'
              : 'Управление телефоном включено. Используйте phone_open_app и phone_snapshot.'
        }
      }
      return {
        ok: false,
        result:
          ctx.locale === 'en'
            ? 'Phone control is off. Ask the user to open Android Settings → Accessibility and enable Assistant, then retry.'
            : 'Управление телефоном выключено. Попросите открыть «Настройки Android → Специальные возможности» и включить Assistant, затем повторите.'
      }
    }
  },
  {
    name: 'phone_open_app',
    description:
      'Open an installed Android app by name or package (for example Telegram, WhatsApp, Chrome), or open an HTTP URL. After opening, call phone_snapshot.',
    parameters: {
      type: 'object',
      properties: {
        app: {
          type: 'string',
          description: 'App name, package name, or URL. Example: Telegram.'
        }
      },
      required: ['app']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Open app: ${textArg(args, 'app').slice(0, 50)}`
        : `Открыть приложение: ${textArg(args, 'app').slice(0, 50)}`,
    async run(args, ctx) {
      const app = textArg(args, 'app').trim()
      if (!app) return fail('No app was specified.')
      const status = await phoneStatus()
      if (!status.enabled) {
        return fail(
          ctx.locale === 'en'
            ? 'Phone control is off. Enable Assistant in Android Settings → Accessibility.'
            : 'Управление телефоном выключено. Включите Assistant в «Настройки Android → Специальные возможности».'
        )
      }
      if (!(await ctx.confirmPhone())) {
        return fail('The user denied phone control.')
      }
      ctx.onStatus(ctx.locale === 'en' ? `Opening ${app}…` : `Открываю ${app}…`)
      const result = await openPhoneApp(app)
      await delay(1200)
      return {
        ok: true,
        result: result.url
          ? `Opened URL ${result.url}. Take a snapshot when the page is ready.`
          : `Opened ${result.label || app} (${result.packageName || ''}).`
      }
    }
  },
  {
    name: 'phone_snapshot',
    description:
      'Read the accessibility tree of the current Android screen. Returns node ids, text, descriptions, editable/clickable/scrollable flags and view ids. This is the phone equivalent of a screenshot, but structured and text-only. Use it before phone_action and after the screen changes.',
    parameters: {
      type: 'object',
      properties: {
        maxElements: { type: 'number', description: 'Maximum nodes, 20-400 (default 220).' },
        maxDepth: { type: 'number', description: 'Maximum tree depth, 1-20 (default 8).' }
      }
    },
    label: (_args, locale) =>
      locale === 'en' ? 'Read phone screen' : 'Прочитать экран телефона',
    async run(args, ctx) {
      const status = await phoneStatus()
      if (!status.enabled) {
        return fail(
          ctx.locale === 'en'
            ? 'Phone control is off. Enable Assistant in Android Settings → Accessibility.'
            : 'Управление телефоном выключено. Включите Assistant в «Настройки Android → Специальные возможности».'
        )
      }
      if (!(await ctx.confirmPhone())) {
        return fail('The user denied phone control.')
      }
      const maxElements =
        typeof args.maxElements === 'number' ? Math.round(args.maxElements) : 220
      const maxDepth = typeof args.maxDepth === 'number' ? Math.round(args.maxDepth) : 8
      const snapshot = await phoneSnapshot(maxElements, maxDepth)
      return {
        ok: snapshot.ok,
        result: formatPhoneSnapshot(snapshot).slice(0, 30_000)
      }
    }
  },
  {
    name: 'phone_action',
    description:
      'Act on the current Android screen using ids from phone_snapshot. Actions: click, long_click, set_text, focus, select, scroll_forward, scroll_backward, global_back, global_home, global_recents, global_notifications, global_quick_settings. For global actions no id is needed.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'click',
            'long_click',
            'set_text',
            'focus',
            'select',
            'scroll_forward',
            'scroll_backward',
            'global_back',
            'global_home',
            'global_recents',
            'global_notifications',
            'global_quick_settings',
            'swipe_up',
            'swipe_down',
            'swipe_left',
            'swipe_right'
          ],
          description: 'Action to perform.'
        },
        id: { type: 'string', description: 'Node id from phone_snapshot, e.g. n12.' },
        text: { type: 'string', description: 'Text for set_text.' }
      },
      required: ['action']
    },
    label: (args, locale) => {
      const action = textArg(args, 'action') || 'action'
      return locale === 'en' ? `Phone: ${action}` : `Телефон: ${action}`
    },
    async run(args, ctx) {
      const action = textArg(args, 'action').trim().toLowerCase()
      if (!action) return fail('No phone action was provided.')
      const noId = action.startsWith('global_') || action.startsWith('swipe_')
      if (!noId && !textArg(args, 'id').trim()) {
        return fail('Element id is required for this phone action. Take a snapshot first.')
      }
      const status = await phoneStatus()
      if (!status.enabled) {
        return fail(
          ctx.locale === 'en'
            ? 'Phone control is off. Enable Assistant in Android Settings → Accessibility.'
            : 'Управление телефоном выключено. Включите Assistant в «Настройки Android → Специальные возможности».'
        )
      }
      if (!(await ctx.confirmPhone())) {
        return fail('The user denied phone control.')
      }
      ctx.onStatus(ctx.locale === 'en' ? `Phone: ${action}…` : `Телефон: ${action}…`)
      const result = await phoneAction(action, textArg(args, 'id'), textArg(args, 'text'))
      return {
        ok: result.ok,
        result: `${action} completed. Take a new phone_snapshot if the screen changed.`
      }
    }
  },
  {
    name: 'phone_notifications',
    description:
      'Read active Android notifications (messages, chats, reminders, system alerts). Optional app filter matches app name/package. Requires Notification access for Assistant in Android settings. Never invent notifications; list only what this tool returns.',
    parameters: {
      type: 'object',
      properties: {
        app: { type: 'string', description: 'Optional app name filter, for example Telegram.' },
        limit: { type: 'number', description: 'Maximum notifications, 1-60 (default 30).' }
      }
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Notifications${textArg(args, 'app') ? `: ${textArg(args, 'app')}` : ''}`
        : `Уведомления${textArg(args, 'app') ? `: ${textArg(args, 'app')}` : ''}`,
    async run(args, ctx) {
      const status = await phoneNotificationStatus()
      if (!status.enabled) {
        return fail(
          ctx.locale === 'en'
            ? 'Notification access is off. Ask the user to open Android Settings → Notification access and enable Assistant, then retry.'
            : 'Доступ к уведомлениям выключен. Попросите открыть «Настройки Android → Доступ к уведомлениям» и включить Assistant, затем повторите.'
        )
      }
      if (!(await ctx.confirmPhone())) return fail('The user denied phone control.')
      const items = await phoneNotifications()
      const filter = textArg(args, 'app').trim().toLowerCase()
      const filtered = filter
        ? items.filter(
            (item) =>
              item.app.toLowerCase().includes(filter) ||
              item.packageName.toLowerCase().includes(filter)
          )
        : items
      const limit =
        typeof args.limit === 'number' ? Math.max(1, Math.min(60, Math.round(args.limit))) : 30
      return {
        ok: true,
        result: formatPhoneNotifications(filtered.slice(0, limit), ctx.locale).slice(0, 16_000)
      }
    }
  },
  {
    name: 'phone_system',
    description:
      'Open Android system actions: set_alarm (hour, minute, label), open_calendar (title, beginMs, endMs, location, notes), dial (number), compose_sms (number, text), open_settings, open_camera. These open the relevant system app so the user can confirm/press the final button.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['set_alarm', 'open_calendar', 'dial', 'compose_sms', 'open_settings', 'open_camera'],
          description: 'System action.'
        },
        hour: { type: 'number' },
        minute: { type: 'number' },
        label: { type: 'string' },
        title: { type: 'string' },
        beginMs: { type: 'number' },
        endMs: { type: 'number' },
        location: { type: 'string' },
        notes: { type: 'string' },
        number: { type: 'string' },
        text: { type: 'string' }
      },
      required: ['action']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `System: ${textArg(args, 'action')}`
        : `Система: ${textArg(args, 'action')}`,
    async run(args, ctx) {
      const action = textArg(args, 'action').trim()
      if (!action) return fail('No system action was provided.')
      if (!(await ctx.confirmPhone())) return fail('The user denied phone control.')
      const num = (key: string): number | undefined =>
        typeof args[key] === 'number' ? Math.round(Number(args[key])) : undefined
      const result = await phoneSystemAction({
        action,
        hour: num('hour'),
        minute: num('minute'),
        label: textArg(args, 'label'),
        title: textArg(args, 'title'),
        beginMs: num('beginMs'),
        endMs: num('endMs'),
        location: textArg(args, 'location'),
        notes: textArg(args, 'notes'),
        number: textArg(args, 'number'),
        text: textArg(args, 'text')
      })
      return {
        ok: result.ok,
        result: `${action} opened in the system app.`
      }
    }
  },
  {
    name: 'list_downloads',
    description: 'List files in the Android Downloads folder (created documents, PDFs, presentations, etc.).',
    parameters: { type: 'object', properties: {} },
    label: (_args, locale) => (locale === 'en' ? 'List Downloads' : 'Список файлов в Загрузках'),
    async run(_args, ctx) {
      if (!downloadsSupported()) return fail('Downloads are available in the Android app.')
      const files = await listDownloads()
      if (!files.length) {
        return {
          ok: true,
          result: ctx.locale === 'en' ? 'Downloads is empty.' : 'В папке «Загрузки» пока нет файлов.'
        }
      }
      return {
        ok: true,
        result: files
          .slice(0, 80)
          .map((file) => {
            const size =
              file.size > 1024 * 1024
                ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
                : `${Math.max(1, Math.round(file.size / 1024))} KB`
            const date = new Date(file.modified).toLocaleDateString(
              ctx.locale === 'en' ? 'en-US' : 'ru-RU'
            )
            return `- ${file.name} (${size}, ${date})`
          })
          .join('\n')
      }
    }
  },
  {
    name: 'open_download',
    description: 'Open a file from Android Downloads by name in its default app.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'File name or part of the name.' }
      },
      required: ['name']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Open file: ${textArg(args, 'name').slice(0, 50)}`
        : `Открыть файл: ${textArg(args, 'name').slice(0, 50)}`,
    async run(args) {
      const query = textArg(args, 'name').trim().toLowerCase()
      if (!query) return fail('File name is empty.')
      const files = await listDownloads()
      const file =
        files.find((item) => item.name.toLowerCase() === query) ??
        files.find((item) => item.name.toLowerCase().includes(query))
      if (!file) return fail(`File not found in Downloads: ${query}`)
      await openDownload(file)
      return { ok: true, result: `Opened ${file.name}.` }
    }
  },
  {
    name: 'delete_download',
    description: 'Delete a file from Android Downloads by name. Requires user confirmation.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'File name or part of the name.' }
      },
      required: ['name']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Delete file: ${textArg(args, 'name').slice(0, 50)}`
        : `Удалить файл: ${textArg(args, 'name').slice(0, 50)}`,
    async run(args, ctx) {
      const query = textArg(args, 'name').trim().toLowerCase()
      if (!query) return fail('File name is empty.')
      const files = await listDownloads()
      const file =
        files.find((item) => item.name.toLowerCase() === query) ??
        files.find((item) => item.name.toLowerCase().includes(query))
      if (!file) return fail(`File not found in Downloads: ${query}`)
      const allowed = await ctx.confirm({
        title: ctx.locale === 'en' ? 'Delete this file?' : 'Удалить этот файл?',
        detail: file.name,
        kind: 'file'
      })
      if (!allowed) return fail('The user denied deleting the file.')
      await deleteDownload(file)
      return { ok: true, result: `Deleted ${file.name}.` }
    }
  },
  {
    name: 'create_reminder',
    description:
      'Schedule a local Android notification reminder. Provide either minutesFromNow or an ISO 8601 date-time in at. The user confirms the title and time.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
        at: { type: 'string', description: 'ISO 8601 date-time, e.g. 2026-12-16T09:00:00' },
        minutesFromNow: { type: 'number' }
      },
      required: ['title']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Reminder: ${textArg(args, 'title').slice(0, 50)}`
        : `Напоминание: ${textArg(args, 'title').slice(0, 50)}`,
    async run(args, ctx) {
      if (!remindersSupported()) return fail('Reminders work in the Android app.')
      const title = textArg(args, 'title').trim()
      if (!title) return fail('Reminder title is empty.')
      const minutes =
        typeof args.minutesFromNow === 'number' ? Number(args.minutesFromNow) : 0
      const at =
        minutes > 0
          ? Date.now() + Math.round(minutes * 60_000)
          : Date.parse(textArg(args, 'at'))
      if (!Number.isFinite(at) || at <= Date.now()) {
        return fail('Reminder time must be in the future. Use an ISO date-time or minutesFromNow.')
      }
      const body = textArg(args, 'body').trim()
      const whenText = new Date(at).toLocaleString(ctx.locale === 'en' ? 'en-US' : 'ru-RU')
      const allowed = await ctx.confirm({
        title: ctx.locale === 'en' ? 'Schedule this reminder?' : 'Создать напоминание?',
        detail: `${whenText}\n${title}${body ? `\n${body}` : ''}`,
        kind: 'tool'
      })
      if (!allowed) return fail('The user denied creating the reminder.')
      const result = await scheduleReminder({ title, body, at })
      return {
        ok: true,
        result: `Reminder scheduled for ${whenText} (id ${result.id}).`
      }
    }
  },
  {
    name: 'list_reminders',
    description: 'List scheduled Android reminders.',
    parameters: { type: 'object', properties: {} },
    label: (_args, locale) => (locale === 'en' ? 'List reminders' : 'Список напоминаний'),
    async run(_args, ctx) {
      const reminders = await listReminders()
      if (!reminders.length) {
        return { ok: true, result: ctx.locale === 'en' ? 'No reminders.' : 'Напоминаний нет.' }
      }
      return {
        ok: true,
        result: reminders
          .map(
            (item) =>
              `- ${new Date(item.at).toLocaleString(ctx.locale === 'en' ? 'en-US' : 'ru-RU')} — ${item.title} (id ${item.id})`
          )
          .join('\n')
      }
    }
  },
  {
    name: 'cancel_reminder',
    description: 'Cancel a scheduled reminder by id (use list_reminders first).',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Cancel reminder ${textArg(args, 'id')}`
        : `Отменить напоминание ${textArg(args, 'id')}`,
    async run(args, ctx) {
      const id = textArg(args, 'id').trim()
      if (!id) return fail('Reminder id is empty.')
      const allowed = await ctx.confirm({
        title: ctx.locale === 'en' ? 'Cancel this reminder?' : 'Отменить напоминание?',
        detail: id,
        kind: 'tool'
      })
      if (!allowed) return fail('The user denied cancelling the reminder.')
      await cancelReminder(id)
      return { ok: true, result: `Reminder ${id} cancelled.` }
    }
  },
  {
    name: 'remember',
    description:
      'Save a durable fact or preference about the user (name, projects, preferred formats, recurring instructions) so future chats remember it.',
    parameters: {
      type: 'object',
      properties: {
        fact: { type: 'string', description: 'Short fact or preference to remember.' }
      },
      required: ['fact']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Remember: ${textArg(args, 'fact').slice(0, 50)}`
        : `Запомнить: ${textArg(args, 'fact').slice(0, 50)}`,
    async run(args) {
      const fact = textArg(args, 'fact').trim().slice(0, 500)
      if (!fact) return fail('Nothing to remember.')
      const items = loadAgentMemory()
      if (!items.some((item) => item.toLowerCase() === fact.toLowerCase())) {
        items.push(fact)
        saveAgentMemory(items)
      }
      return { ok: true, result: `Remembered: ${fact}` }
    }
  },
  {
    name: 'list_memory',
    description: 'List facts about the user saved with remember.',
    parameters: { type: 'object', properties: {} },
    label: (_args, locale) => (locale === 'en' ? 'List memory' : 'Список памяти'),
    async run(_args, ctx) {
      const items = loadAgentMemory()
      if (!items.length) {
        return { ok: true, result: ctx.locale === 'en' ? 'Memory is empty.' : 'Память пуста.' }
      }
      return { ok: true, result: items.map((item, index) => `${index + 1}. ${item}`).join('\n') }
    }
  },
  {
    name: 'forget_memory',
    description: 'Remove a remembered fact by its text or 1-based number from list_memory.',
    parameters: {
      type: 'object',
      properties: {
        fact: { type: 'string', description: 'Text or number from list_memory.' }
      },
      required: ['fact']
    },
    label: (args, locale) =>
      locale === 'en'
        ? `Forget: ${textArg(args, 'fact').slice(0, 50)}`
        : `Забыть: ${textArg(args, 'fact').slice(0, 50)}`,
    async run(args, ctx) {
      const query = textArg(args, 'fact').trim()
      const items = loadAgentMemory()
      let next = items
      if (/^\d+$/.test(query)) {
        const index = Number(query) - 1
        if (index < 0 || index >= items.length) return fail('Memory item not found.')
        next = items.filter((_, itemIndex) => itemIndex !== index)
      } else {
        const lower = query.toLowerCase()
        next = items.filter((item) => !item.toLowerCase().includes(lower))
      }
      if (next.length === items.length) return fail('Memory item not found.')
      saveAgentMemory(next)
      return { ok: true, result: `Removed. Memory items: ${next.length}.` }
    }
  }
]

export async function runMobileTool(
  name: string,
  args: Record<string, unknown>,
  ctx: MobileToolContext
): Promise<MobileToolResult> {
  const tool = mobileTools.find((item) => item.name === name)
  if (!tool) return fail(`Unknown tool: ${name}`)
  try {
    return await tool.run(args, ctx)
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}

export function toolLabel(
  name: string,
  args: Record<string, unknown>,
  locale: 'ru' | 'en'
): string {
  const tool = mobileTools.find((item) => item.name === name)
  return tool ? tool.label(args, locale) : name
}
