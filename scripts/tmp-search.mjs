import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9275', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9275')
const page = browser.contexts().flatMap((c) => c.pages())[0]
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  config.appLock = false
  localStorage.setItem('assistant.config', JSON.stringify(config))
  localStorage.setItem(
    'assistant.chats',
    JSON.stringify([
      {
        id: 'search-chat',
        title: 'Обычный чат',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messageCount: 2,
        pinned: false,
        messages: [
          { id: 's1', role: 'user', content: 'Расскажи про квазар X9', createdAt: Date.now() - 1000 },
          { id: 's2', role: 'assistant', content: 'Квазар X9 — это тест.', createdAt: Date.now() }
        ]
      }
    ])
  )
})
await page.reload()
await page.waitForSelector('.composer textarea')
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[0]?.click())
await wait(600)
await page.fill('.chat-search input', 'квазар')
await wait(400)
console.log('results:', await page.evaluate(() => document.querySelectorAll('.chat-item').length))
console.log(
  'snippet:',
  await page.evaluate(() => document.querySelector('.chat-item small')?.textContent)
)
await browser.close().catch(() => {})
