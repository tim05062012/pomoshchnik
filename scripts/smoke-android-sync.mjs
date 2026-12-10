import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const mockPort = 18088
const serverUrl = 'http://10.0.2.2:47900'
const email = `android-${Date.now()}@example.com`
const password = 'android-test-password'
const cdpPort = 9240
const shots = path.join(os.tmpdir(), 'opencode', 'assistant-android')
fs.mkdirSync(shots, { recursive: true })

function adb(...args) {
  return execFileSync('adb', args, { encoding: 'utf8' }).trim()
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'ignore', 'ignore']
})

let browser
let failed = false
try {
  await wait(700)
  adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
  adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
  await wait(2500)
  const unix = adb('shell', 'cat', '/proc/net/unix')
  const match = /@webview_devtools_remote_(\d+)/.exec(unix)
  if (!match) throw new Error('WebView devtools socket not found')
  adb('forward', `tcp:${cdpPort}`, `localabstract:webview_devtools_remote_${match[1]}`)
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`)
  const page = browser.contexts().flatMap((context) => context.pages())[0]
  page.on('pageerror', (error) => console.log('[page error]', error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('[console error]', message.text())
  })
  await page.evaluate(
    ({ api, server, email, password }) => {
      localStorage.clear()
      localStorage.setItem(
        'assistant.config',
        JSON.stringify({
          mode: 'standalone',
          presetId: 'custom',
          baseUrl: `http://10.0.2.2:${api}/v1`,
          apiKey: 'test-key',
          model: 'mock-model',
          serverUrl: '',
          token: '',
          locale: 'ru',
          syncServerUrl: server,
          syncEmail: email,
          syncPassword: password,
          syncToken: '',
          syncKdfSalt: '',
          syncLastVersion: 0
        })
      )
    },
    { api: mockPort, server: serverUrl, email, password }
  )
  await page.reload()
  await page.waitForSelector('.composer textarea')

  await page.fill('.composer textarea', 'Android cloud hello')
  await page.evaluate(() => document.querySelector('.send')?.click())
  await page.waitForFunction(() => document.body.innerText.includes('Привет!'), null, {
    timeout: 60_000
  })

  await page.locator('.topbar-actions .icon-button').nth(1).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await page.waitForFunction(
    () => document.body.innerText.includes('Аккаунт создан'),
    null,
    { timeout: 30_000 }
  )
  await page.getByRole('button', { name: 'Синхронизировать', exact: true }).click()
  await page.waitForFunction(
    () => /синхронизированы|отправлены/i.test(document.body.innerText),
    null,
    { timeout: 60_000 }
  )
  await page.screenshot({ path: path.join(shots, 'android-sync.png') })
  console.log('android sync upload OK')

  await page.evaluate(() => localStorage.setItem('assistant.chats', '[]'))
  await page.reload()
  await page.waitForSelector('.composer textarea')
  await page.locator('.topbar-actions .icon-button').nth(1).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Синхронизировать', exact: true }).click()
  await page.waitForTimeout(2500)
  const chats = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('assistant.chats') ?? '[]')
  )
  if (!chats.length) throw new Error('Chat was not restored from cloud')
  console.log('android sync download OK')
} catch (error) {
  failed = true
  console.error('ANDROID SYNC FAIL:', error)
  try {
    adb('shell', 'screencap', '-p', '/sdcard/sync-fail.png')
    adb('pull', '/sdcard/sync-fail.png', path.join(shots, 'sync-fail.png'))
  } catch {}
} finally {
  if (browser) await browser.close().catch(() => {})
  try { mock.kill() } catch {}
  await wait(500)
  process.exitCode = failed ? 1 : 0
}
