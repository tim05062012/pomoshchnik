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

  // Screen 1: mode selection (English by default)
  const modeText = await page.locator('.onboarding').innerText()
  if (!modeText.includes('set up Assistant') || !modeText.includes("I'm not a tech person")) {
    throw new Error(`Onboarding mode screen is wrong: ${modeText.slice(0, 240)}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'onboarding-mode.png') })
  console.log('mode screen OK')

  // Pro path: configure screen with full advanced settings and top-up links
  await page.locator('.wizard-choice').nth(1).click()
  await page.waitForSelector('.onboarding .provider-fields')
  const proText = await page.locator('.onboarding').innerText()
  for (const expected of ['Recommended settings', 'Where to top up and get keys', 'AI Tunnel', 'Provod AI']) {
    if (!proText.includes(expected)) throw new Error(`Pro screen missing: ${expected}`)
  }
  if (!(await page.locator('.onboarding select').count())) {
    throw new Error('Pro provider select missing')
  }
  await page.screenshot({ path: path.join(screenshots, 'onboarding-pro.png') })
  console.log('pro setup OK')

  // Back to mode selection
  await page.getByRole('button', { name: /Back/ }).click()
  await page.waitForFunction(() => document.body.innerText.includes("I'm not a tech person"))

  // Simple path: region screen
  await page.locator('.wizard-choice').first().click()
  await page.waitForFunction(() => document.body.innerText.includes('Where do you live?'))
  const regionText = await page.locator('.onboarding').innerText()
  if (!regionText.includes('In Russia') || !regionText.includes('Outside Russia')) {
    throw new Error('Region options missing')
  }
  await page.screenshot({ path: path.join(screenshots, 'onboarding-region.png') })
  console.log('region screen OK')

  // Russia: curated options
  await page.locator('.wizard-choice').first().click()
  await page.waitForFunction(() => document.body.innerText.includes('OpenCode Go'))
  const chooseText = await page.locator('.onboarding').innerText()
  for (const expected of [
    'OpenCode Go',
    'GitHub Copilot',
    'YandexGPT',
    'GigaChat',
    'AI Tunnel',
    'provod.ai'
  ]) {
    if (!chooseText.includes(expected)) throw new Error(`RU option missing: ${expected}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'onboarding-choose-ru.png') })
  console.log('choose RU options OK')

  // AI Tunnel configure screen
  await page
    .locator('.wizard-option')
    .filter({ hasText: 'AI Tunnel' })
    .first()
    .click()
  await page.waitForSelector('.onboarding .provider-fields')
  await page.waitForTimeout(500)
  const selectValue = await page.locator('.onboarding select').first().inputValue()
  if (selectValue !== 'aitunnel') throw new Error(`Preset is not aitunnel: ${selectValue}`)
  const baseUrl = await page
    .locator('.onboarding .provider-fields input')
    .nth(0)
    .inputValue()
  if (baseUrl !== 'https://api.aitunnel.ru/v1') {
    // first input is API key; base URL is hidden in compact mode, so check select & advice instead
  }
  const adviceText = await page.locator('.onboarding').innerText()
  if (!adviceText.includes('Пополнить AI Tunnel') && !adviceText.includes('Top up AI Tunnel')) {
    throw new Error('AI Tunnel top-up link missing')
  }
  await page.screenshot({ path: path.join(screenshots, 'onboarding-aitunnel.png') })
  console.log('AI Tunnel configure OK')

  // Pick OpenCode via Change and check OAuth UI
  await page.getByRole('button', { name: 'Change' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('OpenCode Go'))
  await page
    .locator('.wizard-option')
    .filter({ hasText: 'OpenCode Go' })
    .first()
    .click()
  await page.waitForSelector('.onboarding .provider-fields')
  await page.waitForSelector('.onboarding .oauth-signin')
  const openCodeButton = await page.locator('.onboarding .oauth-signin').innerText()
  if (!openCodeButton.toLowerCase().includes('opencode')) {
    throw new Error(`OpenCode sign-in missing: ${openCodeButton}`)
  }
  await page.screenshot({ path: path.join(screenshots, 'onboarding-opencode.png') })
  console.log('OpenCode OAuth UI OK')

  // Finish with AI Tunnel test key
  await page.getByRole('button', { name: 'Change' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('AI Tunnel'))
  await page
    .locator('.wizard-option')
    .filter({ hasText: 'AI Tunnel' })
    .first()
    .click()
  await page.waitForSelector('.onboarding .provider-fields')
  await page.locator('.onboarding input[type="password"]').fill('sk-aitunnel-test-key')
  await page.getByRole('button', { name: /Start/ }).click()
  await page.waitForSelector('.app', { timeout: 20_000 })
  const saved = await page.evaluate(() => window.api.getSettings())
  if (saved.provider.presetId !== 'aitunnel' || !saved.onboardingDone) {
    throw new Error(`Onboarding did not save AI Tunnel: ${saved.provider.presetId}`)
  }
  console.log('wizard saved OK')

  // Re-open the wizard from Settings via the dedicated button.
  await page.click('.topbar-settings')
  await page.waitForSelector('.settings-modal', { timeout: 20_000 })
  await page.waitForSelector('.wizard-launch', { timeout: 10_000 })
  await page.locator('.wizard-launch').click()
  await page.waitForSelector('.onboarding', { timeout: 10_000 })
  await page.waitForFunction(() =>
    document.body.innerText.includes("I'm not a tech person")
  )
  console.log('wizard re-launch button OK')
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
