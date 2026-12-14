import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = process.cwd()
const profile = path.join(os.tmpdir(), 'opencode', 'pomoshchnik-packaged')
const workspace = path.join(profile, 'workspace')
const screenshots = path.join(profile, 'screenshots')
const exePath = path.join(root, 'release', 'win-unpacked', 'Assistant.exe')
const port = 18081
const debugPort = 9223

if (!fs.existsSync(exePath)) throw new Error(`Нет собранного приложения: ${exePath}`)

fs.rmSync(profile, { recursive: true, force: true })
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(screenshots, { recursive: true })

fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify(
    {
      provider: {
        presetId: 'custom',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKey: 'test-key',
        model: 'mock-model',
        temperature: 0.4
      },
      search: { tavilyKey: '', braveKey: '', searxUrl: '' },
      workspace,
      mcpServers: [],
      knowledge: { enabled: true, maxResults: 4, scope: 'workspace' },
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

const mock = spawn(process.execPath, [path.join(root, 'scripts', 'mock-openai.mjs')], {
  cwd: root,
  env: { ...process.env, MOCK_PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe']
})
mock.stdout.on('data', (data) => process.stdout.write(`[mock] ${data}`))
mock.stderr.on('data', (data) => process.stderr.write(`[mock] ${data}`))

const appProcess = spawn(exePath, [], {
  cwd: path.dirname(exePath),
  env: {
    ...process.env,
    POMOSHCHNIK_USER_DATA: profile,
    POMOSHCHNIK_DEBUG_PORT: String(debugPort),
    POMOSHCHNIK_DISABLE_UPDATES: '1',
    POMOSHCHNIK_RAG_ROOTS: workspace
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
appProcess.stdout.on('data', (data) => process.stdout.write(`[app] ${data}`))
appProcess.stderr.on('data', (data) => process.stderr.write(`[app] ${data}`))

let browser
try {
  if (!(await waitFor(`http://127.0.0.1:${port}/v1/models`, 20_000))) {
    throw new Error('Мок-сервер не запустился')
  }
  if (!(await waitFor(`http://127.0.0.1:${debugPort}/json/version`, 60_000))) {
    throw new Error('Упакованное приложение не запустилось')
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
      // другая страница
    }
  }
  if (!page) throw new Error('Интерфейс не найден')

  page.on('console', (message) => {
    if (message.type() === 'error') console.log('[console error]', message.text())
  })
  page.on('pageerror', (error) => console.log('[page error]', error.message))

  if (!(await page.locator('.empty-state').count())) {
    await page.waitForSelector('.empty-state', { timeout: 20_000 })
  }
  const initialSettings = await page.evaluate(() => window.api.getSettings())
  console.log('provider:', initialSettings.provider.presetId, initialSettings.provider.baseUrl)
  const modelInfo = await page.evaluate(() => window.api.getModelInfo())
  console.log('context window:', modelInfo.contextWindow, modelInfo.source)
  if (!modelInfo.contextWindow) throw new Error('Model context window was not detected')

  const modelDetails = await page.evaluate(
    (provider) => window.api.listModelDetails(provider, 'en'),
    initialSettings.provider
  )
  const mockInfo = modelDetails.find((item) => item.id === 'mock-model')
  if (!mockInfo || mockInfo.contextWindow !== 64000 || mockInfo.source !== 'provider') {
    throw new Error('Provider model metadata was not parsed')
  }
  const detectedInfo = await page.evaluate(() => window.api.getModelInfo())
  if (detectedInfo.contextWindow !== 64000 || detectedInfo.source !== 'provider') {
    throw new Error('Detected context window was not cached')
  }
  console.log('detected context window:', detectedInfo.contextWindow, detectedInfo.source)
  if (!(await page.locator('.context-meter').count())) {
    throw new Error('Context meter is not rendered')
  }
  await page.screenshot({ path: path.join(screenshots, 'packaged-empty.png') })

  await page.click('.topbar-settings')
  await page.waitForSelector('.settings-modal', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Knowledge' }).click()
  await page.waitForTimeout(300)
  const knowledgeTabText = await page.locator('.settings-content').innerText()
  if (!knowledgeTabText.includes('Knowledge from your working folder')) {
    throw new Error('Knowledge settings tab is missing')
  }
  await page.screenshot({ path: path.join(screenshots, 'packaged-knowledge.png') })
  await page.locator('.modal-footer .btn-ghost').click()
  await page.waitForTimeout(300)

  await page.fill('.composer-input', 'Сделай PDF с инструкцией')
  await page.click('.send-button')
  await page.waitForFunction(() => document.body.innerText.includes('PDF создан'), null, {
    timeout: 90_000
  })
  await wait(700)
  await page.screenshot({ path: path.join(screenshots, 'packaged-pdf.png') })

  const pdf = fs.readdirSync(workspace).find((name) => name.endsWith('.pdf'))
  console.log('workspace:', fs.readdirSync(workspace))
  if (!pdf) throw new Error('PDF не создан в упакованной версии')
  if (fs.statSync(path.join(workspace, pdf)).size < 1000) {
    throw new Error('PDF в упакованной версии слишком маленький')
  }

  const knowledge = await page.evaluate(() => window.api.rebuildKnowledge())
  console.log('knowledge index:', knowledge.files, 'files,', knowledge.chunks, 'chunks')
  if (knowledge.files < 1 || knowledge.chunks < 1) {
    throw new Error('Knowledge index did not index the workspace')
  }
  const knowledgeHits = await page.evaluate(() =>
    window.api.searchKnowledge('русским текстом', 5)
  )
  console.log('knowledge search hits:', knowledgeHits.length)
  if (!knowledgeHits.length || !knowledgeHits[0].relative.endsWith('.pdf')) {
    throw new Error('Knowledge search did not find the PDF')
  }

  const pdfPreview = await page.evaluate(
    (target) => window.api.previewFile(target),
    path.join(workspace, pdf)
  )
  if (!pdfPreview.ok || !pdfPreview.imageUrl) {
    throw new Error(`PDF preview/OCR render failed: ${pdfPreview.error ?? 'no image'}`)
  }
  console.log('PDF preview with canvas OK')

  const transcription = await page.evaluate(() =>
    window.api.transcribe(new Uint8Array([1, 2, 3, 4]).buffer, 'audio/webm', 'ru')
  )
  if (!transcription.ok || !transcription.text?.includes('тестовая речь')) {
    throw new Error(`Transcription failed: ${transcription.error ?? transcription.text}`)
  }
  console.log('voice transcription IPC OK')

  // Chat actions: pin, search, export, regenerate.
  const conversation = await page.evaluate(async () => {
    const list = await window.api.listConversations()
    return list[0]
  })
  if (!conversation) throw new Error('Conversation not found')

  const pinned = await page.evaluate(
    (id) => window.api.pinConversation(id, true),
    conversation.id
  )
  if (!pinned?.pinned) throw new Error('Pin conversation failed')

  const found = await page.evaluate(
    (query) => window.api.searchConversations(query),
    'PDF'
  )
  if (!found.some((item) => item.id === conversation.id)) {
    throw new Error('Search conversations failed')
  }
  console.log('pin/search OK')

  const exported = await page.evaluate(
    (id) => window.api.exportConversation(id, 'docx'),
    conversation.id
  )
  if (!exported.ok || !exported.file || !fs.existsSync(exported.file.path)) {
    throw new Error(`Export conversation failed: ${exported.error}`)
  }
  console.log('chat export OK:', exported.file.name)

  // Читаем созданный PDF обратно: проверяет распаковку PDF-движка внутри asar.
  await page.fill('.composer-input', 'Прочитай PDF и скажи, что внутри')
  await page.click('.send-button')
  await page.waitForFunction(
    () => document.body.innerText.includes('PDF прочитан'),
    null,
    { timeout: 90_000 }
  )
  await wait(500)
  await page.screenshot({ path: path.join(screenshots, 'packaged-read-pdf.png') })

  // Прикрепляем PDF через IPC и проверяем, что текст извлёкся и сохранился в беседе.
  const attachmentTest = await page.evaluate(async (pdfPath) => {
    const conversation = await window.api.createConversation()
    const added = await window.api.addFiles(conversation.id, [pdfPath])
    const sent = await window.api.sendMessage({
      conversationId: conversation.id,
      text: 'Что внутри этого файла?',
      attachments: added.added
    })
    return { conversationId: conversation.id, added, sent }
  }, path.join(workspace, pdf))

  if (!attachmentTest.added.added.length) throw new Error('Файл не прикрепился')
  if (attachmentTest.added.added[0].kind !== 'pdf') throw new Error('Тип вложения определён неверно')
  if (!attachmentTest.sent.ok) throw new Error('Сообщение с вложением не отправилось')

  await page.waitForFunction(
    async (conversationId) => {
      const conversation = await window.api.getConversation(conversationId)
      return Boolean(conversation?.messages.some((message) => message.role === 'assistant'))
    },
    attachmentTest.conversationId,
    { timeout: 90_000 }
  )

  const attachmentConversation = await page.evaluate(
    (conversationId) => window.api.getConversation(conversationId),
    attachmentTest.conversationId
  )
  const attachment = attachmentConversation?.messages[0]?.attachments?.[0]
  if (!attachment?.extractedText?.includes('Проверка PDF')) {
    throw new Error('Текст из прикреплённого PDF не извлёкся')
  }
  console.log('attachment extraction OK:', attachment.extractedText.slice(0, 60))

  // Проверяем изображение: nativeImage должен определить размеры.
  const imageTest = await page.evaluate(async (imagePath) => {
    const conversation = await window.api.createConversation()
    const added = await window.api.addFiles(conversation.id, [imagePath])
    const sent = await window.api.sendMessage({
      conversationId: conversation.id,
      text: 'Опиши картинку',
      attachments: added.added
    })
    return { conversationId: conversation.id, added, sent }
  }, path.join(root, 'build', 'icon.png'))

  if (!imageTest.added.added.length) throw new Error('Картинка не прикрепилась')
  if (imageTest.added.added[0].kind !== 'image') throw new Error('Картинка определена неверно')

  await page.waitForFunction(
    async (conversationId) => {
      const conversation = await window.api.getConversation(conversationId)
      return Boolean(conversation?.messages.some((message) => message.role === 'assistant'))
    },
    imageTest.conversationId,
    { timeout: 90_000 }
  )

  const imageConversation = await page.evaluate(
    (conversationId) => window.api.getConversation(conversationId),
    imageTest.conversationId
  )
  const image = imageConversation?.messages[0]?.attachments?.[0]
  if (!image?.width || !image?.height) throw new Error('Размеры картинки не определились')
  console.log('image attachment OK:', image.width, 'x', image.height)

  const screenshot = await page.evaluate(
    (conversationId) => window.api.captureScreen(conversationId),
    imageTest.conversationId
  )
  if (!screenshot.added) {
    throw new Error(`Screen capture failed: ${screenshot.error ?? 'no attachment'}`)
  }
  console.log('screen capture OK:', screenshot.added.name)

  // Agent can edit plugins and MCP servers.
  await page.fill('.composer-input', 'Установи плагин погоды')
  await page.click('.send-button')
  await page.waitForFunction(
    () => document.body.innerText.includes('Плагин погоды установлен'),
    null,
    { timeout: 90_000 }
  )
  const pluginStatuses = await page.evaluate(() => window.api.getPluginStatus())
  const weather = pluginStatuses.find((status) => status.id === 'weather')
  if (!weather?.installed || !weather?.connected) {
    throw new Error('Agent did not install the weather plugin')
  }
  console.log('agent plugin install OK')

  const pluginStatusesAfterCalc = await page.evaluate(() =>
    window.api.setPluginState({ id: 'calculator', installed: true, enabled: true })
  )
  const calculator = pluginStatusesAfterCalc.find((status) => status.id === 'calculator')
  if (!calculator?.connected) {
    throw new Error('Calculator plugin did not start')
  }
  console.log('calculator plugin OK')

  await page.fill('.composer-input', 'Добавь MCP сервер')
  await page.click('.send-button')
  await page.waitForFunction(
    () => document.body.innerText.includes('MCP-сервер добавлен'),
    null,
    { timeout: 90_000 }
  )
  const settingsAfterMcp = await page.evaluate(() => window.api.getSettings())
  if (!settingsAfterMcp.mcpServers.some((server) => server.name === 'Test MCP')) {
    throw new Error('Agent did not add the MCP server')
  }
  console.log('agent MCP edit OK')

  const regenTarget = await page.evaluate(async () => {
    const list = await window.api.listConversations()
    return list[0]
  })
  const beforeRegen = await page.evaluate(
    (id) => window.api.getConversation(id),
    regenTarget.id
  )
  const userBefore = beforeRegen.messages.filter((message) => message.role === 'user').length
  const regenResult = await page.evaluate(
    (id) => window.api.regenerate(id),
    regenTarget.id
  )
  if (!regenResult.ok) throw new Error(`Regenerate failed: ${regenResult.error}`)
  await page.waitForFunction(
    async (id) => {
      const conv = await window.api.getConversation(id)
      const assistants = conv?.messages.filter((message) => message.role === 'assistant') ?? []
      return assistants.length > 0
    },
    regenTarget.id,
    { timeout: 90_000 }
  )
  const afterRegen = await page.evaluate(
    (id) => window.api.getConversation(id),
    regenTarget.id
  )
  if (afterRegen.messages.filter((message) => message.role === 'user').length !== userBefore) {
    throw new Error('Regenerate duplicated the user message')
  }
  console.log('regenerate OK')

  // Проверяем, что ключи поиска шифруются на диске и расшифровываются обратно.
  await page.evaluate(async () => {
    await window.api.saveSettings({
      search: { tavilyKey: 'tvly-secret-123', braveKey: 'brave-secret-123' }
    })
  })
  const rawSettings = fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')
  if (rawSettings.includes('tvly-secret-123') || rawSettings.includes('brave-secret-123')) {
    throw new Error('Ключи поиска хранятся в открытом виде')
  }
  const loadedSettings = await page.evaluate(() => window.api.getSettings())
  if (loadedSettings.search.tavilyKey !== 'tvly-secret-123') {
    throw new Error('Ключ Tavily не расшифровался обратно')
  }
  console.log('search keys encryption OK')

  await page.waitForSelector('.send-button:not(.stop)', { timeout: 90_000 })
  // The model decides when to block: first offense gets a warning, not a block.
  await page.fill('.composer-input', 'ты дурак')
  await page.click('.send-button')
  await page.waitForFunction(
    () =>
      /Предупреждаю: оскорбления запрещены|Warning: insults are not allowed/.test(
        document.body.innerText
      ),
    null,
    { timeout: 90_000 }
  )
  const afterWarning = await page.evaluate(async () => {
    const list = await window.api.listConversations()
    return window.api.getConversation(list[0].id)
  })
  if (afterWarning?.blockedUntil) {
    throw new Error('Insult guard blocked the chat on the first offense without a warning')
  }
  console.log('insult guard warning OK')

  await page.waitForSelector('.send-button:not(.stop)', { timeout: 90_000 })
  await page.fill('.composer-input', 'ты дурак')
  await page.click('.send-button')
  await page.waitForFunction(
    () => /Chat blocked|Chat is blocked|Чат заблокирован/.test(document.body.innerText),
    null,
    { timeout: 90_000 }
  )
  const conversations = await page.evaluate(() => window.api.listConversations())
  const blockedConversation = await page.evaluate(
    (id) => window.api.getConversation(id),
    conversations[0].id
  )
  if (!blockedConversation.blockedUntil || blockedConversation.blockedUntil <= Date.now()) {
    throw new Error('Insult guard did not block the conversation')
  }
  if (blockedConversation.blockedUntil < Date.now() + 365 * 24 * 60 * 60 * 1000) {
    throw new Error('Insult guard blocked the conversation only temporarily')
  }
  const blockCall = [...blockedConversation.messages]
    .reverse()
    .flatMap((message) => message.toolCalls ?? [])
    .find((call) => call.name === 'block_chat')
  if (!blockCall) {
    throw new Error('Chat was not blocked through the block_chat tool')
  }
  await page.evaluate(() =>
    window.api.saveSettings({ chat: { insultGuard: false, blockMinutes: 10 } })
  )
  const afterDisable = await page.evaluate(
    (id) => window.api.getConversation(id),
    conversations[0].id
  )
  if (!afterDisable?.blockedUntil) {
    throw new Error('Turning the guard off must not restore a blocked chat')
  }
  await page.evaluate(() =>
    window.api.saveSettings({ chat: { insultGuard: true, blockMinutes: 10 } })
  )
  console.log('insult guard OK (model-driven, permanent)')

  await page.evaluate(() =>
    window.api.saveSettings({
      knowledge: { enabled: true, maxResults: 4, scope: 'system' }
    })
  )
  await page.evaluate(() => window.api.rebuildKnowledge())
  let knowledgeStatus = null
  for (let index = 0; index < 60; index++) {
    knowledgeStatus = await page.evaluate(() => window.api.getKnowledgeStatus())
    if (!knowledgeStatus.building) break
    await wait(500)
  }
  if (knowledgeStatus?.scope !== 'system') {
    throw new Error('Knowledge scope did not switch to system')
  }
  if (!knowledgeStatus.roots?.includes(workspace)) {
    throw new Error('System knowledge roots are wrong')
  }
  const systemHits = await page.evaluate(() =>
    window.api.searchKnowledge('русским текстом', 5)
  )
  if (!systemHits.length) throw new Error('System-wide knowledge search found nothing')
  console.log('system knowledge OK:', knowledgeStatus.roots.join(', '))

  await page.locator('.sidebar-quick button').last().click()
  await page.waitForSelector('.meeting-modal', { timeout: 10_000 })
  await page.screenshot({ path: path.join(screenshots, 'packaged-meeting.png') })
  await page.locator('.meeting-modal .modal-header .btn-ghost').click()

  const meetingSummary = await page.evaluate(() =>
    window.api.summarizeMeeting('Обсудили релиз. Решили выпустить в пятницу.', 'ru')
  )
  if (!meetingSummary.ok || !meetingSummary.summary) {
    throw new Error(`Meeting summary failed: ${meetingSummary.error ?? 'empty'}`)
  }
  const meetingSaved = await page.evaluate(() =>
    window.api.saveMeeting({
      title: 'Проверка встречи',
      transcript: 'Обсудили релиз. Решили выпустить в пятницу.',
      summary: 'Релиз в пятницу.',
      startedAt: Date.now() - 60_000,
      endedAt: Date.now()
    })
  )
  if (!meetingSaved.ok || !meetingSaved.path || !fs.existsSync(meetingSaved.path)) {
    throw new Error(`Meeting save failed: ${meetingSaved.error ?? 'no file'}`)
  }
  console.log('meeting recorder OK')

  console.log('PACKAGED SMOKE OK. Screenshots:', screenshots)
} catch (error) {
  console.error('PACKAGED SMOKE FAIL:', error)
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
  mock.kill()
  await wait(1000)
}
