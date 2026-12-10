import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const base = path.join(os.tmpdir(), 'opencode', `assistant-sync-${Date.now()}`)
const syncFolder = path.join(base, 'cloud')
const workspaceA = path.join(base, 'workspace-a')
const workspaceB = path.join(base, 'workspace-b')
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18086
const passphrase = 'sync-test-passphrase'

fs.mkdirSync(syncFolder, { recursive: true })
fs.mkdirSync(workspaceA, { recursive: true })
fs.mkdirSync(workspaceB, { recursive: true })

function writeProfile(name, workspace, apiKey = 'test-key') {
  const profile = path.join(base, name)
  fs.mkdirSync(profile, { recursive: true })
  fs.writeFileSync(
    path.join(profile, 'settings.json'),
    JSON.stringify(
      {
        provider: {
          presetId: 'custom',
          baseUrl: `http://127.0.0.1:${mockPort}/v1`,
          apiKey,
          model: 'mock-model',
          temperature: 0.4
        },
        workspace,
        knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
        chat: { insultGuard: false, blockMinutes: 10 },
        sync: {
          enabled: true,
          folder: syncFolder,
          passphrase,
          isEncrypted: true
        },
        ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
        onboardingDone: true
      },
      null,
      2
    )
  )
  return profile
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function openApp(profile, debugPort) {
  const child = spawn(exe, [], {
    env: {
      ...process.env,
      POMOSHCHNIK_USER_DATA: profile,
      POMOSHCHNIK_DEBUG_PORT: String(debugPort),
      POMOSHCHNIK_DISABLE_UPDATES: '1',
      POMOSHCHNIK_RAG_ROOTS: profile
    },
    stdio: ['ignore', 'ignore', 'ignore']
  })
  for (let index = 0; index < 80; index++) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`)
      if (response.ok) break
    } catch {
      // not ready
    }
    await wait(300)
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
  const page = browser.contexts().flatMap((context) => context.pages())[0]
  await page.waitForSelector('.app', { timeout: 20_000 })
  return { process: child, browser, page }
}

async function closeApp(instance) {
  await instance.browser.close().catch(() => {})
  try {
    spawn('taskkill', ['/PID', String(instance.process.pid), '/T', '/F'], {
      stdio: 'ignore'
    })
  } catch {
    // ignore
  }
  await wait(700)
}

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'ignore', 'ignore']
})

let a
let b
let failed = false
try {
  await wait(700)
  a = await openApp(writeProfile('profile-a', workspaceA), 9235)

  await a.page.fill('.composer-input', 'Hello sync')
  await a.page.click('.send-button')
  await a.page.waitForFunction(
    () => document.body.innerText.includes('Готово!'),
    null,
    { timeout: 90_000 }
  )
  await a.page.waitForSelector('.send-button:not(.stop)', { timeout: 90_000 })

  await a.page.evaluate(async () => {
    const settings = await window.api.getSettings()
    await window.api.saveSettings({
      ui: { ...settings.ui, theme: 'dark' },
      knowledge: { ...settings.knowledge, scope: 'workspace' }
    })
  })
  const statusA = await a.page.evaluate(() => window.api.syncNow())
  if (statusA.error) throw new Error(`Sync A failed: ${statusA.error}`)

  const encrypted = fs.readFileSync(path.join(syncFolder, 'assistant-sync.enc'), 'utf8')
  if (encrypted.includes('Hello sync')) {
    throw new Error('Sync file is not encrypted')
  }
  console.log('sync upload OK')

  await closeApp(a)
  a = null

  b = await openApp(writeProfile('profile-b', workspaceB, ''), 9236)
  const statusB = await b.page.evaluate(() => window.api.syncNow())
  if (statusB.error) throw new Error(`Sync B failed: ${statusB.error}`)

  const list = await b.page.evaluate(() => window.api.listConversations())
  const imported = list.find((item) => item.title.includes('Hello sync'))
  if (!imported) throw new Error('Conversation was not imported on the second device')

  const settingsB = await b.page.evaluate(() => window.api.getSettings())
  if (settingsB.ui.theme !== 'dark') throw new Error('UI settings were not synced')
  if (settingsB.knowledge.scope !== 'workspace') {
    throw new Error('Knowledge settings were not synced')
  }
  if (settingsB.provider.apiKey !== '') {
    throw new Error('Provider credentials should remain local')
  }
  console.log('sync download OK')
} catch (error) {
  failed = true
  console.error('SYNC SMOKE FAIL:', error)
} finally {
  if (a) await closeApp(a)
  if (b) await closeApp(b)
  try {
    mock.kill()
  } catch {
    // ignore
  }
  await wait(500)
  process.exitCode = failed ? 1 : 0
}
