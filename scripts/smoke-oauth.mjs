import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const profile = path.join(os.tmpdir(), 'opencode', 'assistant-oauth-smoke')
const workspace = path.join(profile, 'workspace')
const screenshots = path.join(profile, 'screenshots')
const debugPort = 9229

fs.rmSync(profile, { recursive: true, force: true })
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(screenshots, { recursive: true })

fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'openai-chatgpt',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: '',
        model: 'gpt-5.6-sol',
        temperature: 0.4,
        authMethod: 'oauth'
      },
      providerProfiles: {},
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
  await waitFor('http://localhost:5173/', 30_000)
  for (const candidate of pages) {
    console.log('page:', await candidate.title().catch(() => '?'), candidate.url())
    candidate.on('console', (message) => console.log('[console]', message.type(), message.text()))
    candidate.on('pageerror', (error) => console.log('[pageerror]', error.message))
    if (candidate.url().startsWith('chrome-error')) {
      await candidate.goto('http://localhost:5173/').catch(() => undefined)
    }
  }
  let page = null
  for (const candidate of pages) {
    try {
      await candidate.waitForSelector('.app', { timeout: 20_000 })
      page = candidate
      break
    } catch {
      // not the app
    }
  }
  if (!page) {
    const body = await pages[0]?.locator('body').innerText().catch(() => '')
    console.log('body:', body.slice(0, 500))
    await pages[0]?.screenshot({ path: path.join(screenshots, 'failure-page.png') })
    throw new Error('App page not found')
  }

  page.on('pageerror', (error) => console.log('[page error]', error.message))
  await page.waitForSelector('.settings-modal', { timeout: 20_000 })
  await page.waitForTimeout(400)
  const signInButton = page.locator('.oauth-signin')
  if (!(await signInButton.count())) {
    throw new Error('ChatGPT sign-in button not found')
  }
  const signInText = await signInButton.innerText()
  if (!signInText.toLowerCase().includes('chatgpt')) {
    throw new Error(`Unexpected sign-in button: ${signInText}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'oauth-chatgpt.png') })
  console.log('ChatGPT OAuth UI OK')

  const providerSelect = page.locator('.settings-modal select').first()
  await providerSelect.selectOption('qwen-oauth')
  await page.waitForTimeout(800)
  const qwenButton = await page.locator('.oauth-signin').innerText()
  if (!qwenButton.toLowerCase().includes('qwen')) {
    throw new Error(`Qwen sign-in missing: ${qwenButton}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'oauth-qwen.png') })
  console.log('Qwen OAuth UI OK')

  await providerSelect.selectOption('openai')
  await page.waitForTimeout(800)
  const keyInput = page.locator('.settings-modal input[type="password"]').first()
  if (!(await keyInput.count())) throw new Error('OpenAI API key field missing')

  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByRole('button', { name: 'Russian', exact: true }).click()
  await page.waitForTimeout(700)
  const header = await page.locator('.settings-modal .modal-header h2').innerText()
  if (!header.includes('Настройки')) {
    throw new Error(`Language switch failed: ${header}`)
  }
  await page.getByRole('button', { name: /English|Английский/ }).click()
  await page.waitForTimeout(600)
  console.log('language switch OK')

  await page.screenshot({ path: path.join(screenshots, 'oauth-final.png') })
  console.log('OAUTH SMOKE OK. Screenshots:', screenshots)
} catch (error) {
  console.error('OAUTH SMOKE FAIL:', error)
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
