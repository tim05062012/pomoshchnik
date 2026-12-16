import fs from 'node:fs'
import path from 'node:path'
import { chromium, type BrowserContext, type Page } from 'playwright-core'
import { dataDir, ensureDir } from '../paths'
import { getSettings } from '../settings'
import { approveComputerUse, disabledMessage } from './computer'
import type { ToolContext, ToolDefinition, ToolOutcome } from './types'

interface BrowserNode {
  ref?: string
  depth: number
  tag: string
  text: string
  detail?: string
}

interface BrowserSnapshot {
  title: string
  url: string
  rows: BrowserNode[]
  text: string
  truncated: boolean
}

let context: BrowserContext | null = null
let activePage: Page | null = null

function findBrowserExecutable(): string | undefined {
  const candidates: string[] = []
  if (process.env.POMOSHCHNIK_BROWSER_PATH) candidates.push(process.env.POMOSHCHNIK_BROWSER_PATH)
  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA
    ].filter((value): value is string => Boolean(value))
    for (const root of roots) {
      candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'))
      candidates.push(path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge')
    candidates.push('/Applications/Chromium.app/Contents/MacOS/Chromium')
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium')
    candidates.push('/usr/bin/chromium-browser', '/usr/bin/microsoft-edge')
  }
  return candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate)
    } catch {
      return false
    }
  })
}

async function ensurePage(locale: 'ru' | 'en'): Promise<Page> {
  if (context && activePage && !activePage.isClosed()) return activePage
  if (!context) {
    const executablePath = findBrowserExecutable()
    if (!executablePath) {
      throw new Error(
        locale === 'en'
          ? 'Chrome or Edge was not found. Install a Chromium browser or set POMOSHCHNIK_BROWSER_PATH.'
          : 'Chrome или Edge не найдены. Установите браузер на Chromium или задайте POMOSHCHNIK_BROWSER_PATH.'
      )
    }
    const profile = ensureDir(path.join(dataDir(), 'browser-profile'))
    context = await chromium.launchPersistentContext(profile, {
      executablePath,
      headless: process.env.POMOSHCHNIK_BROWSER_HEADLESS === '1',
      viewport: null,
      args: [
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-features=Translate,msEdgeTranslate',
        '--start-maximized'
      ]
    })
    context.on('close', () => {
      context = null
      activePage = null
    })
    activePage = await context.newPage()
  }
  if (context.pages().length > 0) {
    activePage = context.pages()[context.pages().length - 1]
  } else {
    activePage = await context.newPage()
  }
  return activePage
}

export async function closeBrowser(): Promise<void> {
  const current = context
  context = null
  activePage = null
  if (current) await current.close().catch(() => undefined)
}

function normalizeBrowserUrl(input: string, locale: 'ru' | 'en'): string {
  const raw = input.trim()
  if (!raw) throw new Error(locale === 'en' ? 'URL is empty.' : 'Не указан адрес.')
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw)
    ? raw
    : /^[\w.-]+\.[a-z]{2,}/i.test(raw)
      ? `https://${raw}`
      : `https://www.google.com/search?q=${encodeURIComponent(raw)}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    throw new Error(locale === 'en' ? 'Invalid URL.' : 'Некорректный адрес.')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(locale === 'en' ? 'Only HTTP/HTTPS pages are allowed.' : 'Разрешены только HTTP/HTTPS страницы.')
  }
  return parsed.toString()
}

async function snapshotPage(page: Page, maxElements: number): Promise<BrowserSnapshot> {
  return page.evaluate(
    ({ limit }) => {
      document.querySelectorAll('[data-assistant-ref]').forEach((element) => {
        element.removeAttribute('data-assistant-ref')
      })
      const rows: Array<{
        ref?: string
        depth: number
        tag: string
        text: string
        detail?: string
      }> = []
      let counter = 0
      const clean = (value: unknown): string =>
        String(value ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 220)
      const visible = (element: Element): boolean => {
        const style = getComputedStyle(element)
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false
        }
        const rect = element.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }
      const interactiveRoles = new Set([
        'button',
        'link',
        'textbox',
        'checkbox',
        'radio',
        'combobox',
        'menuitem',
        'tab',
        'option',
        'switch'
      ])
      const textTags = new Set([
        'H1',
        'H2',
        'H3',
        'H4',
        'H5',
        'H6',
        'P',
        'LI',
        'TD',
        'TH',
        'PRE',
        'BLOCKQUOTE',
        'CAPTION',
        'LABEL',
        'FIGCAPTION'
      ])
      const skipTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS'])
      const walk = (element: Element, depth: number): void => {
        if (rows.length >= limit) return
        if (!(element instanceof HTMLElement)) return
        const tagName = element.tagName.toUpperCase()
        if (skipTags.has(tagName)) return
        if (!visible(element)) return
        const tag = element.tagName.toLowerCase()
        const role = (element.getAttribute('role') ?? '').toLowerCase()
        const interactive =
          ['A', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(tagName) ||
          interactiveRoles.has(role) ||
          element.isContentEditable ||
          element.hasAttribute('onclick')
        if (interactive) {
          const isAnchor = tagName === 'A'
          if (isAnchor && !element.getAttribute('href') && !role) {
            // Anchor without href is not actionable.
          } else {
            counter += 1
            const ref = `e${counter}`
            element.setAttribute('data-assistant-ref', ref)
            const input = element as HTMLInputElement
            let detail = ''
            let text = clean(
              element.getAttribute('aria-label') ||
                element.getAttribute('title') ||
                (element as HTMLElement).innerText ||
                element.getAttribute('placeholder') ||
                input.value ||
                element.getAttribute('alt') ||
                ''
            )
            if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
              const type = element.getAttribute('type') || tag
              if (type && type !== 'text') detail += ` type=${type}`
              if (input.value) detail += ` value=${JSON.stringify(clean(input.value))}`
              if (element.getAttribute('placeholder')) {
                detail += ` placeholder=${JSON.stringify(clean(element.getAttribute('placeholder')))}`
              }
              if (tagName === 'INPUT' && (type === 'checkbox' || type === 'radio')) {
                detail += input.checked ? ' checked' : ' unchecked'
              }
              if ((element as HTMLButtonElement).disabled) detail += ' disabled'
              if (tagName === 'SELECT') {
                const options = Array.from((element as HTMLSelectElement).options)
                  .slice(0, 20)
                  .map((option) => `${option.value || ''}:${clean(option.text)}`)
                  .join(', ')
                if (options) detail += ` options=[${options}]`
              }
              if (!text) text = clean(input.value || element.getAttribute('placeholder') || '')
            } else if (isAnchor) {
              const href = element.getAttribute('href')
              if (href) detail += ` href=${clean(href)}`
            }
            rows.push({ ref, depth, tag, text, detail: detail.trim() })
          }
        } else if (textTags.has(tagName)) {
          const text = clean((element as HTMLElement).innerText)
          if (text && !(element as HTMLElement).querySelector('a,button,input,select,textarea')) {
            rows.push({ depth, tag, text })
          }
        }
        if (rows.length >= limit) return
        for (const child of Array.from(element.children)) {
          walk(child, depth + 1)
          if (rows.length >= limit) return
        }
      }
      if (document.body) walk(document.body, 0)
      const bodyText = clean(document.body?.innerText ?? '').slice(0, 5000)
      return {
        title: document.title,
        url: location.href,
        rows,
        text: bodyText,
        truncated: rows.length >= limit
      }
    },
    { limit: Math.max(20, Math.min(500, Math.round(maxElements))) }
  )
}

function formatSnapshot(snapshot: BrowserSnapshot, locale: 'ru' | 'en'): string {
  const lines: string[] = []
  lines.push(
    locale === 'en'
      ? `Browser page: "${snapshot.title}" ${snapshot.url}`
      : `Страница браузера: «${snapshot.title}» ${snapshot.url}`
  )
  if (!snapshot.rows.length) {
    lines.push(locale === 'en' ? 'No visible interactive elements or text found.' : 'Видимых элементов и текста не найдено.')
  } else {
    lines.push(
      locale === 'en'
        ? 'Elements (refs work with browser_action):'
        : 'Элементы (ref работают с browser_action):'
    )
    for (const row of snapshot.rows) {
      const indent = '  '.repeat(Math.min(row.depth, 10))
      const parts = [`${indent}${row.ref ? `${row.ref} ` : ''}${row.tag}`]
      if (row.text) parts.push(JSON.stringify(row.text))
      if (row.detail) parts.push(row.detail)
      lines.push(parts.join(' '))
    }
  }
  if (snapshot.truncated) {
    lines.push(locale === 'en' ? 'Snapshot truncated. Increase maxElements or scroll.' : 'Снимок обрезан. Увеличьте maxElements или прокрутите.')
  }
  if (snapshot.text) {
    lines.push(locale === 'en' ? 'Page text:' : 'Текст страницы:')
    lines.push(snapshot.text)
  }
  return lines.join('\n')
}

function actionLabel(action: string, locale: 'ru' | 'en'): string {
  if (locale === 'en') return `Browser: ${action}`
  const names: Record<string, string> = {
    click: 'клик',
    fill: 'заполнить',
    press: 'клавиша',
    select: 'выбрать',
    check: 'отметить',
    uncheck: 'снять',
    scroll: 'прокрутить',
    wait: 'ожидание',
    back: 'назад',
    reload: 'обновить'
  }
  return `Браузер: ${names[action] ?? action}`
}

export const browserTools: ToolDefinition[] = [
  {
    name: 'browser_open',
    description:
      'Open a URL in a real Chrome/Edge browser window using a persistent profile (logins are kept). Use this for websites: open the page, then browser_snapshot and browser_action. Only HTTP/HTTPS pages are allowed.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL or search query.' },
        newTab: { type: 'string', description: 'Set to "true" to open a new tab.' }
      },
      required: ['url']
    },
    label: (args, locale) => {
      const url = String(args.url ?? '').slice(0, 70)
      return locale === 'en' ? `Open browser: ${url}` : `Открыть в браузере: ${url}`
    },
    async run(args, ctx): Promise<ToolOutcome> {
      const settings = getSettings()
      if (!settings.computer.enabled) return { ok: false, summary: disabledMessage(ctx.locale) }
      let url: string
      try {
        url = normalizeBrowserUrl(String(args.url ?? ''), ctx.locale)
      } catch (error) {
        return { ok: false, summary: error instanceof Error ? error.message : String(error) }
      }
      const allowed = await approveComputerUse(
        ctx,
        'browser',
        ctx.locale === 'en' ? `Open browser page: ${url}` : `Открыть страницу браузера: ${url}`,
        url
      )
      if (!allowed) {
        return {
          ok: false,
          summary: ctx.locale === 'en' ? 'The user denied browser control.' : 'Пользователь запретил управление браузером.'
        }
      }
      try {
        const page = await ensurePage(ctx.locale)
        const newTab = String(args.newTab ?? '').toLowerCase() === 'true'
        const target = newTab && context ? await context.newPage() : page
        if (newTab && context) activePage = target
        await target.goto(url, { waitUntil: 'domcontentloaded', timeout: 35_000 })
        await target.waitForTimeout(500)
        const title = await target.title()
        const finalUrl = target.url()
        return {
          ok: true,
          summary:
            ctx.locale === 'en'
              ? `Opened "${title}" (${finalUrl}). Take browser_snapshot to see elements.`
              : `Открыта страница «${title}» (${finalUrl}). Сделайте browser_snapshot, чтобы увидеть элементы.`
        }
      } catch (error) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? `Could not open the page: ${error instanceof Error ? error.message : String(error)}`
              : `Не удалось открыть страницу: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    }
  },
  {
    name: 'browser_snapshot',
    description:
      'Read the current browser page as a compact structured tree: page title/URL, visible interactive elements with refs (buttons, links, inputs, selects), headings/paragraphs and page text. Works with text-only models. Take a new snapshot after the page changes.',
    parameters: {
      type: 'object',
      properties: {
        maxElements: { type: 'number', description: 'Maximum DOM elements, 20-500 (default 240).' }
      }
    },
    label: (_args, locale) => (locale === 'en' ? 'Read browser page' : 'Прочитать страницу браузера'),
    async run(args, ctx): Promise<ToolOutcome> {
      const settings = getSettings()
      if (!settings.computer.enabled) return { ok: false, summary: disabledMessage(ctx.locale) }
      const allowed = await approveComputerUse(
        ctx,
        'browser',
        ctx.locale === 'en' ? 'Read the current browser page' : 'Прочитать текущую страницу браузера',
        ctx.locale === 'en' ? 'Browser' : 'Браузер'
      )
      if (!allowed) {
        return {
          ok: false,
          summary: ctx.locale === 'en' ? 'The user denied browser control.' : 'Пользователь запретил управление браузером.'
        }
      }
      try {
        const page = await ensurePage(ctx.locale)
        const maxElements = typeof args.maxElements === 'number' ? args.maxElements : 240
        const snapshot = await snapshotPage(page, maxElements)
        const tabs = context
          ? context
              .pages()
              .map((item, index) => `${index + 1}. ${item.url()}`)
              .slice(0, 12)
          : []
        const formatted = formatSnapshot(snapshot, ctx.locale)
        return {
          ok: true,
          summary: tabs.length > 1 ? `${formatted}\n\nTabs:\n${tabs.join('\n')}` : formatted
        }
      } catch (error) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? `Could not read the browser page: ${error instanceof Error ? error.message : String(error)}`
              : `Не удалось прочитать страницу: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    }
  },
  {
    name: 'browser_action',
    description:
      'Interact with the current browser page using refs from browser_snapshot. Actions: click, fill, press, select, check, uncheck, scroll, wait, back, reload. After an action take a fresh browser_snapshot. Prefer fill for inputs and click for buttons/links.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['click', 'fill', 'press', 'select', 'check', 'uncheck', 'scroll', 'wait', 'back', 'reload'],
          description: 'Action to perform.'
        },
        ref: { type: 'string', description: 'Element ref from browser_snapshot, e.g. e12.' },
        value: { type: 'string', description: 'Text for fill/select, or number for scroll/wait.' },
        key: { type: 'string', description: 'Key for press when ref is empty, e.g. Enter.' },
        amount: { type: 'number', description: 'Scroll pixels (positive down) or wait ms.' }
      },
      required: ['action']
    },
    label: (args, locale) => actionLabel(String(args.action ?? 'action').toLowerCase(), locale),
    async run(args, ctx): Promise<ToolOutcome> {
      const settings = getSettings()
      if (!settings.computer.enabled) return { ok: false, summary: disabledMessage(ctx.locale) }
      const action = String(args.action ?? '').trim().toLowerCase()
      const ref = String(args.ref ?? '').trim()
      const value = typeof args.value === 'string' ? args.value : String(args.value ?? '')
      const key = typeof args.key === 'string' ? args.key : ''
      const allowed = await approveComputerUse(
        ctx,
        'browser',
        ctx.locale === 'en'
          ? `Browser ${action}${ref ? ` ${ref}` : ''}${value ? `: ${value.slice(0, 80)}` : ''}`
          : `Браузер ${action}${ref ? ` ${ref}` : ''}${value ? `: ${value.slice(0, 80)}` : ''}`,
        ctx.locale === 'en' ? 'Browser' : 'Браузер'
      )
      if (!allowed) {
        return {
          ok: false,
          summary: ctx.locale === 'en' ? 'The user denied this browser action.' : 'Пользователь запретил это действие в браузере.'
        }
      }
      try {
        const page = await ensurePage(ctx.locale)
        const locator = ref ? page.locator(`[data-assistant-ref="${ref}"]`).first() : null
        const needsElement = ['click', 'fill', 'press', 'select', 'check', 'uncheck'].includes(action)
        if (needsElement && action !== 'press' && !locator) {
          return {
            ok: false,
            summary:
              ctx.locale === 'en'
                ? 'Element ref is missing. Take a browser_snapshot first.'
                : 'Не указан ref элемента. Сначала сделайте browser_snapshot.'
          }
        }
        switch (action) {
          case 'click':
            await locator!.click({ timeout: 8000 })
            break
          case 'fill':
            await locator!.fill(value, { timeout: 8000 })
            break
          case 'press':
            if (locator) await locator.press(key || value || 'Enter', { timeout: 8000 })
            else await page.keyboard.press(key || value || 'Enter')
            break
          case 'select':
            await locator!.selectOption(value, { timeout: 8000 })
            break
          case 'check':
            await locator!.check({ timeout: 8000 })
            break
          case 'uncheck':
            await locator!.uncheck({ timeout: 8000 })
            break
          case 'scroll': {
            const amount =
              typeof args.amount === 'number' ? args.amount : Number(value) || 600
            if (locator) await locator.scrollIntoViewIfNeeded()
            await page.mouse.wheel(0, Math.max(-10000, Math.min(10000, amount)))
            break
          }
          case 'wait': {
            const ms =
              typeof args.amount === 'number' ? args.amount : Number(value) || 1000
            await page.waitForTimeout(Math.max(100, Math.min(10_000, ms)))
            break
          }
          case 'back':
            await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => undefined)
            break
          case 'reload':
            await page.reload({ waitUntil: 'domcontentloaded', timeout: 20_000 })
            break
          default:
            return {
              ok: false,
              summary:
                ctx.locale === 'en'
                  ? `Unknown browser action: ${action || '(empty)'}`
                  : `Неизвестное действие браузера: ${action || '(пусто)'}`
            }
        }
        await page.waitForTimeout(250)
        const title = await page.title()
        return {
          ok: true,
          summary:
            ctx.locale === 'en'
              ? `${action} done on "${title}". Take a fresh browser_snapshot if the page changed.`
              : `${action} выполнено на странице «${title}». Если страница изменилась, сделайте новый browser_snapshot.`
        }
      } catch (error) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? `Browser action failed: ${error instanceof Error ? error.message : String(error)}`
              : `Действие в браузере не удалось: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    }
  }
]
