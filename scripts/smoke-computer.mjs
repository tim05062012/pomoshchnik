import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18094
const debugPort = 9316
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assistant-computer-'))
const workspace = path.join(dir, 'workspace')
fs.mkdirSync(workspace, { recursive: true })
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
      workspace,
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      chat: { insultGuard: false, blockMinutes: 10 },
      terminal: { enabled: false, confirmMode: 'dangerous', timeoutSeconds: 30 },
      computer: { enabled: true, confirmMode: 'run' },
      ui: { fontSize: 'normal', theme: 'light', locale: 'en' },
      onboardingDone: true
    },
    null,
    2
  )
)

const targetScript = path.join(dir, 'target.ps1')
fs.writeFileSync(
  targetScript,
  `Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form
$form.Text = 'computer-test'
$form.Width = 520
$form.Height = 280
$box = New-Object System.Windows.Forms.TextBox
$box.Name = 'targetBox'
$box.Multiline = $true
$box.Dock = 'Fill'
$form.Controls.Add($box)
[System.Windows.Forms.Application]::Run($form)
`
)

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const target = spawn(
  'powershell.exe',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', targetScript],
  { stdio: ['ignore', 'ignore', 'ignore'] }
)
const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'ignore', 'ignore']
})
for (let index = 0; index < 40; index += 1) {
  try {
    if ((await fetch(`http://127.0.0.1:${mockPort}/v1/models`)).ok) break
  } catch {}
  await wait(250)
}

const child = spawn(exe, [], {
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: dir,
    POMOSHCHNIK_DEBUG_PORT: String(debugPort),
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'ignore', 'ignore']
})
for (let index = 0; index < 100; index += 1) {
  try {
    if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) break
  } catch {}
  await wait(300)
}

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
const page = browser.contexts().flatMap((context) => context.pages())[0]
await page.waitForSelector('.app', { timeout: 30_000 })
await wait(600)
let failed = false
try {
  if (await page.locator('.settings-modal').count()) {
    await page
      .locator('.settings-modal .modal-header button')
      .last()
      .click()
      .catch(() => {})
    await wait(300)
  }
  await page.fill('.composer-input', 'computer control test')
  await page.click('.send-button')

  const dialog = page.locator('.tool-confirm')
  await dialog.waitFor({ state: 'visible', timeout: 30_000 })
  const title = await dialog.locator('h2').innerText()
  if (!title.includes('computer control')) throw new Error(`Unexpected dialog: ${title}`)
  await dialog.locator('.btn-primary').click()

  let state = null
  for (let index = 0; index < 120; index += 1) {
    await wait(1000)
    state = await page.evaluate(async () => {
      const list = await window.api.listConversations()
      const id = list[0]?.id
      const conversation = id ? await window.api.getConversation(id) : null
      const assistant = conversation?.messages
        .filter((message) => message.role === 'assistant')
        .at(-1)
      return {
        text: assistant?.content ?? '',
        calls: (assistant?.toolCalls ?? []).map((call) => ({
          name: call.name,
          status: call.status,
          summary: (call.summary ?? '').slice(0, 1200)
        }))
      }
    })
    if (
      state.calls.length >= 2 &&
      state.calls.every((call) => call.status !== 'running') &&
      state.text.trim()
    ) {
      break
    }
  }
  if (!state?.calls?.some((call) => call.name === 'computer_snapshot' && call.status === 'done')) {
    throw new Error('computer_snapshot did not finish')
  }
  if (!state?.calls?.some((call) => call.name === 'computer_action' && call.status === 'done')) {
    throw new Error('computer_action did not finish')
  }
  if (!state?.calls?.some((call) => call.summary.includes('UI automation works'))) {
    throw new Error('UI Automation did not set the text')
  }
  console.log('COMPUTER SMOKE OK')
} catch (error) {
  failed = true
  console.error('COMPUTER SMOKE FAILED:', error instanceof Error ? error.message : error)
} finally {
  await browser.close().catch(() => {})
  try {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  try {
    spawnSync('taskkill', ['/PID', String(target.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  try {
    mock.kill()
  } catch {}
}
if (failed) process.exitCode = 1
