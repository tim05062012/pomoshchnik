import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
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
await new Promise((resolve) => server.listen(18092, '127.0.0.1', resolve))

const zip = new JSZip()
zip.file(
  'word/document.xml',
  '<w:document><w:body><w:p><w:r><w:t>DOCX secret text</w:t></w:r></w:p></w:body></w:document>'
)
const docx = await zip.generateAsync({ type: 'nodebuffer' })

const pdfPath = (() => {
  const root = path.join(os.tmpdir(), 'opencode-smoke5')
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.name.toLowerCase().endsWith('.pdf')) return full
    }
  }
  return null
})()

adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3000)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9256', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9256')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))

await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  Object.assign(config, {
    mode: 'standalone',
    presetId: 'custom',
    baseUrl: 'http://10.0.2.2:18092/v1',
    apiKey: 'test',
    model: 'mock',
    locale: 'ru',
    insultGuard: false,
    profiles: {}
  })
  localStorage.setItem('assistant.config', JSON.stringify(config))
  localStorage.setItem(
    'assistant.chats',
    JSON.stringify([
      {
        id: 'chat-alpha',
        title: 'Alpha chat',
        createdAt: Date.now() - 2000,
        updatedAt: Date.now() - 1000,
        messageCount: 2,
        pinned: false,
        messages: [
          { id: 'a1', role: 'user', content: 'alpha', createdAt: Date.now() - 2000 },
          { id: 'a2', role: 'assistant', content: 'ok', createdAt: Date.now() - 1000 }
        ]
      },
      {
        id: 'chat-beta',
        title: 'Beta chat',
        createdAt: Date.now() - 2000,
        updatedAt: Date.now() - 500,
        messageCount: 2,
        pinned: true,
        messages: [
          { id: 'b1', role: 'user', content: 'beta', createdAt: Date.now() - 2000 },
          { id: 'b2', role: 'assistant', content: 'ok', createdAt: Date.now() - 500 }
        ]
      }
    ])
  )
})
await page.reload()
await page.waitForSelector('.composer textarea')

// Provider profiles: keys must survive switching providers.
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(700)
await page.selectOption('select', 'openai')
await wait(400)
await page.fill('.field input[type=password]', 'key-openai')
await page.selectOption('select', 'deepseek')
await wait(500)
await page.fill('.field input[type=password]', 'key-deepseek')
await page.selectOption('select', 'openai')
await wait(500)
const openaiKey = await page.evaluate(() => document.querySelector('.field input[type=password]')?.value)
console.log('openai key restored:', openaiKey === 'key-openai')
await page.selectOption('select', 'deepseek')
await wait(400)
const deepseekKey = await page.evaluate(() => document.querySelector('.field input[type=password]')?.value)
console.log('deepseek key restored:', deepseekKey === 'key-deepseek')

// Chat search, pin and rename.
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(500)
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[0]?.click())
await wait(600)
await page.fill('.chat-search input', 'Alpha')
await wait(300)
console.log(
  'search results:',
  await page.evaluate(() => [...document.querySelectorAll('.chat-item')].map((n) => n.innerText.split('\n')[0]))
)
await page.evaluate(() => {
  const icon = [...document.querySelectorAll('.chat-item .chat-delete')].find(
    (node) => node.querySelector('svg') && node.getAttribute('title') === 'Закрепить'
  )
  icon?.click()
})
await wait(400)
await page.evaluate(() => {
  const icon = [...document.querySelectorAll('.chat-item .chat-delete')].find(
    (node) => node.getAttribute('title') === 'Переименовать'
  )
  icon?.click()
})
await wait(500)
await page.fill('.rename-input', 'Renamed Alpha')
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.model-sheet button')].find(
    (node) => node.textContent?.trim() === 'Сохранить'
  )
  button?.click()
})
await wait(500)
const chats = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.chats') ?? '[]'))
console.log(
  'alpha pinned:',
  chats.find((chat) => chat.id === 'chat-alpha')?.pinned,
  'title:',
  chats.find((chat) => chat.id === 'chat-alpha')?.title
)

// Templates.
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Новый чат'
  )
  button?.click()
})
await wait(600)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Шаблоны'
  )
  button?.click()
})
await wait(500)
await page.evaluate(() => document.querySelector('.model-row')?.click())
await wait(400)
const templateText = await page.evaluate(() => document.querySelector('.composer textarea')?.value)
console.log('template applied:', Boolean(templateText && templateText.length > 10))

// Office document extraction and sending.
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  config.presetId = 'custom'
  config.baseUrl = 'http://10.0.2.2:18092/v1'
  config.apiKey = 'test'
  config.model = 'mock'
  config.locale = 'ru'
  localStorage.setItem('assistant.config', JSON.stringify(config))
})
await page.reload()
await page.waitForSelector('.composer textarea')
await page.setInputFiles('input[type=file]', {
  name: 'secret.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  buffer: docx
})
await wait(1200)
if (pdfPath) {
  await page.setInputFiles('input[type=file]', pdfPath)
  await wait(2000)
}
console.log('pending files:', await page.evaluate(() => document.querySelectorAll('.pending-file').length))
await page.fill('.composer textarea', 'Что в документах?')
await page.evaluate(() => document.querySelector('.send')?.click())
for (let index = 0; index < 30; index++) {
  if (requests.length) break
  await wait(500)
}
const body = requests[0] ?? ''
console.log('docx text sent:', body.includes('DOCX secret text'))
console.log('pdf text sent:', body.includes('PDF') || body.includes('помощником'))
console.log('FILES OK')
server.close()
await browser.close().catch(() => {})
