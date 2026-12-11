import { execFileSync } from 'node:child_process'
import http from 'node:http'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
function adb(...args) { return execFileSync('adb', args, { encoding: 'utf8' }).trim() }
const requests = []
const server = http.createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    requests.push({ url: request.url, body })
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache'
    })
    response.write('data: {"choices":[{"delta":{"content":"Я вижу изображение"}}]}\n\n')
    response.write('data: [DONE]\n\n')
    response.end()
  })
})
await new Promise((resolve) => server.listen(18091, '127.0.0.1', resolve))

adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3000)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9255', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9255')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  Object.assign(config, {
    mode: 'standalone',
    presetId: 'custom',
    baseUrl: 'http://10.0.2.2:18091/v1',
    apiKey: 'test',
    model: 'mock-model',
    locale: 'ru',
    insultGuard: false,
    temperature: 0.4
  })
  localStorage.removeItem('assistant.chats')
  localStorage.setItem('assistant.config', JSON.stringify(config))
})
await page.reload()
await page.waitForSelector('.composer textarea')
// 1x1 transparent PNG.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)
await page.setInputFiles('input[type=file]', {
  name: 'pixel.png',
  mimeType: 'image/png',
  buffer: png
})
await wait(700)
console.log('pending thumbs:', await page.evaluate(() => document.querySelectorAll('.pending-thumb').length))
await page.fill('.composer textarea', 'Что на картинке?')
await page.evaluate(() => document.querySelector('.send')?.click())
for (let index = 0; index < 30; index++) {
  if (requests.length) break
  await wait(500)
}
console.log('requests:', requests.length)
if (requests.length) {
  const payload = JSON.parse(requests[0].body)
  const last = payload.messages[payload.messages.length - 1]
  console.log('content is array:', Array.isArray(last.content))
  console.log(
    'parts:',
    Array.isArray(last.content) ? last.content.map((part) => part.type).join(',') : typeof last.content
  )
  console.log(
    'image url prefix:',
    Array.isArray(last.content)
      ? String(last.content.find((part) => part.type === 'image_url')?.image_url?.url).slice(0, 30)
      : 'none'
  )
}
await wait(2500)
console.log(
  'bubble images:',
  await page.evaluate(() => document.querySelectorAll('.bubble-images img').length)
)
console.log(
  'answer:',
  JSON.stringify(await page.evaluate(() => document.body.innerText.slice(-120)))
)
server.close()
await browser.close().catch(() => {})
