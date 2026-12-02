import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const profile = path.join(os.tmpdir(), 'opencode', 'pomoshchnik-smoke-en')
const workspace = path.join(profile, 'workspace')
const screenshots = path.join(profile, 'screenshots')
const debugPort = 9227

fs.rmSync(profile, { recursive: true, force: true })
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(screenshots, { recursive: true })

fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'custom',
        baseUrl: 'http://127.0.0.1:9/v1',
        apiKey: 'test-key',
        model: 'mock-model',
        temperature: 0.4
      },
      search: { tavilyKey: '', braveKey: '', searxUrl: '' },
      workspace,
      mcpServers: [],
      plugins: [],
      voice: { transcriptionModel: '', language: 'auto' },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: true
    },
    null,
    2
  )
)

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(url, timeoutMs = 90_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return true
    } catch {
      // not yet
    }
    await wait(500)
  }
  return false
}

const dev = spawn('npm', ['run', 'dev'], {
  cwd: root,
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: profile,
    POMOSHCHNIK_DEBUG_PORT: String(debugPort)
  },
  shell: true,
  stdio: ['ignore', 'pipe', 'pipe']
})
dev.stdout.on('data', (data) => process.stdout.write(`[dev] ${data}`))
dev.stderr.on('data', (data) => process.stderr.write(`[dev] ${data}`))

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
      await candidate.waitForSelector('.app', { timeout: 15_000 })
      page = candidate
      break
    } catch {
      // not the app
    }
  }
  if (!page) throw new Error('App page not found')

  page.on('console', (message) => {
    if (message.type() === 'error') console.log('[console error]', message.text())
  })
  page.on('pageerror', (error) => console.log('[page error]', error.message))

  await page.waitForSelector('.empty-state')
  const emptyText = await page.locator('.empty-state').innerText()
  if (!emptyText.includes('Hello! How can I help?')) {
    throw new Error(`English empty state not found: ${emptyText.slice(0, 200)}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'en-empty.png') })

  await page.getByRole('button', { name: 'Templates' }).first().click()
  await page.waitForSelector('.templates-modal')
  await page.screenshot({ path: path.join(screenshots, 'en-templates.png') })
  await page.locator('.templates-modal .modal-header .btn-ghost').click()

  await page.getByRole('button', { name: 'Files' }).first().click()
  await page.waitForSelector('.files-modal')
  await page.screenshot({ path: path.join(screenshots, 'en-files.png') })
  await page.locator('.files-modal .modal-header .btn-ghost').click()

  await page.locator('.topbar-settings').click()
  await page.waitForSelector('.settings-modal')
  await page.getByRole('button', { name: 'Plugins', exact: true }).click()
  await page.waitForTimeout(300)
  await page.locator('.plugin-card').first().getByRole('button', { name: 'Install' }).click()
  await page.waitForTimeout(1500)
  const pluginText = await page.locator('.plugin-card').first().innerText()
  if (!pluginText.includes('Enabled')) {
    throw new Error(`Plugin was not enabled: ${pluginText}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'en-plugins.png') })

  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(screenshots, 'en-look.png') })

  const speech = await page.evaluate(() => {
    return {
      supported: typeof window.speechSynthesis !== 'undefined',
      voices: window.speechSynthesis?.getVoices?.().length ?? 0,
      mediaRecorder: typeof MediaRecorder !== 'undefined'
    }
  })
  console.log('speech/media:', speech)

  console.log('EN SMOKE OK. Screenshots:', screenshots)
} catch (error) {
  console.error('EN SMOKE FAIL:', error)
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
    spawn('taskkill', ['/PID', String(dev.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    // ignore
  }
  await wait(1000)
}
