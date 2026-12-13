import { Capacitor, CapacitorHttp } from '@capacitor/core'

function decode(value: string): string {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function fetchHtml(url: string): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.get({
      url,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
        Accept: 'text/html'
      },
      connectTimeout: 15_000,
      readTimeout: 20_000
    })
    return typeof response.data === 'string' ? response.data : ''
  }
  const response = await fetch(url, { headers: { Accept: 'text/html' } })
  return response.text()
}

/** Lightweight DuckDuckGo search with no API key. */
export async function searchWeb(query: string): Promise<string> {
  const trimmed = query.trim()
  if (!trimmed) return ''
  try {
    const html = await fetchHtml(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`
    )
    const results: string[] = []
    const linkPattern =
      /<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g
    const snippetPattern =
      /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g
    const links = [...html.matchAll(linkPattern)]
    const snippets = [...html.matchAll(snippetPattern)]
    for (let index = 0; index < Math.min(links.length, 5); index++) {
      const url = links[index][1]
      const title = decode(links[index][2])
      const snippet = snippets[index] ? decode(snippets[index][1]) : ''
      if (!title) continue
      results.push(`- ${title}${snippet ? `: ${snippet}` : ''}\n  ${url}`)
    }
    if (!results.length) return ''
    return `Результаты поиска в интернете:\n${results.join('\n')}`.slice(0, 6000)
  } catch {
    return ''
  }
}
