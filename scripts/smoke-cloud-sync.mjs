import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const base = path.join(os.tmpdir(), 'opencode', `assistant-cloud-${Date.now()}`)
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18087
const serverUrl = process.env.SYNC_TEST_SERVER || 'http://127.0.0.1:47900'
const email = `cloud-${Date.now()}@example.com`
const password = 'cloud-test-password'

function profile(name, workspace, port) {
  const dir = path.join(base, name)
  fs.mkdirSync(workspace, { recursive: true })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify(
      {
        provider: {
          presetId: 'custom',
          baseUrl: `http://127.0.0.1:${mockPort}/v1`,
          apiKey: 'test-key',
          model: 'mock-model',
          temperature: 0.4
        },
        workspace,
        knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
        chat: { insultGuard: false, blockMinutes: 10 },
        sync: {
          enabled: true,
          mode: 'cloud',
          serverUrl,
          email,
          password,
          folder: '',
          passphrase: '',
          token: '',
          kdfSalt: '',
          lastVersion: 0
        },
        ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
        onboardingDone: true
      },
      null,
      2
    )
  )
  return dir
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function open(dir, debugPort) {
  const child = spawn(exe, [], {
    env: {
      ...process.env,
      POMOSHCHNIK_USER_DATA: dir,
      POMOSHCHNIK_DEBUG_PORT: String(debugPort),
      POMOSHCHNIK_DISABLE_UPDATES: '1',
      POMOSHCHNIK_RAG_ROOTS: dir
    },
    stdio: ['ignore', 'ignore', 'ignore']
  })
  for (let index = 0; index < 80; index++) {
    try {
      if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) break
    } catch {}
    await wait(300)
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
  const page = browser.contexts().flatMap((context) => context.pages())[0]
  await page.waitForSelector('.app')
  return { child, browser, page }
}
async function close(instance) {
  await instance.browser.close().catch(() => {})
  try {
    spawn('taskkill', ['/PID', String(instance.child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  await wait(700)
}

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'ignore', 'ignore']
})
let a = null
let b = null
let failed = false
try {
  await wait(700)
  if (!(await fetch(`${serverUrl}/api/health`).then((r) => r.ok).catch(() => false))) {
    throw new Error(`Sync server is not available at ${serverUrl}`)
  }
  a = await open(profile('a', path.join(base, 'wa'), 9237), 9237)
  await a.page.fill('.composer-input', 'Cloud sync hello')
  await a.page.click('.send-button')
  await a.page.waitForFunction(() => document.body.innerText.includes('Готово!'), null, {
    timeout: 90_000
  })
  await a.page.waitForSelector('.send-button:not(.stop)')
  const register = await a.page.evaluate(() => window.api.registerSyncAccount())
  if (register.error) throw new Error(`Register failed: ${register.error}`)
  const syncA = await a.page.evaluate(() => window.api.syncNow())
  if (syncA.error) throw new Error(`Sync A failed: ${syncA.error}`)
  console.log('cloud upload OK')
  await close(a)
  a = null

  await wait(500)
  b = await open(profile('b', path.join(base, 'wb'), 9238), 9238)
  const login = await b.page.evaluate(() => window.api.loginSyncAccount())
  if (login.error) throw new Error(`Login failed: ${login.error}`)
  const syncB = await b.page.evaluate(() => window.api.syncNow())
  if (syncB.error) throw new Error(`Sync B failed: ${syncB.error}`)
  const list = await b.page.evaluate(() => window.api.listConversations())
  if (!list.some((conversation) => conversation.title.includes('Cloud sync hello'))) {
    throw new Error('Conversation was not synced to the second device')
  }
  console.log('cloud download OK')
} catch (error) {
  failed = true
  console.error('CLOUD SYNC FAIL:', error)
} finally {
  if (a) await close(a)
  if (b) await close(b)
  try { mock.kill() } catch {}
  await wait(500)
  process.exitCode = failed ? 1 : 0
}
