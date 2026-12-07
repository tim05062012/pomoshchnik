import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const profile = path.join(os.tmpdir(), 'opencode', `assistant-mobile-companion-${Date.now()}`)
const workspace = path.join(profile, 'workspace')
const screenshots = path.join(os.tmpdir(), 'opencode', 'assistant-android')
const exePath = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18084
const companionPort = 47832
const cdpPort = 9225
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(screenshots, { recursive: true })

fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'custom',
        baseUrl: `http://127.0.0.1:${mockPort}/v1`,
        apiKey: 'test-key',
        model: 'mock-model',
        temperature: 0.4
      },
      search: { tavilyKey: '', braveKey: '', searxUrl: '' },
      workspace,
      mcpServers: [],
      plugins: [],
      knowledge: { enabled: false, maxResults: 4 },
      companion: { enabled: true, port: companionPort },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: true
    },
    null,
    2
  )
)

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
function adb(...args) {
  return execFileSync('adb', args, { encoding: 'utf8' }).trim()
}
async function waitFor(url, timeoutMs = 60_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return response
    } catch {
      // not yet
    }
    await wait(400)
  }
  return null
}

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  cwd: root,
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'pipe', 'pipe']
})
mock.stdout.on('data', (data) => process.stdout.write(`[mock] ${data}`))
mock.stderr.on('data', (data) => process.stderr.write(`[mock] ${data}`))

const desktop = spawn(exePath, [], {
  cwd: path.dirname(exePath),
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: profile,
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
desktop.stdout.on('data', (data) => process.stdout.write(`[desktop] ${data}`))
desktop.stderr.on('data', (data) => process.stderr.write(`[desktop] ${data}`))

let browser
let failed = false
try {
  if (!(await waitFor(`http://127.0.0.1:${mockPort}/v1/models`, 20_000))) {
    throw new Error('Mock server did not start')
  }
  if (!(await waitFor(`http://127.0.0.1:${companionPort}/api/health`, 60_000))) {
    throw new Error('Companion server did not start')
  }
  let token = ''
  for (let index = 0; index < 50; index++) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(profile, 'companion.json'), 'utf8'))
      if (raw.token) {
        token = raw.token
        break
      }
    } catch {
      // not written yet
    }
    await wait(200)
  }
  if (!token) throw new Error('Companion token was not created')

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

  await page.evaluate(
    ({ port, token }) => {
      localStorage.setItem(
        'assistant.config',
        JSON.stringify({
          mode: 'companion',
          presetId: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: '',
          model: 'gpt-5.6',
          serverUrl: `http://10.0.2.2:${port}`,
          token,
          locale: 'en'
        })
      )
    },
    { port: companionPort, token }
  )
  await page.reload()
  await page.waitForSelector('.composer textarea', { timeout: 20_000 })
  await page.screenshot({ path: path.join(screenshots, 'android-companion-empty.png') })

  await page.fill('.composer textarea', 'Hello from Android companion')
  await page.evaluate(() => document.querySelector('.send')?.click())
  await page.waitForFunction(
    () => document.body.innerText.includes('Готово!'),
    null,
    { timeout: 90_000 }
  )
  await page.screenshot({ path: path.join(screenshots, 'android-companion-chat.png') })

  const conversations = await (
    await fetch(`http://127.0.0.1:${companionPort}/api/conversations`, {
      headers: { Authorization: `Bearer ${token}` }
    })
  ).json()
  if (!conversations.conversations?.length) {
    throw new Error('Companion conversation was not created')
  }
  const conversation = await (
    await fetch(
      `http://127.0.0.1:${companionPort}/api/conversations/${conversations.conversations[0].id}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
  ).json()
  if ((conversation.conversation?.messages ?? []).length < 2) {
    throw new Error('Companion conversation has no messages')
  }
  console.log('MOBILE COMPANION SMOKE OK')
} catch (error) {
  failed = true
  console.error('MOBILE COMPANION SMOKE FAIL:', error)
  if (browser) {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        try {
          await page.screenshot({ path: path.join(screenshots, 'android-companion-fail.png') })
        } catch {
          // ignore
        }
      }
    }
  }
  try {
    adb('shell', 'screencap', '-p', '/sdcard/assistant-fail.png')
    adb('pull', '/sdcard/assistant-fail.png', path.join(screenshots, 'android-fail.png'))
  } catch {
    // ignore
  }
} finally {
  if (browser) await browser.close().catch(() => {})
  for (const process of [desktop, mock]) {
    try {
      spawn('taskkill', ['/PID', String(process.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      // ignore
    }
  }
  await wait(800)
  process.exitCode = failed ? 1 : 0
}
