import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const dir = path.join(os.tmpdir(), 'opencode', `assistant-models-${Date.now()}`)
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(
  path.join(dir, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'test',
        model: 'gpt-5.6',
        temperature: 0.4
      },
      workspace: path.join(dir, 'workspace'),
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      chat: { insultGuard: false, blockMinutes: 10 },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: true
    },
    null,
    2
  )
)
const child = spawn(path.join(root, 'release', 'win-unpacked', 'Assistant.exe'), [], {
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: dir,
    POMOSHCHNIK_DEBUG_PORT: '9281',
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'ignore', 'ignore']
})
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
for (let index = 0; index < 80; index++) {
  try {
    if ((await fetch('http://127.0.0.1:9281/json/version')).ok) break
  } catch {}
  await wait(300)
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9281')
const page = browser.contexts().flatMap((context) => context.pages())[0]
await page.waitForSelector('.app')
await page.click('.model-chip')
await page.waitForSelector('.model-sheet-desktop', { timeout: 5000 })
console.log('sheet visible:', await page.evaluate(() => Boolean(document.querySelector('.model-sheet-desktop'))))
await page.fill('.model-sheet-search input', 'claude-sonnet')
await wait(300)
console.log(
  'rows:',
  await page.evaluate(() =>
    [...document.querySelectorAll('.model-sheet-row')].map((node) => node.textContent.trim())
  )
)
await page.evaluate(() => document.querySelector('.model-sheet-row')?.click())
await wait(1200)
const settings = await page.evaluate(() => window.api.getSettings())
console.log('picked:', settings.provider.presetId, settings.provider.model)
console.log('sheet closed:', await page.evaluate(() => !document.querySelector('.model-sheet-desktop')))
await browser.close().catch(() => {})
spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
