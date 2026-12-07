import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const exePath =
  process.argv[2] ||
  path.join(process.env.TEMP || os.tmpdir(), 'pomoshchnik-installed', 'Assistant.exe')
const expected = process.argv[3] || 'none'
const profile = path.join(os.tmpdir(), 'opencode', 'pomoshchnik-update-test')
const workspace = path.join(profile, 'workspace')
const debugPort = Number(process.env.UPDATE_TEST_PORT || 9225)

if (!fs.existsSync(exePath)) throw new Error(`Нет установленного приложения: ${exePath}`)

fs.rmSync(profile, { recursive: true, force: true })
fs.mkdirSync(workspace, { recursive: true })
fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'custom',
        baseUrl: 'http://127.0.0.1:9/v1',
        apiKey: 'test',
        model: 'test',
        temperature: 0.4
      },
      search: { tavilyKey: '', braveKey: '', searxUrl: '' },
      workspace,
      mcpServers: [],
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      ui: { fontSize: 'normal', theme: 'light' },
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
    await wait(500)
  }
  return false
}

const appProcess = spawn(exePath, [], {
  cwd: path.dirname(exePath),
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: profile,
    POMOSHCHNIK_DEBUG_PORT: String(debugPort)
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
appProcess.stdout.on('data', (data) => process.stdout.write(`[app] ${data}`))
appProcess.stderr.on('data', (data) => process.stderr.write(`[app] ${data}`))

let browser
try {
  if (!(await waitFor(`http://127.0.0.1:${debugPort}/json/version`, 60_000))) {
    throw new Error('Приложение не запустилось')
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
  if (!page) throw new Error('Интерфейс не найден')

  const info = await page.evaluate(async () => await window.api.getAppInfo())
  console.log('app version:', info.version)

  const initial = await page.evaluate(async () => await window.api.checkForUpdates())
  console.log('checkForUpdates:', initial)
  if (initial.state === 'error') throw new Error(initial.message || 'Ошибка проверки обновлений')

  let current = initial
  for (let i = 0; i < 180; i++) {
    current = await page.evaluate(async () => await window.api.getUpdateStatus())
    if (i % 3 === 0 || current.state === 'downloaded') {
      console.log('status:', current.state, current.version ?? '', current.percent ?? '')
    }
    if (current.state === 'downloaded') break
    if (current.state === 'error') throw new Error(current.message || 'Ошибка обновления')
    if (current.state === 'none' && expected === 'none') break
    await wait(2000)
  }

  await page.screenshot({ path: path.join(profile, 'update-status.png') })
  console.log('RESULT:', current.state, current.version ?? '', current.percent ?? '')

  if (expected === 'none' && current.state !== 'none') {
    throw new Error(`Ожидалось "none", получено "${current.state}"`)
  }
  if (expected === 'update' && current.state !== 'downloaded' && current.state !== 'downloading') {
    throw new Error(`Ожидалось обновление, получено "${current.state}"`)
  }

  console.log('UPDATE CHECK OK')
} catch (error) {
  console.error('UPDATE CHECK FAIL:', error)
  process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  try {
    spawn('taskkill', ['/PID', String(appProcess.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    // ignore
  }
  await wait(1000)
}
