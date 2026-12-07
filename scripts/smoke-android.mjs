import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const screenshots = path.join(os.tmpdir(), 'opencode', 'assistant-android')
const mockPort = 18083
const cdpPort = 9224
fs.mkdirSync(screenshots, { recursive: true })

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function adb(...args) {
  return execFileSync('adb', args, { encoding: 'utf8' }).trim()
}

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  cwd: root,
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'pipe', 'pipe']
})
mock.stdout.on('data', (data) => process.stdout.write(`[mock] ${data}`))
mock.stderr.on('data', (data) => process.stderr.write(`[mock] ${data}`))

let browser
let failed = false
try {
  await wait(800)
  adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
  adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
  await wait(2500)

  const unix = adb('shell', 'cat', '/proc/net/unix')
  const match = /@webview_devtools_remote_(\d+)/.exec(unix)
  if (!match) throw new Error('WebView devtools socket not found')
  adb('forward', `tcp:${cdpPort}`, `localabstract:webview_devtools_remote_${match[1]}`)

  browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`)
  const pages = browser.contexts().flatMap((context) => context.pages())
  const page = pages.find((candidate) => candidate.url().includes('localhost')) ?? pages[0]
  if (!page) throw new Error('Mobile page not found')
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('[console error]', message.text())
  })
  page.on('pageerror', (error) => console.log('[page error]', error.message))

  await page.evaluate((port) => {
    localStorage.clear()
    localStorage.setItem(
      'assistant.config',
      JSON.stringify({
        mode: 'standalone',
        presetId: 'custom',
        baseUrl: `http://10.0.2.2:${port}/v1`,
        apiKey: 'test-key',
        model: 'mock-model',
        serverUrl: '',
        token: '',
        locale: 'en'
      })
    )
  }, mockPort)
  await page.reload()
  await page.waitForSelector('.composer textarea', { timeout: 20_000 })
  await page.screenshot({ path: path.join(screenshots, 'android-empty.png') })

  await page.fill('.composer textarea', 'Hello from Android')
  await page.evaluate(() => document.querySelector('.send')?.click())
  await page.waitForFunction(
    () => document.body.innerText.includes('Привет! Это ответ с телефона.'),
    null,
    { timeout: 60_000 }
  )
  await page.screenshot({ path: path.join(screenshots, 'android-chat.png') })

  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('assistant.chats') ?? '[]')
  )
  if (!stored.length || stored[0].messages.length < 2) {
    throw new Error('Local conversation was not saved')
  }
  console.log('MOBILE ANDROID SMOKE OK')
} catch (error) {
  failed = true
  console.error('MOBILE ANDROID SMOKE FAIL:', error)
  try {
    adb('shell', 'screencap', '-p', '/sdcard/assistant-fail.png')
    adb('pull', '/sdcard/assistant-fail.png', path.join(screenshots, 'android-fail.png'))
  } catch {
    // ignore
  }
} finally {
  if (browser) await browser.close().catch(() => {})
  try {
    mock.kill()
  } catch {
    // ignore
  }
  await wait(500)
  process.exitCode = failed ? 1 : 0
}
