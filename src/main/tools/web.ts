import fs from 'node:fs'
import path from 'node:path'
import { load } from 'cheerio'
import { parseHTML } from 'linkedom'
import { Readability } from '@mozilla/readability'
import TurndownService from 'turndown'
import { fileKindOf, ensureParent, relativeDisplay, resolveSafePath } from './paths'
import { extractPdfBuffer, formatBytes } from './extract'
import { translate } from '../../shared/i18n'
import type { ToolDefinition, ToolOutcome } from './types'

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export interface WebSearchResult {
  title: string
  url: string
  snippet: string
}

export interface WebSearchResponse {
  engine: string
  results: WebSearchResult[]
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  laquo: '«',
  raquo: '»',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  bull: '•',
  times: '×',
  deg: '°'
}

function decodeEntitiesOnce(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, code: string) => {
    if (code.startsWith('#')) {
      const point =
        code[1] === 'x' || code[1] === 'X'
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10)
      if (Number.isFinite(point) && point > 0 && point <= 0x10ffff) {
        try {
          return String.fromCodePoint(point)
        } catch {
          return match
        }
      }
      return match
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match
  })
}

/** Decodes HTML entities, including double-encoded ones like &amp;quot;. */
function decodeEntities(value: string): string {
  let text = value
  for (let pass = 0; pass < 2; pass++) {
    const next = decodeEntitiesOnce(text)
    if (next === text) break
    text = next
  }
  return text
}

/**
 * Turns an HTML/XML snippet or title into clean plain text: removes tags,
 * scripts and styles, decodes entities and collapses whitespace.
 */
export function cleanWebText(value: string): string {
  if (!value) return ''
  let text = value.replace(
    /<(script|style|noscript|template|svg)[^>]*>[\s\S]*?<\/\1>/gi,
    ' '
  )
  if (text.includes('<')) {
    try {
      const $ = load(`<div id="__assistant_root__">${text}</div>`)
      text = $('#__assistant_root__').text()
    } catch {
      text = text.replace(/<[^>]*>/g, ' ')
    }
  }
  return decodeEntities(text).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Removes raw HTML/XML tags that survive Markdown conversion, while keeping
 * code fences and Markdown autolinks like <https://example.com> intact.
 */
function stripMarkupNoise(markdown: string): string {
  const parts = markdown.split(/(```[\s\S]*?```)/g)
  const cleaned = parts
    .map((part, index) => {
      if (index % 2 === 1) return part
      const withoutTags = decodeEntities(part)
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(
          /<(script|style|noscript|svg|iframe|template|object|embed)[^>]*>[\s\S]*?<\/\1>/gi,
          ' '
        )
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?\/?>/g, ' ')
      return withoutTags
    })
    .join('')

  return cleaned
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Converts RSS/Atom/sitemap or any XML document into readable text. */
export function xmlToReadable(
  xml: string,
  fallbackTitle: string
): { title: string; content: string } {
  try {
    const $ = load(xml, { xmlMode: true })
    const root = $('rss, feed').first()
    if (root.length) {
      const feedTitle =
        cleanWebText(root.find('channel > title, title').first().text()).slice(0, 300) ||
        fallbackTitle
      const items = root.find('item, entry').toArray()
      const lines = items.slice(0, 30).map((element, index) => {
        const node = $(element)
        const title =
          cleanWebText(node.find('title').first().text()).slice(0, 300) || `#${index + 1}`
        const linkNode = node.find('link').first()
        const link = (linkNode.text().trim() || linkNode.attr('href') || '').trim()
        const description = cleanWebText(
          node.find('description, summary, content').first().text()
        ).slice(0, 2000)
        const date = node.find('pubDate, updated, published').first().text().trim()
        return `${index + 1}. ${title}${date ? ` (${date})` : ''}${
          link ? `\n   ${link}` : ''
        }${description ? `\n   ${description}` : ''}`
      })
      const content = lines.length
        ? lines.join('\n\n')
        : cleanWebText($.root().text()).slice(0, 25_000) || 'Лента не содержит записей.'
      return { title: feedTitle, content }
    }
    const title = cleanWebText($('title').first().text()).slice(0, 300) || fallbackTitle
    const content = cleanWebText($.root().text()).slice(0, 25_000)
    return { title, content: content || 'Документ не содержит текстового содержимого.' }
  } catch {
    const content = cleanWebText(xml).slice(0, 25_000)
    return {
      title: fallbackTitle,
      content: content || 'Документ не содержит текстового содержимого.'
    }
  }
}

function errorDetails(error: unknown): string {
  const any = error as any
  const parts = [
    any?.message,
    any?.cause?.code,
    any?.cause?.message
  ].filter((part): part is string => typeof part === 'string' && part.length > 0)
  return [...new Set(parts)].join(': ')
}

function assertPublicUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('Некорректная ссылка')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Можно открывать только ссылки http и https')
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^f[cd][0-9a-f]{2}:/i.test(host) ||
    /^fe80:/i.test(host)
  ) {
    throw new Error('Локальные и служебные адреса открывать нельзя')
  }
  return url
}

async function fetchText(
  url: string,
  init: RequestInit = {},
  timeoutMs = 25_000
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
        ...(init.headers ?? {})
      }
    })
  } finally {
    clearTimeout(timer)
  }
}

async function searchTavily(
  query: string,
  maxResults: number,
  apiKey: string
): Promise<WebSearchResponse> {
  const res = await fetchText('https://api.tavily.com/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      search_depth: 'basic',
      include_answer: false,
      include_raw_content: false
    })
  })
  if (!res.ok) throw new Error(`Tavily: HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>
  }
  const results = (data.results ?? [])
    .filter((r) => r.url)
    .slice(0, maxResults)
    .map((r) => ({
      title: r.title?.trim() || r.url!,
      url: r.url!,
      snippet: (r.content ?? '').trim()
    }))
  if (!results.length) throw new Error('Tavily не нашёл результатов')
  return { engine: 'Tavily', results }
}

async function searchBrave(
  query: string,
  maxResults: number,
  apiKey: string
): Promise<WebSearchResponse> {
  const url =
    'https://api.search.brave.com/res/v1/web/search?q=' +
    encodeURIComponent(query) +
    `&count=${maxResults}`
  const res = await fetchText(url, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey
    }
  })
  if (!res.ok) throw new Error(`Brave: HTTP ${res.status}`)
  const data = (await res.json()) as {
    web?: { results?: Array<{ title?: string; url?: string; description?: string }> }
  }
  const results = (data.web?.results ?? [])
    .filter((r) => r.url)
    .slice(0, maxResults)
    .map((r) => ({
      title: r.title?.trim() || r.url!,
      url: r.url!,
      snippet: (r.description ?? '').replace(/<[^>]+>/g, '').trim()
    }))
  if (!results.length) throw new Error('Brave не нашёл результатов')
  return { engine: 'Brave', results }
}

async function searchSearx(
  query: string,
  maxResults: number,
  baseUrl: string
): Promise<WebSearchResponse> {
  const base = baseUrl.replace(/\/+$/, '')
  const url = `${base}/search?q=${encodeURIComponent(query)}&format=json&language=ru`
  const res = await fetchText(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`SearXNG: HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>
  }
  const results = (data.results ?? [])
    .filter((r) => r.url)
    .slice(0, maxResults)
    .map((r) => ({
      title: r.title?.trim() || r.url!,
      url: r.url!,
      snippet: (r.content ?? '').trim()
    }))
  if (!results.length) throw new Error('SearXNG не нашёл результатов')
  return { engine: 'SearXNG', results }
}

function decodeDdgUrl(href: string): string {
  if (!href) return ''
  try {
    if (href.startsWith('//')) href = 'https:' + href
    const url = new URL(href, 'https://duckduckgo.com')
    const target = url.searchParams.get('uddg')
    return target ? decodeURIComponent(target) : url.toString()
  } catch {
    return href
  }
}

async function searchDuckDuckGo(
  query: string,
  maxResults: number
): Promise<WebSearchResponse> {
  const results: WebSearchResult[] = []

  // Основной вариант — облегчённая версия: она реже отдаёт капчу.
  const liteRes = await fetchText(
    'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(query),
    { headers: { Accept: 'text/html' } }
  )
  if (liteRes.status === 202) {
    throw new Error('DuckDuckGo HTTP 202 (challenge)')
  }
  if (liteRes.ok) {
    const liteHtml = await liteRes.text()
    const $lite = load(liteHtml)
    $lite('a.result-link').each((_, el) => {
      if (results.length >= maxResults) return
      const title = $lite(el).text().trim()
      const url = decodeDdgUrl($lite(el).attr('href') ?? '')
      const row = $lite(el).closest('tr')
      const snippet =
        row.next().find('.result-snippet').text().trim() ||
        row.find('.result-snippet').text().trim()
      if (title && url && !results.some((item) => item.url === url)) {
        results.push({ title, url, snippet })
      }
    })
  }

  if (results.length === 0) {
    const res = await fetchText(
      'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query),
      { headers: { Accept: 'text/html,application/xhtml+xml' } }
    )
    if (res.ok) {
      const html = await res.text()
      const $ = load(html)
      $('.result').each((_, el) => {
        if (results.length >= maxResults) return
        const link = $(el).find('.result__a').first()
        const title = link.text().trim()
        const url = decodeDdgUrl(link.attr('href') ?? '')
        const snippet = $(el).find('.result__snippet').first().text().trim()
        if (title && url) results.push({ title, url, snippet })
      })
    }
  }

  if (!results.length) {
    throw new Error(
      'DuckDuckGo не вернул результаты. Попробуйте ещё раз или добавьте ключ Tavily в настройках.'
    )
  }
  return { engine: 'DuckDuckGo', results }
}

function decodeBingUrl(href: string): string {
  if (!href) return ''
  try {
    const url = new URL(href, 'https://www.bing.com')
    if (/(^|\.)bing\.com$/i.test(url.hostname) && url.pathname.startsWith('/ck/a')) {
      const raw = url.searchParams.get('u') ?? ''
      const encoded = raw.startsWith('a1') ? raw.slice(2) : raw
      if (!encoded) return ''
      const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
      const decoded = Buffer.from(padded, 'base64').toString('utf8')
      return /^https?:\/\//i.test(decoded) ? decoded : ''
    }
    return /^https?:\/\//i.test(url.toString()) ? url.toString() : ''
  } catch {
    return ''
  }
}

async function searchBing(query: string, maxResults: number): Promise<WebSearchResponse> {
  const res = await fetchText(
    `https://www.bing.com/search?q=${encodeURIComponent(query)}&mkt=ru-RU&setlang=ru&cc=ru&count=${maxResults}`,
    {
      headers: {
        Accept: 'text/html,application/xhtml+xml'
      }
    }
  )
  if (!res.ok) throw new Error(`Bing: HTTP ${res.status}`)
  const html = await res.text()
  const $ = load(html)
  const results: WebSearchResult[] = []

  $('li.b_algo').each((_, el) => {
    if (results.length >= maxResults) return
    const link = $(el).find('h2 a').first()
    const title = cleanWebText(link.text())
    const url = decodeBingUrl(link.attr('href') ?? '')
    const snippet = cleanWebText(
      $(el).find('.b_caption p').first().text() ||
        $(el).find('.b_lineclamp2, .b_lineclamp3, .b_lineclamp4').first().text()
    )
    if (!title || !url || results.some((item) => item.url === url)) return
    results.push({ title, url, snippet })
  })

  if (!results.length) throw new Error('Bing не вернул результаты')
  return { engine: 'Bing', results }
}

async function searchSeznam(query: string, maxResults: number): Promise<WebSearchResponse> {
  const res = await fetchText(`https://search.seznam.cz/?q=${encodeURIComponent(query)}`, {
    headers: { Accept: 'text/html,application/xhtml+xml' }
  })
  if (!res.ok) throw new Error(`Seznam: HTTP ${res.status}`)
  const html = await res.text()
  const $ = load(html)
  const results: WebSearchResult[] = []
  $('h3 a').each((_, el) => {
    if (results.length >= maxResults) return
    const link = $(el)
    const url = (link.attr('href') ?? '').trim()
    const title = cleanWebText(link.text())
    if (!title || !/^https?:\/\//i.test(url)) return
    let hostname = ''
    try {
      hostname = new URL(url).hostname
    } catch {
      return
    }
    if (/(^|\.)seznam\.cz$/i.test(hostname)) return
    if (results.some((item) => item.url === url)) return
    const block = link.closest('div')
    let snippet = ''
    block.children().each((_, child) => {
      const node = $(child)
      if (node.is('h3') || node.find('h3').length || node.find('a').length) return
      const text = cleanWebText(node.text())
      if (text.length > snippet.length) snippet = text
    })
    results.push({ title, url, snippet })
  })
  if (!results.length) throw new Error('Seznam не вернул результаты')
  return { engine: 'Seznam', results }
}

const SEARCH_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'what', 'how', 'are', 'was', 'from', 'that', 'this',
  'news', 'latest', 'today', 'now', 'new', 'best', 'top', 'guide', 'review',
  'как', 'что', 'где', 'когда', 'какая', 'какой', 'какие', 'почему', 'или', 'для', 'про',
  'это', 'мне', 'нам', 'его', 'она', 'они', 'уже', 'ещё', 'еще', 'самый', 'самая',
  'новости', 'сегодня', 'сейчас', 'последние', 'обзор', 'лучшие', 'лучший', 'топ'
])

function queryStems(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => /^[a-zа-я]+$/i.test(token) && token.length >= 3 && !SEARCH_STOPWORDS.has(token))
  return [...new Set(tokens.map((token) => token.slice(0, Math.min(token.length, 5))))]
}

function filterRelevant(query: string, results: WebSearchResult[]): WebSearchResult[] {
  const stems = queryStems(query)
  if (!stems.length) return results
  return results.filter((item) => {
    const haystack = `${item.title} ${item.snippet} ${item.url}`.toLowerCase().replace(/ё/g, 'е')
    return stems.some((stem) => haystack.includes(stem))
  })
}

async function searchWikipedia(query: string, maxResults: number): Promise<WebSearchResponse> {
  const lang = /[а-яё]/i.test(query) ? 'ru' : 'en'
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json` +
    `&srlimit=${maxResults}&srprop=snippet&srsearch=${encodeURIComponent(query)}`
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Assistant/1.4 (desktop assistant; search fallback)',
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(20_000)
  })
  if (!res.ok) throw new Error(`Wikipedia: HTTP ${res.status}`)
  const data = (await res.json()) as {
    query?: { search?: Array<{ title?: string; snippet?: string }> }
  }
  const results = (data.query?.search ?? [])
    .filter((item) => item.title)
    .slice(0, maxResults)
    .map((item) => ({
      title: cleanWebText(item.title ?? ''),
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(
        (item.title ?? '').replace(/\s+/g, '_')
      )}`,
      snippet: cleanWebText(item.snippet ?? '')
    }))
  if (!results.length) throw new Error('Wikipedia не нашла статьи')
  return { engine: 'Wikipedia', results }
}

async function searchBingNews(query: string, maxResults: number): Promise<WebSearchResponse> {
  const res = await fetchText(
    `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=RSS&mkt=ru-RU&setlang=ru&cc=ru`,
    { headers: { Accept: 'application/rss+xml,application/xml,text/xml' } }
  )
  if (!res.ok) throw new Error(`Bing News: HTTP ${res.status}`)
  const xml = await res.text()
  const $ = load(xml, { xmlMode: true })
  const results: WebSearchResult[] = []
  $('item').each((_, el) => {
    if (results.length >= maxResults) return
    const title = cleanWebText($(el).find('title').first().text())
    const rawLink = ($(el).find('link').first().text() || '').trim()
    let url = rawLink
    try {
      const parsed = new URL(rawLink)
      const target = parsed.searchParams.get('url')
      if (target && /^https?:\/\//i.test(target)) url = target
    } catch {
      // keep raw link
    }
    const snippet = cleanWebText($(el).find('description').first().text())
    if (!title || !/^https?:\/\//i.test(url) || results.some((item) => item.url === url)) return
    results.push({ title, url, snippet })
  })
  if (!results.length) throw new Error('Bing News не вернул результаты')
  return { engine: 'Bing News', results }
}

async function searchBingRss(query: string, maxResults: number): Promise<WebSearchResponse> {
  const res = await fetchText(
    `https://www.bing.com/search?format=rss&q=${encodeURIComponent(query)}&mkt=ru-RU&setlang=ru&cc=ru&count=${maxResults}`,
    { headers: { Accept: 'application/rss+xml,application/xml,text/xml' } }
  )
  if (!res.ok) throw new Error(`Bing RSS: HTTP ${res.status}`)
  const xml = await res.text()
  const $ = load(xml, { xmlMode: true })
  const results: WebSearchResult[] = []
  $('item').each((_, el) => {
    if (results.length >= maxResults) return
    const title = cleanWebText($(el).find('title').first().text())
    const url = ($(el).find('link').first().text() || '').trim()
    const snippet = cleanWebText($(el).find('description').first().text())
    if (!title || !/^https?:\/\//i.test(url) || results.some((item) => item.url === url)) return
    results.push({ title, url, snippet })
  })
  if (!results.length) throw new Error('Bing RSS не вернул результаты')
  return { engine: 'Bing', results }
}

const searchCache = new Map<
  string,
  { at: number; response: WebSearchResponse }
>()
const SEARCH_CACHE_TTL = 10 * 60 * 1000

let ddgQueue: Promise<unknown> = Promise.resolve()
let ddgLastCall = 0
let ddgCooldownUntil = 0

async function withDdgSlot<T>(task: () => Promise<T>): Promise<T> {
  if (Date.now() < ddgCooldownUntil) {
    throw new Error('DuckDuckGo временно ограничил запросы')
  }
  let release: () => void = () => undefined
  const previous = ddgQueue
  ddgQueue = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  try {
    const waitMs = Math.max(0, ddgLastCall + 1800 - Date.now())
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs))
    ddgLastCall = Date.now()
    return await task()
  } finally {
    release()
  }
}

function markDdgCooldown(): void {
  ddgCooldownUntil = Date.now() + 60_000
}

export async function searchWeb(
  query: string,
  maxResults: number,
  keys: { tavilyKey?: string; braveKey?: string; searxUrl?: string }
): Promise<WebSearchResponse> {
  const errors: string[] = []
  const limit = Math.min(Math.max(maxResults || 6, 1), 10)
  const cacheKey = `${keys.tavilyKey ? 't' : ''}${keys.braveKey ? 'b' : ''}${keys.searxUrl ?? ''}|${query
    .trim()
    .toLowerCase()}|${limit}`
  const cached = searchCache.get(cacheKey)
  if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL) {
    return cached.response
  }

  const attempts: Array<() => Promise<WebSearchResponse>> = []
  if (keys.tavilyKey) attempts.push(() => searchTavily(query, limit, keys.tavilyKey!))
  if (keys.braveKey) attempts.push(() => searchBrave(query, limit, keys.braveKey!))
  if (keys.searxUrl) attempts.push(() => searchSearx(query, limit, keys.searxUrl!))
  attempts.push(() =>
    withDdgSlot(async () => {
      try {
        return await searchDuckDuckGo(query, limit)
      } catch (error) {
        const message = errorDetails(error)
        if (/HTTP 202|anomaly|не вернул результаты/i.test(message)) markDdgCooldown()
        throw error
      }
    })
  )
  attempts.push(() => searchBing(query, limit))
  attempts.push(() => searchBingRss(query, limit))
  attempts.push(() => searchBingNews(query, limit))
  attempts.push(() => searchSeznam(query, limit))
  attempts.push(() => searchWikipedia(query, limit))

  for (const attempt of attempts) {
    try {
      const response = await attempt()
      const cleanResults = response.results.map((result) => ({
        title: cleanWebText(result.title) || result.url,
        url: result.url,
        snippet: cleanWebText(result.snippet)
      }))
      const filtered =
        response.engine === 'Bing' ||
        response.engine === 'Bing News' ||
        response.engine === 'Seznam'
          ? filterRelevant(query, cleanResults)
          : cleanResults
      if (!filtered.length) throw new Error(`${response.engine} вернул нерелевантные результаты`)
      const finalResponse = { engine: response.engine, results: filtered }
      searchCache.set(cacheKey, { at: Date.now(), response: finalResponse })
      return finalResponse
    } catch (error) {
      errors.push(errorDetails(error))
    }
  }
  throw new Error(`Поиск не удался. ${errors.join('; ')}`)
}

export function htmlToMarkdown(html: string, url: string): { title: string; content: string } {
  const turndown = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-'
  })
  turndown.remove(['script', 'style', 'noscript', 'iframe', 'form'])

  let title = ''
  let content = ''

  try {
    const { document } = parseHTML(html)
    const article = new Readability(document as unknown as Document, {
      charThreshold: 80
    }).parse()
    if (article && article.content) {
      title = article.title || ''
      content = turndown.turndown(article.content)
    }
  } catch {
    // fallback ниже
  }

  if (!content.trim()) {
    const $ = load(html)
    title = $('title').first().text().trim()
    $('script, style, noscript, iframe, nav, footer, header, aside, form, svg').remove()
    const main = $('main, article, [role="main"]').first()
    const htmlPart = main.length ? main.html() : $('body').html()
    content = turndown.turndown(htmlPart ?? '')
  }

  content = stripMarkupNoise(
    content
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
  )

  if (!content) {
    const $ = load(html)
    content = cleanWebText($('body').text())
  }

  return { title: cleanWebText(title) || url, content }
}

async function fetchPage(url: string): Promise<{ title: string; content: string }> {
  const target = assertPublicUrl(url)
  const res = await fetchText(target.toString(), {
    headers: { Accept: 'text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5' }
  })
  if (!res.ok) throw new Error(`Сайт ответил HTTP ${res.status}`)
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase()

  if (contentType.includes('application/pdf')) {
    const buffer = Buffer.from(await res.arrayBuffer())
    if (buffer.length > 40 * 1024 * 1024) throw new Error('PDF слишком большой')
    const extracted = await extractPdfBuffer(buffer)
    return { title: target.pathname.split('/').pop() || 'PDF', content: extracted.text }
  }

  if (
    contentType.includes('image/') ||
    contentType.includes('application/zip') ||
    contentType.includes('application/octet-stream')
  ) {
    throw new Error('По этой ссылке не текстовая страница, а файл. Используйте download_file.')
  }

  const buffer = Buffer.from(await res.arrayBuffer())
  if (buffer.length > 15 * 1024 * 1024) throw new Error('Страница слишком большая')
  const html = buffer.toString('utf8')

  if (contentType.includes('text/plain') || contentType.includes('application/json')) {
    const textBody = decodeEntities(html.slice(0, 25_000))
    return {
      title: target.pathname.split('/').pop() || target.hostname,
      content: textBody.trim()
    }
  }

  const start = html.trimStart().slice(0, 400)
  const looksLikeXml =
    !contentType.includes('xhtml') &&
    (contentType.includes('xml') ||
      /^<\?xml[\s\S]{0,300}<(rss|feed|urlset|sitemapindex)\b/i.test(start) ||
      /^<(rss|feed|urlset|sitemapindex)\b/i.test(start))
  if (looksLikeXml) {
    return xmlToReadable(html, target.pathname.split('/').pop() || target.hostname)
  }

  return htmlToMarkdown(html, target.toString())
}

export const webTools: ToolDefinition[] = [
  {
    name: 'web_search',
    description:
      'Найти информацию в интернете. Возвращает список результатов: заголовок, ссылку и краткое описание. Используй для свежих новостей, фактов, цен, расписаний и всего, что могло измениться.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Поисковый запрос.' },
        max_results: {
          type: 'number',
          description: 'Сколько результатов вернуть (1–10, по умолчанию 6).'
        }
      },
      required: ['query'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Ищу в интернете: «{query}»', {
        query: String(args.query ?? '')
      }),
    run: async (args, ctx) => {
      const query = String(args.query ?? '').trim()
      if (!query) return { ok: false, summary: 'Пустой поисковый запрос' }
      try {
        const settings = getSearchSettings()
        const response = await searchWeb(query, Number(args.max_results) || 6, settings)
        const lines = response.results.map(
          (r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet || 'Без описания.'}`
        )
        return {
          ok: true,
          summary: `Результаты поиска (${response.engine}) по запросу «${query}»:\n\n${lines.join('\n\n')}`,
          details: `Найдено ${response.results.length} результатов`
        }
      } catch (error) {
        return {
          ok: false,
          summary: error instanceof Error ? error.message : String(error)
        }
      }
    }
  },
  {
    name: 'open_url',
    description:
      'Открыть веб-страницу и прочитать её содержимое в виде текста. Используй после web_search, чтобы изучить источник подробнее.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Ссылка на страницу (http/https).' },
        max_chars: {
          type: 'number',
          description: 'Сколько символов вернуть (по умолчанию 20000).'
        }
      },
      required: ['url'],
      additionalProperties: false
    },
    label: (args, locale) => {
      try {
        const host = new URL(String(args.url ?? '')).hostname.replace(/^www\./, '')
        return translate(locale, 'Читаю сайт {host}', { host })
      } catch {
        return translate(locale, 'Читаю сайт')
      }
    },
    run: async (args) => {
      const url = String(args.url ?? '').trim()
      if (!url) return { ok: false, summary: 'Не указана ссылка' }
      try {
        const page = await fetchPage(url)
        const limit = Math.min(Math.max(Number(args.max_chars) || 20000, 1000), 40000)
        const rawContent = page.content.trim() || 'Страница не содержит текстового содержимого.'
        const content =
          rawContent.length > limit
            ? rawContent.slice(0, limit) + '\n\n…[страница обрезана]'
            : rawContent
        return {
          ok: true,
          summary: `Страница «${page.title}» (${url}):\n\n${content}`,
          details: `${page.content.length.toLocaleString('ru-RU')} символов`
        }
      } catch (error) {
        return {
          ok: false,
          summary: `Не удалось открыть страницу: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }
  },
  {
    name: 'download_file',
    description:
      'Скачать файл по ссылке (например, картинку для презентации или PDF) в рабочую папку.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Прямая ссылка на файл.' },
        path: {
          type: 'string',
          description:
            'Куда сохранить, например «Картинки/схема.png». Если не указать — в папку «Загрузки».'
        }
      },
      required: ['url'],
      additionalProperties: false
    },
    label: (args, locale) => {
      try {
        const name = decodeURIComponent(
          new URL(String(args.url ?? '')).pathname.split('/').pop() || 'файл'
        )
        return translate(locale, 'Скачиваю {name}', { name })
      } catch {
        return translate(locale, 'Скачиваю файл')
      }
    },
    run: async (args, ctx) => {
      const url = String(args.url ?? '').trim()
      try {
        const target = assertPublicUrl(url)
        const res = await fetchText(target.toString(), { headers: { Accept: '*/*' } })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const length = Number(res.headers.get('content-length') ?? 0)
        if (length > 30 * 1024 * 1024) throw new Error('Файл больше 30 МБ')
        const buffer = Buffer.from(await res.arrayBuffer())
        if (buffer.length > 30 * 1024 * 1024) throw new Error('Файл больше 30 МБ')

        let destination: string
        if (args.path) {
          destination = resolveSafePath(ctx, args.path)
        } else {
          const urlName = decodeURIComponent(target.pathname.split('/').pop() || 'файл')
          destination = resolveSafePath(ctx, path.join('Загрузки', urlName))
        }
        if (!path.extname(destination)) {
          const contentType = res.headers.get('content-type') ?? ''
          const ext = contentType.includes('png')
            ? '.png'
            : contentType.includes('jpeg')
              ? '.jpg'
              : contentType.includes('pdf')
                ? '.pdf'
                : ''
          if (ext) destination += ext
        }
        ensureParent(destination)
        fs.writeFileSync(destination, buffer)
        return {
          ok: true,
          summary: `Файл скачан: «${relativeDisplay(ctx, destination)}» (${formatBytes(buffer.length)}).`,
          files: [
            {
              path: destination,
              name: path.basename(destination),
              kind: fileKindOf(destination),
              size: buffer.length
            }
          ]
        }
      } catch (error) {
        return {
          ok: false,
          summary: `Не удалось скачать файл: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }
  }
]

// Настройки поиска передаются из runtime, чтобы не тянуть electron в этот модуль при тестах.
let searchSettingsProvider: () => {
  tavilyKey?: string
  braveKey?: string
  searxUrl?: string
} = () => ({})

export function setSearchSettingsProvider(provider: typeof searchSettingsProvider): void {
  searchSettingsProvider = provider
}

export function getSearchSettings() {
  return searchSettingsProvider()
}
