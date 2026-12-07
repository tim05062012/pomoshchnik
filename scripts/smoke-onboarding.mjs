import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const profile = path.join(os.tmpdir(), 'opencode', `assistant-onboarding-${Date.now()}`)
const workspace = path.join(profile, 'workspace')
const screenshots = path.join(profile, 'screenshots')
const exePath = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const debugPort = 9231

fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(screenshots, { recursive: true })
fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify(
    {
      workspace,
      search: { tavilyKey: '', braveKey: '', searxUrl: '' },
      mcpServers: [],
      plugins: [],
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      voice: { transcriptionModel: '', language: 'auto' },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: false
    },
    null,
    2
  )
)

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(url, timeoutMs = 60_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return true
    } catch {
      // not yet
    }
    await wait(400)
  }
  return false
}

const appProcess = spawn(exePath, [], {
  cwd: path.dirname(exePath),
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: profile,
    POMOSHCHNIK_DEBUG_PORT: String(debugPort),
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
appProcess.stdout.on('data', (data) => process.stdout.write(`[app] ${data}`))
appProcess.stderr.on('data', (data) => process.stderr.write(`[app] ${data}`))

let browser
try {
  if (!(await waitFor(`http://127.0.0.1:${debugPort}/json/version`))) {
    throw new Error('App did not start')
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
  const pages = browser.contexts().flatMap((context) => context.pages())
  let page = null
  for (const candidate of pages) {
    try {
      await candidate.waitForSelector('.onboarding', { timeout: 20_000 })
      page = candidate
      break
    } catch {
      // not the app
    }
  }
  if (!page) throw new Error('Onboarding not found')

  const text = await page.locator('.onboarding').innerText()
  if (!text.includes('set up your assistant')) {
    throw new Error(`Onboarding is not English: ${text.slice(0, 200)}`)
  }
  const select = page.locator('.onboarding select').first()
  if ((await select.inputValue()) !== 'openai-chatgpt') {
    throw new Error('Default provider is not ChatGPT')
  }
  if (!(await page.locator('.oauth-signin').count())) {
    throw new Error('ChatGPT sign-in button missing on onboarding')
  }
  await page.screenshot({ path: path.join(screenshots, 'onboarding-en.png') })

  await page.screenshot({ path: path.join(screenshots, 'onboarding-en-final.png') })
  console.log('ONBOARDING SMOKE OK. Screenshots:', screenshots)
} catch (error) {
  console.error('ONBOARDING SMOKE FAIL:', error)
  if (browser) {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        try {
          await page.screenshot({ path: path.join(screenshots, 'failure.png') })
        } catch {
          // ignore
        }
      }
    }
  }
  process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  try {
    spawn('taskkill', ['/PID', String(appProcess.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    // ignore
  }
  await wait(800)
}
