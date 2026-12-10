import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
function adb(...args) { return execFileSync('adb', args, { encoding: 'utf8' }).trim() }
adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3000)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9251', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9251')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  config.locale = 'ru'
  localStorage.setItem('assistant.config', JSON.stringify(config))
})
await page.reload()
await page.waitForSelector('.app')
await wait(800)
console.log('trigger:', await page.evaluate(() => document.querySelector('.model-trigger')?.textContent))
await page.click('.model-trigger')
await page.waitForSelector('.model-sheet', { timeout: 5000 })
console.log('chips:', await page.evaluate(() => document.querySelectorAll('.chip').length))
await page.getByRole('button', { name: 'Anthropic Claude', exact: true }).click()
await wait(400)
console.log(
  'anthropic models:',
  await page.evaluate(() =>
    [...document.querySelectorAll('.model-row')].map((node) => node.innerText.replace(/\n/g, ' | '))
  )
)
await page.fill('.sheet-search input', 'claude-haiku')
await wait(300)
console.log(
  'search results:',
  await page.evaluate(() =>
    [...document.querySelectorAll('.model-row')].map((node) => node.innerText.replace(/\n/g, ' | '))
  )
)
const picked = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.model-row')].find((node) =>
    node.textContent?.includes('claude-haiku')
  )
  row?.click()
  return Boolean(row)
})
console.log('picked:', picked)
await wait(600)
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('assistant.config') ?? '{}'))
console.log('after pick:', saved.presetId, saved.model, saved.baseUrl)
console.log('sheet closed:', await page.evaluate(() => !document.querySelector('.model-sheet')))
console.log('trigger after:', await page.evaluate(() => document.querySelector('.model-trigger')?.textContent))
console.log('recent:', await page.evaluate(() => localStorage.getItem('assistant.recentModels')))

await page.evaluate(() => document.querySelectorAll('.topbar-actions button')[1]?.click())
await wait(700)
await page.selectOption('select', 'qwen-oauth')
await wait(900)
const hasButton = await page.evaluate(() => document.body.innerText.includes('Войти через Qwen'))
console.log('qwen button:', hasButton)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find((node) =>
    node.textContent?.includes('Войти через Qwen')
  )
  button?.click()
})
for (let index = 0; index < 30; index++) {
  const code = await page.evaluate(() => document.querySelector('.qwen-code strong')?.textContent ?? '')
  if (code) {
    console.log('qwen code:', code)
    break
  }
  await wait(1000)
}
console.log('qwen code shown:', await page.evaluate(() => Boolean(document.querySelector('.qwen-code'))))
console.log(
  'qwen text:',
  JSON.stringify(
    await page.evaluate(() =>
      [...document.querySelectorAll('.qwen-signin .hint')].map((node) => node.textContent)
    )
  )
)
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.qwen-code button')].find((node) =>
    node.textContent?.includes('Отмена')
  )
  button?.click()
})
await browser.close().catch(() => {})
