import { createServer } from 'node:http'
import { shell } from 'electron'
import { createPkce } from './pkce'

const AUTH_URL = 'https://openrouter.ai/auth'
const KEYS_URL = 'https://openrouter.ai/api/v1/auth/keys'
const TIMEOUT = 5 * 60 * 1000

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Assistant</title></head>
<body style="font-family:Segoe UI,Arial,sans-serif;background:#f6f4ef;color:#232323;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px;padding:24px">
<h1 style="font-size:22px;margin:0 0 12px">Готово</h1>
<p style="color:#666;line-height:1.5">Assistant подключён к OpenRouter. Вернитесь в приложение — окно можно закрыть.</p>
</div></body></html>`

/**
 * OpenRouter supports OAuth for desktop apps without a client secret: a PKCE
 * challenge goes to openrouter.ai/auth, the localhost callback returns a code,
 * and the code is exchanged for a regular OpenRouter API key.
 */
export async function beginOpenRouterOAuth(): Promise<{ key: string }> {
  const pkce = createPkce()
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  if (!port) {
    server.close()
    throw new Error('Не удалось открыть локальный порт для входа OpenRouter')
  }
  const callback = `http://127.0.0.1:${port}/callback`
  const authUrl =
    `${AUTH_URL}?callback_url=${encodeURIComponent(callback)}` +
    `&code_challenge=${encodeURIComponent(pkce.challenge)}&code_challenge_method=S256`

  const codePromise = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      server.close()
      reject(new Error('Вход в OpenRouter не завершён за 5 минут'))
    }, TIMEOUT)
    server.on('request', (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/callback') {
        response.writeHead(404)
        response.end()
        return
      }
      const code = url.searchParams.get('code')
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      response.end(PAGE)
      clearTimeout(timer)
      server.close()
      if (code) resolve(code)
      else reject(new Error('OpenRouter не вернул код авторизации'))
    })
  })

  await shell.openExternal(authUrl)
  const code = await codePromise
  const response = await fetch(KEYS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      code_verifier: pkce.verifier,
      code_challenge_method: 'S256'
    })
  })
  if (!response.ok) {
    throw new Error(`OpenRouter вернул HTTP ${response.status}`)
  }
  const data = (await response.json()) as { key?: string }
  if (!data.key) throw new Error('OpenRouter не вернул ключ')
  return { key: data.key }
}
