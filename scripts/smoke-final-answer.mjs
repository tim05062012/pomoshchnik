import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const mockPort = 18093
const dir = path.join(os.tmpdir(), 'opencode', `assistant-final-${Date.now()}`)
fs.mkdirSync(dir, { recursive: true })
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
      workspace: path.join(dir, 'workspace'),
      knowledge: { enabled: false, maxResults: 4, scope: 'workspace' },
      chat: { insultGuard: false, blockMinutes: 10 },
      terminal: { enabled: false, confirmMode: 'dangerous', timeoutSeconds: 30 },
      ui: { fontSize: 'normal', theme: 'light', locale: 'ru' },
      onboardingDone: true
    },
    null,
    2
  )
)
const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  env: { ...process.env, MOCK_PORT: String(mockPort) },
  stdio: ['ignore', 'ignore', 'ignore']
})
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
await wait(700)
const child = spawn(exe, [], {
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: dir,
    POMOSHCHNIK_DEBUG_PORT: '9283',
    POMOSHCHNIK_DISABLE_UPDATES: '1'
  },
  stdio: ['ignore', 'ignore', 'ignore']
})
for (let index = 0; index < 80; index++) {
  try {
    if ((await fetch('http://127.0.0.1:9283/json/version')).ok) break
  } catch {}
  await wait(300)
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9283')
const page = browser.contexts().flatMap((context) => context.pages())[0]
await page.waitForSelector('.app')
let failed = false
try {
  await page.fill('.composer-input', 'empty after tool')
  await page.click('.send-button')
  await page.waitForFunction(
    () => document.body.innerText.includes('Это ответ с телефона.'),
    null,
    { timeout: 90_000 }
  )
  console.log('fallback answer OK')

  const state = await page.evaluate(async () => {
    const list = await window.api.listConversations()
    const id = list[0]?.id
    const conv = id ? await window.api.getConversation(id) : null
    const assistant = conv?.messages.filter((message) => message.role === 'assistant').at(-1)
    return {
      text: assistant?.content ?? '',
      calls: assistant?.toolCalls?.map((call) => call.name) ?? []
    }
  })
  if (!state.text.trim()) throw new Error('Assistant message is empty')
  if (!state.calls.includes('get_current_datetime')) {
    throw new Error(`Tool was not called: ${state.calls.join(', ')}`)
  }
  console.log('saved answer:', state.text.trim().slice(0, 60))
  console.log('tools:', state.calls.join(', '))
  console.log('FINAL ANSWER OK')
} catch (error) {
  failed = true
  console.error('FINAL ANSWER FAIL:', error)
} finally {
  await browser.close().catch(() => {})
  try {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  try {
    mock.kill()
  } catch {}
  await wait(500)
  process.exitCode = failed ? 1 : 0
}
