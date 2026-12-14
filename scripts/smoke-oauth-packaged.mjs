import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const profile = path.join(
  os.tmpdir(),
  'opencode',
  `assistant-oauth-packaged-${Date.now()}`
)
const workspace = path.join(profile, 'workspace')
const screenshots = path.join(profile, 'screenshots')
const exePath = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const debugPort = 9230

if (!fs.existsSync(exePath)) throw new Error('Assistant.exe not found')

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
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      voice: { transcriptionModel: '', language: 'auto' },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: true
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
      await candidate.waitForSelector('.app', { timeout: 20_000 })
      page = candidate
      break
    } catch {
      // not the app
    }
  }
  if (!page) throw new Error('App page not found')

  page.on('pageerror', (error) => console.log('[pageerror]', error.message))
  await page.waitForSelector('.settings-modal', { timeout: 20_000 })
  await page.waitForTimeout(500)

  const chatgpt = await page.locator('.oauth-signin').innerText()
  if (!chatgpt.toLowerCase().includes('chatgpt')) {
    throw new Error(`ChatGPT sign-in missing: ${chatgpt}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'chatgpt.png') })
  console.log('ChatGPT OAuth UI OK')

  const select = page.locator('.settings-modal select').first()
  await select.selectOption('qwen-oauth')
  await page.waitForTimeout(900)
  const qwen = await page.locator('.oauth-signin').innerText()
  if (!qwen.toLowerCase().includes('qwen')) throw new Error(`Qwen sign-in missing: ${qwen}`)
  await page.screenshot({ path: path.join(screenshots, 'qwen.png') })
  console.log('Qwen OAuth UI OK')

  await select.selectOption('anthropic')
  await page.waitForTimeout(900)
  const anthropic = await page.locator('.oauth-signin').innerText()
  if (!anthropic.toLowerCase().includes('claude') && !anthropic.toLowerCase().includes('anthropic')) {
    throw new Error(`Anthropic sign-in missing: ${anthropic}`)
  }
  console.log('Anthropic OAuth UI OK')

  await select.selectOption('openrouter-oauth')
  await page.waitForTimeout(900)
  const openrouter = await page.locator('.oauth-signin').innerText()
  if (!openrouter.toLowerCase().includes('openrouter')) {
    throw new Error(`OpenRouter sign-in missing: ${openrouter}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'openrouter.png') })
  console.log('OpenRouter OAuth UI OK')

  await select.selectOption('github-copilot')
  await page.waitForTimeout(900)
  const copilot = await page.locator('.oauth-signin').innerText()
  if (!copilot.toLowerCase().includes('copilot')) {
    throw new Error(`Copilot sign-in missing: ${copilot}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'copilot.png') })
  console.log('Copilot OAuth UI OK')

  await select.selectOption('opencode-go')
  await page.waitForTimeout(900)
  const opencode = await page.locator('.oauth-signin').innerText()
  if (!opencode.toLowerCase().includes('opencode')) {
    throw new Error(`OpenCode sign-in missing: ${opencode}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'opencode.png') })
  console.log('OpenCode OAuth UI OK')

  await select.selectOption('openai')
  await page.waitForTimeout(900)
  if (!(await page.locator('.settings-modal input[type="password"]').count())) {
    throw new Error('OpenAI API key field missing')
  }

  const settings = await page.evaluate(() => window.api.getSettings())
  const profileIds = Object.keys(settings.providerProfiles).sort()
  console.log('provider profiles:', profileIds)
  if (!profileIds.includes('openai-chatgpt') || !profileIds.includes('qwen-oauth')) {
    throw new Error('Provider profiles were not preserved')
  }

  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByRole('button', { name: 'Russian', exact: true }).click()
  await page.waitForTimeout(700)
  const header = await page.locator('.settings-modal .modal-header h2').innerText()
  if (!header.includes('Настройки')) throw new Error(`Language switch failed: ${header}`)
  await page.getByRole('button', { name: /English|Английский/ }).click()
  await page.waitForTimeout(600)
  console.log('language switch OK')

  await page.locator('.settings-modal .modal-footer .btn-ghost').click()
  await page.waitForSelector('.empty-state')
  const empty = await page.locator('.empty-state').innerText()
  if (!empty.includes('Hello! How can I help?')) {
    throw new Error('English is not the default UI language')
  }
  await page.screenshot({ path: path.join(screenshots, 'empty-en.png') })

  console.log('OAUTH PACKAGED SMOKE OK. Screenshots:', screenshots)
} catch (error) {
  console.error('OAUTH PACKAGED SMOKE FAIL:', error)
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
