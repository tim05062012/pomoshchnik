import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18091
const dir = path.join(os.tmpdir(), 'opencode', `assistant-terminal-${Date.now()}`)
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(
  path.join(dir, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'custom',
        baseUrl: `http://127.0.0.1:${mockPort}/v1`,
        apiKey: 'test',
        model: 'mock-model',
        temperature: 0.4
      },
      workspace: path.join(dir, 'workspace'),
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      chat: { insultGuard: false, blockMinutes: 10 },
      terminal: { enabled: true, confirmMode: 'yolo', timeoutSeconds: 30 },
      ui: { fontSize: 'normal', theme: 'light', locale: 'ru' },
      onboardingDone: true
    },
    null,
    2
  )
)
const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'ignore', 'ignore']
})
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
await wait(700)
const child = spawn(exe, [], {
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: dir,
    POMOSHCHNIK_DEBUG_PORT: '9282',
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'ignore', 'ignore']
})
for (let index = 0; index < 80; index++) {
  try {
    if ((await fetch('http://127.0.0.1:9282/json/version')).ok) break
  } catch {}
  await wait(300)
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9282')
const page = browser.contexts().flatMap((context) => context.pages())[0]
await page.waitForSelector('.app')
let failed = false
try {
  await page.fill('.composer-input', 'run command')
  await page.click('.send-button')
  await page.waitForFunction(
    () => document.body.innerText.includes('assistant-command-ok'),
    null,
    { timeout: 90_000 }
  )
  console.log('YOLO command OK')

  await page.evaluate(() =>
    window.api.saveSettings({
      terminal: { enabled: true, confirmMode: 'dangerous', timeoutSeconds: 30 }
    })
  )
  await page.evaluate(() => window.api.createConversation())
  await page.reload()
  await page.waitForSelector('.composer-input')
  await page.fill('.composer-input', 'dangerous command')
  await page.click('.send-button')
  await page.waitForSelector('.tool-confirm', { timeout: 30_000 })
  console.log('confirmation shown:', await page.evaluate(() => document.querySelector('.tool-confirm-command')?.textContent))
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('.tool-confirm button')].find(
      (node) => node.textContent?.trim() === 'Запретить'
    )
    button?.click()
  })
  await page.waitForFunction(
    () => /Пользователь отклонил|rejected/i.test(document.body.innerText),
    null,
    { timeout: 30_000 }
  )
  console.log('deny OK')
  console.log('TERMINAL OK')
} catch (error) {
  failed = true
  console.error('TERMINAL FAIL:', error)
} finally {
  await browser.close().catch(() => {})
  try {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  try {
    mock.kill()
  } catch {}
  await wait(500)
  process.exitCode = failed ? 1 : 0
}
