import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const profile = path.join(os.tmpdir(), 'opencode', 'pomoshchnik-smoke')
const workspace = path.join(profile, 'workspace')
const screenshots = path.join(profile, 'screenshots')

fs.rmSync(profile, { recursive: true, force: true })
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(screenshots, { recursive: true })

const settings = {
  provider: {
    presetId: 'custom',
    baseUrl: 'http://127.0.0.1:18080/v1',
    apiKey: 'test-key',
    model: 'mock-model',
    temperature: 0.4
  },
  search: { tavilyKey: '', braveKey: '', searxUrl: '' },
  workspace,
  mcpServers: [],
  ui: { fontSize: 'normal', theme: 'light' },
  onboardingDone: true
}
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify(settings, null, 2))

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(url, timeoutMs = 60_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return true
    } catch {
      // ещё не поднялся
    }
    await wait(500)
  }
  return false
}

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  cwd: root,
  env: { ...process.env, MOCK_PORT: '18080' },
  stdio: ['ignore', 'pipe', 'pipe']
})
mock.stdout.on('data', (data) => process.stdout.write(`[mock] ${data}`))
mock.stderr.on('data', (data) => process.stderr.write(`[mock] ${data}`))

const dev = spawn('npm', ['run', 'dev'], {
  cwd: root,
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: profile,
    POMOSHCHNIK_DEBUG_PORT: '9222'
  },
  shell: true,
  stdio: ['ignore', 'pipe', 'pipe']
})
dev.stdout.on('data', (data) => process.stdout.write(`[dev] ${data}`))
dev.stderr.on('data', (data) => process.stderr.write(`[dev] ${data}`))

let browser
try {
  if (!(await waitFor('http://127.0.0.1:18080/v1/models', 20_000))) {
    throw new Error('Мок-сервер не запустился')
  }
  if (!(await waitFor('http://127.0.0.1:9222/json/version', 90_000))) {
    throw new Error('Electron с отладочным портом не запустился')
  }

  browser = await chromium.connectOverCDP('http://127.0.0.1:9222')
  const pages = browser.contexts().flatMap((context) => context.pages())
  console.log(
    'pages:',
    await Promise.all(pages.map((page) => page.title().catch(() => '?')))
  )

  let page = null
  for (const candidate of pages) {
    try {
      await candidate.waitForSelector('.app', { timeout: 15_000 })
      page = candidate
      break
    } catch {
      // не та страница
    }
  }
  if (!page) throw new Error('Страница приложения не найдена')

  page.on('console', (message) => {
    if (message.type() === 'error') console.log('[console error]', message.text())
  })
  page.on('pageerror', (error) => console.log('[page error]', error.message))

  await page.waitForSelector('.empty-state', { timeout: 20_000 })
  await page.screenshot({ path: path.join(screenshots, '01-empty.png') })

  await page.fill('.composer-input', 'Сделай документ Word про проверку приложения')
  await page.click('.send-button')

  await page.waitForSelector('.file-card', { timeout: 90_000 })
  await page.waitForFunction(() => document.body.innerText.includes('Готово!'), null, {
    timeout: 90_000
  })
  await wait(800)
  await page.screenshot({ path: path.join(screenshots, '02-chat.png') })

  const docx = fs.readdirSync(workspace).find((name) => name.endsWith('.docx'))
  console.log('workspace files:', fs.readdirSync(workspace))
  if (!docx) throw new Error('DOCX не создан в рабочей папке')

  await page.click('.topbar-settings')
  await page.waitForSelector('.settings-modal', { timeout: 10_000 })
  await wait(500)
  await page.screenshot({ path: path.join(screenshots, '03-settings.png') })
  await page.getByRole('button', { name: 'MCP', exact: true }).click()
  await wait(300)
  await page.screenshot({ path: path.join(screenshots, '03b-settings-mcp.png') })
  await page.click('.settings-modal .modal-footer .btn-ghost')

  // Проверяем презентацию и таблицу тем же способом.
  await page.fill('.composer-input', 'Сделай презентацию про проверку')
  await page.click('.send-button')
  await page.waitForFunction(
    () => document.body.innerText.includes('Презентация создана'),
    null,
    { timeout: 90_000 }
  )
  await wait(600)
  await page.screenshot({ path: path.join(screenshots, '04-presentation.png') })

  const files = fs.readdirSync(workspace)
  console.log('workspace files after presentation:', files)
  if (!files.some((name) => name.endsWith('.pptx'))) {
    throw new Error('PPTX не создан в рабочей папке')
  }

  await page.fill('.composer-input', 'Сделай PDF с инструкцией')
  await page.click('.send-button')
  await page.waitForFunction(() => document.body.innerText.includes('PDF создан'), null, {
    timeout: 90_000
  })
  await wait(800)
  await page.screenshot({ path: path.join(screenshots, '05-pdf.png') })

  const filesAfterPdf = fs.readdirSync(workspace)
  console.log('workspace files after pdf:', filesAfterPdf)
  const pdf = filesAfterPdf.find((name) => name.endsWith('.pdf'))
  if (!pdf) throw new Error('PDF не создан в рабочей папке')
  if (fs.statSync(path.join(workspace, pdf)).size < 1000) {
    throw new Error('PDF получился слишком маленьким')
  }

  // Проверяем первый запуск (онбординг).
  await page.evaluate(async () => {
    await window.api.saveSettings({ onboardingDone: false })
  })
  await page.reload()
  await page.waitForSelector('.onboarding', { timeout: 20_000 })
  await wait(500)
  await page.screenshot({ path: path.join(screenshots, '06-onboarding.png') })

  console.log('SMOKE OK. Screenshots:', screenshots)
} catch (error) {
  console.error('SMOKE FAIL:', error)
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
  mock.kill()
  await wait(1000)
}
