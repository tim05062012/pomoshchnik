import { execFileSync } from 'node:child_process'
import http from 'node:http'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()

const chatServer = http.createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    let stream = false
    try {
      stream = Boolean(JSON.parse(body).stream)
    } catch {}
    if (stream) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write('data: {"choices":[{"delta":{"content":"Протокол встречи: проект Феникс."}}]}\n\n')
      response.write('data: [DONE]\n\n')
      response.end()
    } else {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          choices: [{ message: { content: 'Протокол: решили запустить проект Феникс в марте.' } }]
        })
      )
    }
  })
})
await new Promise((resolve) => chatServer.listen(18099, '127.0.0.1', resolve))

const voiceServer = http.createServer((request, response) => {
  request.resume()
  request.on('end', () => {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ text: 'Обсудили проект Феникс. Решили начать в марте.' }))
  })
})
await new Promise((resolve) => voiceServer.listen(18098, '127.0.0.1', resolve))

adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3500)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9267', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9267')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  Object.assign(config, {
    mode: 'standalone',
    presetId: 'custom',
    baseUrl: 'http://10.0.2.2:18099/v1',
    apiKey: 'test',
    model: 'mock',
    locale: 'ru',
    insultGuard: false,
    voiceUrl: 'http://10.0.2.2:18098/v1',
    voiceKey: 'voice-test',
    voiceModel: 'whisper-1',
    voiceLanguage: 'ru'
  })
  localStorage.setItem('assistant.config', JSON.stringify(config))
})
await page.reload()
await page.waitForSelector('.composer textarea')

// Meeting: record, transcribe, summarize, save
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[3]?.click())
await wait(700)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Начать запись'
  )
  button?.click()
})
await wait(2500)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.includes('Остановить и расшифровать')
  )
  button?.click()
})
let notes = ''
for (let index = 0; index < 40; index++) {
  notes = await page.evaluate(() => document.querySelector('.meeting-notes')?.value ?? '')
  if (notes) break
  await wait(1000)
}
console.log('meeting notes:', JSON.stringify(notes.slice(0, 80)))
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.model-sheet button')].find(
    (node) => node.textContent?.trim() === 'Сохранить'
  )
  button?.click()
})
await wait(2500)
const meetingFiles = adb('shell', 'ls', '-1', '/sdcard/Download')
console.log(
  'meeting file saved:',
  meetingFiles.split('\n').some((line) => line.startsWith('Meeting-'))
)
await page.evaluate(() => {
  const button = document.querySelector('.sheet-head .icon-button')
  button?.click()
})
await wait(500)

// Document generation from a prompt
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(600)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Сохранить в Загрузки'
  )
  button?.click()
})
await page.fill('.doc-prompt', 'Краткий план проекта Феникс')
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Создать документ'
  )
  button?.click()
})
await wait(4000)
const files = adb('shell', 'ls', '-1', '/sdcard/Download')
console.log(
  'generated document:',
  files.split('\n').filter((line) => line.includes('Краткий план'))
)
console.log('ANDROID MEETING/DOC OK')
chatServer.close()
voiceServer.close()
await browser.close().catch(() => {})
