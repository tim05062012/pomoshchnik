import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()
for (let index = 0; index < 20; index++) {
  if (adb('shell', 'getprop', 'sys.boot_completed').trim() === '1') break
  await wait(2000)
}
adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3000)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9281', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9281')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  config.appLock = false
  config.locale = 'ru'
  localStorage.setItem('assistant.config', JSON.stringify(config))
  localStorage.setItem(
    'assistant.chats',
    JSON.stringify([
      {
        id: 'meta-chat',
        title: 'Meta chat',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messageCount: 2,
        pinned: false,
        messages: [
          { id: 'm1', role: 'user', content: 'hello', createdAt: Date.now() - 1000 },
          { id: 'm2', role: 'assistant', content: 'ok', createdAt: Date.now() }
        ]
      }
    ])
  )
})
await page.reload()
await page.waitForSelector('.composer textarea')
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[0]?.click())
await wait(600)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.chat-item .chat-delete')].find(
    (node) => node.getAttribute('title') === 'Переименовать'
  )
  button?.click()
})
await wait(500)
const inputs = await page.evaluate(() => document.querySelectorAll('.rename-input').length)
console.log('property inputs:', inputs)
await page.evaluate(() => {
  const fields = document.querySelectorAll('.rename-input')
  const set = (element, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }
  set(fields[1], 'Работа')
  set(fields[2], 'проект, важно')
  const check = document.querySelector('.chat-meta-check input')
  if (check) check.click()
})
await wait(300)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.model-sheet button')].find(
    (node) => node.textContent?.trim() === 'Сохранить'
  )
  button?.click()
})
await wait(500)
const chat = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.chats') ?? '[]')[0])
console.log('folder:', chat.folder, 'tags:', chat.tags, 'archived:', chat.archived)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.chat-filters button')].find((node) =>
    node.textContent?.includes('Архив')
  )
  button?.click()
})
await wait(400)
console.log(
  'archived visible:',
  await page.evaluate(() => document.querySelectorAll('.chat-item').length)
)
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[2]?.click())
await wait(700)
console.log(
  'usage panel:',
  await page.evaluate(() => document.body.innerText.includes('РАСХОД (ОЦЕНКА)'))
)
await browser.close().catch(() => {})
