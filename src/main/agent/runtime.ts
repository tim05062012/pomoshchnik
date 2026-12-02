import type OpenAI from 'openai'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { isInside } from '../paths'
import { conversationAttachmentsDir } from '../paths'
import {
  getConversation,
  appendMessage,
  removeLastAssistant
} from '../store'
import { getSettings } from '../settings'
import { mcpManager } from '../mcp'
import { fsTools } from '../tools/fs'
import { searchWeb, webTools } from '../tools/web'
import { docTools } from '../tools/docs'
import { pdfTools } from '../tools/pdf'
import { manageTools } from '../tools/manage'
import { pluginManager } from '../plugins/manager'
import { localizeToolSummary, translate } from '../../shared/i18n'
import {
  extractAttachment,
  imageDataUrl,
  renderPdfPages,
  formatBytes
} from '../tools/extract'
import { makeCallView } from '../tools/types'
import type { ToolDefinition, ToolContext, ToolOutcome } from '../tools/types'
import { buildSystemPrompt } from './system-prompt'
import { describeError } from './errors'
import { createProviderClient } from '../provider-client'
import type {
  AgentEvent,
  AttachmentRef,
  ChatMessage,
  SendMessagePayload,
  SendMessageResult,
  ToolCallView
} from '../../shared/types'

const MAX_STEPS = 12
const HISTORY_CHAR_BUDGET = 90_000
const TOOL_RESULT_LIMIT = 60_000
const TOOL_TIMEOUT = 180_000

const builtinTools = new Map<string, ToolDefinition>(
  [...fsTools, ...webTools, ...docTools, ...pdfTools, ...manageTools].map((tool) => [
    tool.name,
    tool
  ])
)

const activeRuns = new Map<string, AbortController>()

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function labelFor(
  name: string,
  args: Record<string, unknown>,
  locale: 'ru' | 'en'
): string {
  const definition = builtinTools.get(name)
  if (definition) {
    try {
      return definition.label(args, locale)
    } catch {
      return definition.name
    }
  }
  const pluginLabel = pluginManager.labelFor(name, locale)
  if (pluginLabel) return pluginLabel
  const mcpTool = mcpManager.listTools().find((tool) => tool.exposedName === name)
  if (mcpTool) {
    return locale === 'en'
      ? `MCP: ${mcpTool.serverName}: ${mcpTool.originalName}`
      : `MCP «${mcpTool.serverName}»: ${mcpTool.originalName}`
  }
  return name
}

async function buildHistory(
  messages: ChatMessage[],
  currentUserMessageId: string
): Promise<Array<Record<string, unknown>>> {
  const selected: ChatMessage[] = []
  let used = 0
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.role === 'assistant' && !message.content.trim()) continue
    const cost =
      message.content.length +
      (message.attachments ?? []).reduce((sum, a) => sum + (a.extractedText?.length ?? 0), 0)
    if (selected.length >= 2 && used + cost > HISTORY_CHAR_BUDGET) break
    selected.unshift(message)
    used += Math.min(cost, HISTORY_CHAR_BUDGET)
  }

  const result: Array<Record<string, unknown>> = []

  for (const message of selected) {
    if (message.role === 'assistant') {
      if (message.content.trim()) {
        result.push({ role: 'assistant', content: message.content })
      }
      continue
    }

    const isCurrent = message.id === currentUserMessageId
    const textParts: string[] = []
    if (message.content.trim()) textParts.push(message.content.trim())

    const imageParts: Array<{ type: 'image_url'; image_url: { url: string } }> = []
    let attachmentBudget = isCurrent ? 60_000 : 20_000

    for (const attachment of message.attachments ?? []) {
      if (attachment.kind === 'image') {
        if (isCurrent && imageParts.length < 4) {
          const dataUrl = imageDataUrl(attachment.path)
          if (dataUrl) {
            imageParts.push({ type: 'image_url', image_url: { url: dataUrl } })
            continue
          }
        }
        textParts.push(`[Прикреплено изображение: ${attachment.name}]`)
        continue
      }

      if (attachment.error) {
        textParts.push(
          `[Прикреплён файл «${attachment.name}», но прочитать его не удалось: ${attachment.error}]`
        )
        continue
      }

      // Скан PDF без текстового слоя: рендерим страницы и передаём их vision-модели.
      if (
        isCurrent &&
        attachment.kind === 'pdf' &&
        (attachment.extractedText ?? '').length < 300 &&
        imageParts.length < 4
      ) {
        const pages = await renderPdfPages(attachment.path, 2)
        for (const page of pages) {
          if (imageParts.length >= 4) break
          imageParts.push({ type: 'image_url', image_url: { url: page } })
        }
        if (pages.length) {
          textParts.push(
            `[PDF «${attachment.name}»: ${pages.length} страниц переданы как изображения для распознавания]`
          )
        }
      }

      const text = (attachment.extractedText ?? '').slice(
        0,
        isCurrent ? 60_000 : Math.min(attachmentBudget, 12_000)
      )
      if (!text) {
        textParts.push(`[Прикреплён файл «${attachment.name}», текст не извлечён]`)
        continue
      }
      const clipped = text.slice(0, Math.max(attachmentBudget, 2000))
      attachmentBudget -= clipped.length
      textParts.push(
        `--- Файл «${attachment.name}» (${attachment.kind.toUpperCase()}, ${formatBytes(
          attachment.size
        )}) ---\n${clipped}${attachment.truncated ? '\n[…файл показан не полностью]' : ''}\n--- Конец файла «${attachment.name}» ---`
      )
      if (attachmentBudget <= 0) break
    }

    if (imageParts.length) {
      result.push({
        role: 'user',
        content: [
          ...(textParts.length ? [{ type: 'text', text: textParts.join('\n\n') }] : []),
          ...imageParts
        ]
      })
    } else {
      result.push({ role: 'user', content: textParts.join('\n\n') || ' ' })
    }
  }

  return result
}

function toolsForModel(): Array<Record<string, unknown>> {
  const tools: Array<Record<string, unknown>> = []
  for (const tool of builtinTools.values()) {
    tools.push({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters
      }
    })
  }
  for (const binding of mcpManager.listTools()) {
    tools.push({
      type: 'function',
      function: {
        name: binding.exposedName,
        description: `[MCP: ${binding.serverName}] ${binding.description}`.slice(0, 1500),
        parameters: binding.inputSchema
      }
    })
  }
  for (const binding of pluginManager.listTools()) {
    tools.push({
      type: 'function',
      function: {
        name: binding.exposedName,
        description: binding.description.slice(0, 1500),
        parameters: binding.inputSchema
      }
    })
  }
  return tools
}

async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<ToolOutcome> {
  const definition = builtinTools.get(name)
  if (definition) {
    return withTimeout(
      definition.run(args, ctx),
      TOOL_TIMEOUT,
      `Инструмент «${name}» не успел выполнить задачу за ${TOOL_TIMEOUT / 1000} секунд`
    )
  }
  if (mcpManager.hasTool(name)) {
    const result = await withTimeout(
      mcpManager.callTool(name, args),
      TOOL_TIMEOUT,
      `MCP-инструмент «${name}» не ответил вовремя`
    )
    return { ok: result.ok, summary: result.text, files: result.files }
  }
  if (pluginManager.hasTool(name)) {
    const result = await withTimeout(
      pluginManager.callTool(name, args),
      TOOL_TIMEOUT,
      `Плагин «${name}» не ответил вовремя`
    )
    return { ok: result.ok, summary: result.text }
  }
  return { ok: false, summary: `Инструмент «${name}» недоступен.` }
}

async function prepareAttachments(
  conversationId: string,
  attachments: AttachmentRef[],
  emit: (event: AgentEvent) => void,
  signal: AbortSignal,
  locale: 'ru' | 'en'
): Promise<AttachmentRef[]> {
  const dir = conversationAttachmentsDir(conversationId)
  const prepared: AttachmentRef[] = []

  for (const attachment of attachments.slice(0, 10)) {
    if (signal.aborted) break
    if (!attachment.path || !isInside(dir, attachment.path) || !fs.existsSync(attachment.path)) {
      prepared.push({ ...attachment, error: 'Файл не найден во вложениях беседы' })
      continue
    }
    emit({
      type: 'status',
      text: translate(locale, 'Читаю «{name}»…', { name: attachment.name })
    })
    const extracted = await extractAttachment(attachment)
    prepared.push(extracted)
  }

  return prepared
}

async function createStream(
  client: OpenAI,
  params: Record<string, unknown>,
  signal: AbortSignal
): Promise<AsyncIterable<any>> {
  try {
    return (await client.chat.completions.create(params as any, {
      signal
    })) as unknown as AsyncIterable<any>
  } catch (error) {
    const message = String((error as any)?.message ?? '')
    if ((error as any)?.status === 400 && /temperature/i.test(message)) {
      const retry = { ...params }
      delete retry.temperature
      return (await client.chat.completions.create(retry as any, {
        signal
      })) as unknown as AsyncIterable<any>
    }
    throw error
  }
}

async function runAgent(
  payload: SendMessagePayload,
  emit: (event: AgentEvent) => void,
  controller: AbortController,
  options: { existingUserId?: string; research?: boolean } = {}
): Promise<void> {
  const { conversationId, text } = payload
  const signal = controller.signal
  const settings = getSettings()
  const provider = settings.provider
  const workspace = settings.workspace
  const locale = settings.ui.locale
  const research = Boolean(options.research ?? payload.research)

  let finalText = ''
  const allCalls: ToolCallView[] = []
  let assistantSaved = false

  const saveAssistant = (extra: Partial<ChatMessage>): ChatMessage | null => {
    if (assistantSaved) return null
    assistantSaved = true
    const message: ChatMessage = {
      id: randomUUID(),
      role: 'assistant',
      content: finalText.trim(),
      createdAt: Date.now(),
      toolCalls: allCalls.length ? allCalls : undefined,
      ...extra
    }
    const saved = appendMessage(conversationId, message)
    return saved?.message ?? null
  }

  try {
    emit({ type: 'start' })
    let userMessage: ChatMessage
    let preparedAttachments: AttachmentRef[] = []

    if (options.existingUserId) {
      const existingConversation = getConversation(conversationId)
      const existing = existingConversation?.messages.find(
        (message) => message.id === options.existingUserId
      )
      if (!existing) throw new Error('Беседа не найдена')
      userMessage = existing
      preparedAttachments = existing.attachments ?? []
    } else {
      emit({
        type: 'status',
        text: translate(locale, 'Читаю прикреплённые файлы…')
      })
      preparedAttachments = await prepareAttachments(
        conversationId,
        payload.attachments ?? [],
        emit,
        signal,
        locale
      )
      if (signal.aborted) throw new Error('__aborted__')
      userMessage = {
        id: randomUUID(),
        role: 'user',
        content: text.trim(),
        createdAt: Date.now(),
        attachments: preparedAttachments.length ? preparedAttachments : undefined,
        research: Boolean(payload.research)
      }
      const stored = appendMessage(conversationId, userMessage)
      if (!stored) throw new Error('Беседа не найдена. Создайте новый чат.')
    }

    const conversation = getConversation(conversationId)
    if (!conversation) throw new Error('Беседа не найдена')

    if (!provider.apiKey && !/localhost|127\.0\.0\.1/.test(provider.baseUrl)) {
      throw new Error(
        'Не настроен ключ API. Откройте «Настройки» и вставьте ключ провайдера — после этого можно общаться.'
      )
    }
    if (!provider.model) {
      throw new Error('Не выбрана модель. Откройте «Настройки» и укажите модель.')
    }

    const client = await createProviderClient(provider)

    const messages: Array<Record<string, unknown>> = [
      {
        role: 'system',
        content: buildSystemPrompt(workspace, locale, research)
      },
      ...(await buildHistory(conversation.messages, userMessage.id))
    ]

    if (research && text.trim()) {
      emit({ type: 'status', text: translate(locale, 'Ищу источники…') })
      try {
        const search = await searchWeb(text.trim(), 6, settings.search)
        const sources = search.results
          .map(
            (result, index) =>
              `${index + 1}. ${result.title}\n${result.url}\n${result.snippet ?? ''}`
          )
          .join('\n\n')
        messages.push({
          role: 'system',
          content:
            locale === 'en'
              ? `Preliminary search results (${search.engine}). Use them, open the most relevant links with open_url, verify facts and cite sources:\n\n${sources}`
              : `Предварительные результаты поиска (${search.engine}). Используй их, открой самые релевантные ссылки через open_url, проверь факты и укажи источники:\n\n${sources}`
        })
      } catch {
        // поиск не удался — модель попробует сама
      }
    }

    const tools = toolsForModel()
    const ctx: ToolContext = {
      workspace,
      conversationId,
      attachmentsDir: conversationAttachmentsDir(conversationId),
      signal,
      locale
    }

    emit({ type: 'status', text: translate(locale, 'Думаю…') })

    for (let step = 0; step < MAX_STEPS; step++) {
      if (signal.aborted) throw new Error('__aborted__')
      emit({ type: 'step', index: step })

      const params: Record<string, unknown> = {
        model: provider.model,
        messages,
        temperature: provider.temperature,
        stream: true
      }
      if (tools.length) {
        params.tools = tools
        params.tool_choice = 'auto'
      }

      const stream = await createStream(client, params, signal)

      let stepText = ''
      let stepHasText = false
      const toolCallMap = new Map<
        number,
        { id: string; name: string; arguments: string }
      >()

      for await (const chunk of stream) {
        if (signal.aborted) throw new Error('__aborted__')
        const choice = chunk?.choices?.[0]
        const delta = choice?.delta
        if (!delta) continue

        const reasoning = delta.reasoning_content ?? delta.reasoning
        if (typeof reasoning === 'string' && reasoning) {
          emit({ type: 'reasoning-delta', text: reasoning })
        }

        if (typeof delta.content === 'string' && delta.content) {
          if (!stepHasText && finalText.trim()) {
            emit({ type: 'text-delta', text: '\n\n' })
            finalText += '\n\n'
          }
          stepHasText = true
          stepText += delta.content
          finalText += delta.content
          emit({ type: 'text-delta', text: delta.content })
        }

        const rawCalls = Array.isArray(delta.tool_calls) ? delta.tool_calls : []
        for (let i = 0; i < rawCalls.length; i++) {
          const raw = rawCalls[i]
          const index = typeof raw.index === 'number' ? raw.index : i
          const entry = toolCallMap.get(index) ?? { id: '', name: '', arguments: '' }
          if (typeof raw.id === 'string' && raw.id) entry.id = raw.id
          if (typeof raw.function?.name === 'string' && raw.function.name) {
            entry.name = raw.function.name
          }
          if (typeof raw.function?.arguments === 'string') {
            entry.arguments += raw.function.arguments
          }
          toolCallMap.set(index, entry)
        }
      }

      const calls = [...toolCallMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, value]) => value)
        .filter((value) => value.name)

      if (!calls.length) {
        break
      }

      const normalized = calls.map((call) => ({
        ...call,
        id: call.id || randomUUID(),
        arguments: call.arguments || '{}'
      }))

      messages.push({
        role: 'assistant',
        content: stepText || null,
        tool_calls: normalized.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments }
        }))
      })

      for (const call of normalized) {
        if (signal.aborted) throw new Error('__aborted__')
        let args: Record<string, unknown> = {}
        let parseError: string | null = null
        try {
          const parsed = JSON.parse(call.arguments)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            args = parsed as Record<string, unknown>
          } else {
            parseError = 'Аргументы инструмента должны быть объектом JSON'
          }
        } catch {
          parseError = 'Не удалось разобрать аргументы инструмента как JSON'
        }

        const label = labelFor(call.name, args, locale)
        const view = makeCallView(call.id, call.name, label, args)
        emit({ type: 'tool-start', call: { ...view } })

        let outcome: ToolOutcome
        if (parseError) {
          outcome = { ok: false, summary: parseError }
        } else {
          try {
            outcome = await executeTool(call.name, args, ctx)
          } catch (error) {
            outcome = {
              ok: false,
              summary: `Ошибка инструмента: ${
                error instanceof Error ? error.message : String(error)
              }`
            }
          }
        }

        view.status = outcome.ok ? 'done' : 'error'
        const localizedSummary = localizeToolSummary(locale, outcome.summary)
        view.summary =
          localizedSummary.length > 6000
            ? localizedSummary.slice(0, 6000).trimEnd() + '…'
            : localizedSummary
        view.details = outcome.details
        view.files = outcome.files
        view.finishedAt = Date.now()
        allCalls.push(view)
        emit({ type: 'tool-end', call: { ...view } })

        const resultPayload = JSON.stringify({
          ok: outcome.ok,
          result: outcome.summary,
          files: outcome.files?.map((file) => ({ name: file.name, path: file.path }))
        })
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content:
            resultPayload.length > TOOL_RESULT_LIMIT
              ? resultPayload.slice(0, TOOL_RESULT_LIMIT) + '…[результат обрезан]'
              : resultPayload
        })
      }

      emit({ type: 'status', text: translate(locale, 'Думаю над результатом…') })
    }

    if (signal.aborted) throw new Error('__aborted__')

    const message = saveAssistant({})
    if (message) {
      const conv = getConversation(conversationId)
      emit({
        type: 'done',
        message,
        conversation: conv
          ? {
              id: conv.id,
              title: conv.title,
              createdAt: conv.createdAt,
              updatedAt: conv.updatedAt,
              messageCount: conv.messages.length,
              pinned: conv.pinned
            }
          : {
              id: conversationId,
              title: translate(locale, 'Беседа'),
              createdAt: Date.now(),
              updatedAt: Date.now(),
              messageCount: 0,
              pinned: false
            }
      })
    } else {
      emit({ type: 'error', message: translate(locale, 'Не удалось сохранить ответ') })
    }
  } catch (error) {
    const isAbort = signal.aborted || (error instanceof Error && error.message === '__aborted__')
    if (isAbort) {
      const message = saveAssistant({ aborted: true })
      emit({ type: 'aborted', message: message ?? undefined })
    } else {
      const friendly = describeError(error, locale)
      const message = saveAssistant({ error: friendly })
      emit({ type: 'error', message: friendly })
      if (message) {
        const conv = getConversation(conversationId)
        emit({
          type: 'done',
          message,
          conversation: conv
            ? {
                id: conv.id,
                title: conv.title,
                createdAt: conv.createdAt,
                updatedAt: conv.updatedAt,
                messageCount: conv.messages.length,
                pinned: conv.pinned
              }
            : {
                id: conversationId,
                title: translate(locale, 'Беседа'),
                createdAt: Date.now(),
                updatedAt: Date.now(),
                messageCount: 0,
                pinned: false
              }
        })
      }
    }
  } finally {
    activeRuns.delete(conversationId)
  }
}

export function startAgentRun(
  payload: SendMessagePayload,
  emit: (event: AgentEvent) => void
): SendMessageResult {
  const locale = getSettings().ui.locale
  try {
    const conversation = getConversation(payload.conversationId)
    if (!conversation) {
      return { ok: false, error: translate(locale, 'Беседа не найдена') }
    }
  } catch {
    return { ok: false, error: translate(locale, 'Беседа не найдена') }
  }

  if (activeRuns.has(payload.conversationId)) {
    return {
      ok: false,
      error: translate(locale, 'Помощник уже отвечает в этой беседе')
    }
  }

  const controller = new AbortController()
  activeRuns.set(payload.conversationId, controller)
  void runAgent(payload, emit, controller)
  return { ok: true }
}

export function startRegeneration(
  conversationId: string,
  emit: (event: AgentEvent) => void
): SendMessageResult {
  const locale = getSettings().ui.locale
  if (activeRuns.has(conversationId)) {
    return {
      ok: false,
      error: translate(locale, 'Помощник уже отвечает в этой беседе')
    }
  }
  const removed = removeLastAssistant(conversationId)
  if (!removed) return { ok: false, error: translate(locale, 'Беседа не найдена') }
  const lastUser = [...removed.conversation.messages]
    .reverse()
    .find((message) => message.role === 'user')
  if (!lastUser) {
    return { ok: false, error: translate(locale, 'Нет сообщения для повторной генерации') }
  }

  const controller = new AbortController()
  activeRuns.set(conversationId, controller)
  void runAgent(
    {
      conversationId,
      text: lastUser.content,
      attachments: lastUser.attachments ?? [],
      research: lastUser.research
    },
    emit,
    controller,
    { existingUserId: lastUser.id, research: lastUser.research }
  )
  return { ok: true }
}

export function abortAgentRun(conversationId: string): boolean {
  const controller = activeRuns.get(conversationId)
  if (!controller) return false
  controller.abort()
  return true
}

export function isRunActive(conversationId: string): boolean {
  return activeRuns.has(conversationId)
}
