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
  config.blockMinutes = 10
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
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.chats') ?? '[]'))
console.log('blockedUntil:', stored[0]?.blockedUntil ? 'set' : 'missing', 'messages:', stored[0]?.messages?.length)
await page.evaluate(() => document.querySelector('.block-banner button')?.click())
await wait(600)
console.log('banner after unblock:', await page.evaluate(() => Boolean(document.querySelector('.block-banner'))))
console.log('send enabled:', await page.evaluate(() => !document.querySelector('.send')?.disabled))
const after = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.chats') ?? '[]'))
console.log('blockedUntil after:', after[0]?.blockedUntil ?? 'none')
// Settings: turn the guard off and confirm the warning + controls.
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
await browser.close().catch(() => {})
