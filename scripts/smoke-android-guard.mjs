import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
function adb(...args) { return execFileSync('adb', args, { encoding: 'utf8' }).trim() }
adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3000)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9252', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9252')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  config.locale = 'en'
  config.insultGuard = true
  config.mode = 'standalone'
  localStorage.removeItem('assistant.chats')
  localStorage.setItem('assistant.config', JSON.stringify(config))
})
await page.reload()
await page.waitForSelector('.composer textarea')
await page.fill('.composer textarea', 'ты дурак')
await page.evaluate(() => document.querySelector('.send')?.click())
await wait(800)
console.log('banner:', JSON.stringify(await page.evaluate(() => document.querySelector('.block-banner')?.innerText)))
console.log('send disabled:', await page.evaluate(() => document.querySelector('.send')?.disabled))
console.log('unblock button:', await page.evaluate(() => Boolean(document.querySelector('.block-banner button'))))
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.chats') ?? '[]'))
const until = stored[0]?.blockedUntil ?? 0
console.log('blockedUntil permanent:', until > Date.now() + 365 * 24 * 60 * 60 * 1000)
console.log('messages:', stored[0]?.messages?.length)
// The composer stays disabled for a permanently blocked chat.
await page.fill('.composer textarea', 'hello')
console.log('send still disabled:', await page.evaluate(() => document.querySelector('.send')?.disabled))
// Turning the guard off must keep the existing block.
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(700)
console.log(
  'settings has guard:',
  await page.evaluate(() => document.body.innerText.includes('Insult guard on'))
)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Off'
  )
  button?.click()
})
await wait(400)
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.config') ?? '{}'))
console.log('guard after off:', saved.insultGuard)
await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[0]?.click())
await wait(600)
console.log(
  'chat still blocked after guard off:',
  await page.evaluate(() =>
    JSON.parse(localStorage.getItem('assistant.chats') ?? '[]')[0]?.blockedUntil >
    Date.now() + 365 * 24 * 60 * 60 * 1000
  )
)
await browser.close().catch(() => {})
