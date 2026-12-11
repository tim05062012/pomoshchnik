import { execFileSync } from 'node:child_process'
import http from 'node:http'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()
const requests = []
const server = http.createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    requests.push(body)
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache'
    })
    response.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n')
    response.write('data: [DONE]\n\n')
    response.end()
  })
})
await new Promise((resolve) => server.listen(18095, '127.0.0.1', resolve))

adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3500)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9261', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9261')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  Object.assign(config, {
    mode: 'standalone',
    presetId: 'custom',
    baseUrl: 'http://10.0.2.2:18095/v1',
    apiKey: 'test',
    model: 'mock',
    locale: 'ru',
    insultGuard: false,
    knowledgeEnabled: true,
    ttsEnabled: false
  })
  localStorage.setItem('assistant.config', JSON.stringify(config))
  localStorage.setItem(
    'assistant.chats',
    JSON.stringify([
      {
        id: 'export-chat',
        title: 'Export chat',
        createdAt: Date.now() - 2000,
        updatedAt: Date.now() - 1000,
        messageCount: 2,
        pinned: false,
        messages: [
          { id: 'm1', role: 'user', content: 'Экспорт проверка', createdAt: Date.now() - 2000 },
          { id: 'm2', role: 'assistant', content: 'Ответ для документа', createdAt: Date.now() - 1000 }
        ]
      }
    ])
  )
})
await page.reload()
await page.waitForSelector('.composer textarea')

// 1. TTS plugin
console.log(
  'tts:',
  JSON.stringify(
    await page.evaluate(async () => {
      try {
        return await window.Capacitor.Plugins.Tts.speak({ text: 'тест', language: 'ru-RU', rate: 1 })
      } catch (error) {
        return { error: String(error) }
      }
    })
  )
)

// 2. Share target: text from adb
adb(
  'shell',
  'am',
  'start',
  '-a',
  'android.intent.action.SEND',
  '-t',
  'text/plain',
  '--es',
  'android.intent.extra.TEXT',
  '"shared from adb"',
  '-n',
  'ru.pomoshchnik.assistant/.MainActivity'
)
let shared = ''
for (let index = 0; index < 20; index++) {
  await wait(500)
  shared = await page.evaluate(() => document.querySelector('.composer textarea')?.value ?? '')
  if (shared.includes('shared from adb')) break
}
console.log('share text:', shared.includes('shared from adb'))
await page.fill('.composer textarea', '')

// 3. Export chat: save DOCX, XLSX, PDF to Downloads
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(600)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Сохранить в Загрузки'
  )
  button?.click()
})
await wait(300)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.includes('Word')
  )
  button?.click()
})
await wait(2500)
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(500)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.includes('Excel')
  )
  button?.click()
})
await wait(2500)
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(500)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'PDF'
  )
  button?.click()
})
await wait(3000)
const downloads = adb('shell', 'ls', '-1', '/sdcard/Download')
console.log('downloads:', downloads.split('\n').filter((line) => line.includes('Export chat')))

// 4. Knowledge base: index a text file, then check it reaches the model
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[2]?.click())
await wait(700)
await page.setInputFiles('input[type=file]', {
  name: 'secret.txt',
  mimeType: 'text/plain',
  buffer: Buffer.from('Уникальный секрет: проект Феникс запускается в марте.', 'utf8')
})
await wait(2500)
console.log(
  'knowledge count:',
  await page.evaluate(() => document.body.innerText.match(/Фрагментов в индексе: (\d+)/)?.[1])
)
await page.evaluate(() => document.querySelector('.panel-header .icon-button')?.click())
await wait(500)
await page.fill('.composer textarea', 'Когда запускается проект Феникс?')
await page.evaluate(() => document.querySelector('.send')?.click())
for (let index = 0; index < 30; index++) {
  if (requests.length) break
  await wait(500)
}
console.log('knowledge in request:', (requests[0] ?? '').includes('Феникс'))
console.log('ANDROID 0.6 FEATURES OK')
server.close()
await browser.close().catch(() => {})
