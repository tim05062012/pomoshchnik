import { execFileSync } from 'node:child_process'
import http from 'node:http'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()
let uploaded = 0
const server = http.createServer((request, response) => {
  let size = 0
  request.on('data', (chunk) => (size += chunk.length))
  request.on('end', () => {
    uploaded = size
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ text: 'hello voice' }))
  })
})
await new Promise((resolve) => server.listen(18093, '127.0.0.1', resolve))

adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3000)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9258', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9258')
const page = browser.contexts().flatMap((c) => c.pages())[0]
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  Object.assign(config, {
    mode: 'standalone',
    presetId: 'custom',
    baseUrl: 'http://10.0.2.2:9/v1',
    apiKey: 'x',
    model: 'mock',
    locale: 'ru',
    insultGuard: false,
    voiceUrl: 'http://10.0.2.2:18093/v1',
    voiceKey: 'test-voice',
    voiceModel: 'whisper-1',
    voiceLanguage: 'auto'
  })
  localStorage.setItem('assistant.config', JSON.stringify(config))
})
await page.reload()
await page.waitForSelector('.composer textarea')
await page.evaluate(() => document.querySelector('.attach.mic')?.click())
await wait(2000)
console.log('recording class:', await page.evaluate(() => document.querySelector('.attach.mic')?.className))
await page.evaluate(() => document.querySelector('.attach.mic')?.click())
for (let index = 0; index < 30; index++) {
  const value = await page.evaluate(() => document.querySelector('.composer textarea')?.value ?? '')
  if (value.includes('hello voice')) {
    console.log('transcribed:', value)
    break
  }
  if (index === 29) {
    console.log('textarea:', JSON.stringify(value))
    console.log('error:', await page.evaluate(() => document.querySelector('.error-line')?.textContent))
  }
  await wait(1000)
}
console.log('uploaded bytes:', uploaded)
server.close()
await browser.close().catch(() => {})
