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
  openPhoneApp,
  phoneAction,
  phoneSnapshot,
  phoneStatus
} from './phone'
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
            'global_quick_settings'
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
      const global = action.startsWith('global_')
      if (!global && !textArg(args, 'id').trim()) {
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
