import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const outDir = path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })

const mockPort = 18097
const dir = path.join(os.tmpdir(), 'opencode', `assistant-shots-${Date.now()}`)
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
      terminal: { enabled: true, confirmMode: 'dangerous', timeoutSeconds: 30 },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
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
    POMOSHCHNIK_DEBUG_PORT: '9284',
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'ignore', 'ignore']
})
for (let index = 0; index < 100; index++) {
  try {
    if ((await fetch('http://127.0.0.1:9284/json/version')).ok) break
  } catch {}
  await wait(300)
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9284')
const page = browser.contexts().flatMap((context) => context.pages())[0]
await page.waitForSelector('.app')
await page.waitForTimeout(1200)

const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, name) })
  console.log('saved', name)
}

let failed = false
try {
  // 1. Welcome screen
  await shot('welcome.png')

  // 2. Chat with a document created by a tool call
  await page.fill('.composer-input', 'Create a PDF with instructions')
  await page.click('.send-button')
  await page.waitForFunction(
    () => document.body.innerText.includes('Done! The PDF is ready.'),
    null,
    { timeout: 90_000 }
  )
  await page.waitForTimeout(600)
  await shot('chat.png')

  // 3. Plugins settings
  await page.click('.topbar-settings')
  await page.waitForSelector('.settings-modal', { timeout: 20_000 })
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.settings-tab')].find((node) =>
      /plugin|плагин/i.test(node.textContent ?? '')
    )
    tab?.click()
  })
  await page.waitForTimeout(800)
  await shot('plugins.png')

  // 4. Model picker
  await page.evaluate(() => {
    document.querySelector('.settings-modal .modal-header button')?.click()
  })
  await page.waitForTimeout(400)
  await page.click('.model-chip')
  await page.waitForSelector('.model-sheet-desktop', { timeout: 20_000 })
  await page.waitForTimeout(500)
  await shot('models.png')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  // 5. Dangerous command confirmation
  await page.evaluate(() =>
    window.api.saveSettings({
      terminal: { enabled: true, confirmMode: 'dangerous', timeoutSeconds: 30 }
    })
  )
  await page.evaluate(() => window.api.createConversation())
  await page.reload()
  await page.waitForSelector('.composer-input')
  await page.waitForTimeout(800)
  await page.fill('.composer-input', 'dangerous command')
  await page.click('.send-button')
  await page.waitForSelector('.tool-confirm', { timeout: 30_000 })
  await page.waitForTimeout(400)
  await shot('terminal.png')
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('.tool-confirm button')].find((node) =>
      /deny|запретить/i.test(node.textContent ?? '')
    )
    button?.click()
  })
  console.log('SCREENSHOTS OK')
} catch (error) {
  failed = true
  console.error('SCREENSHOTS FAIL:', error)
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
