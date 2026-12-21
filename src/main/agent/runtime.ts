import type OpenAI from 'openai'
import { randomUUID, createHash } from 'node:crypto'
import fs from 'node:fs'
import { isInside } from '../paths'
import { conversationAttachmentsDir } from '../paths'
import {
  getConversation,
  appendMessage,
  isConversationBlocked,
  removeLastAssistant
} from '../store'
import { getSettings } from '../settings'
import { mcpManager } from '../mcp'
import { fsTools } from '../tools/fs'
import { searchWeb, webTools } from '../tools/web'
import { docTools } from '../tools/docs'
import { pdfTools } from '../tools/pdf'
import { manageTools } from '../tools/manage'
import { terminalTools } from '../tools/terminal'
import { moderationTools } from '../tools/moderation'
import { knowledgePrompt, knowledgeTools } from '../tools/knowledge'
import { searchKnowledge } from '../rag'
import { estimateTokens } from '../../shared/models'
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
import { computerTools } from '../tools/computer'
import { browserTools } from '../tools/browser'
import { buildSystemPrompt } from './system-prompt'
import { extractDsmlToolCalls, safeStreamingPrefix } from './dsml'
import { describeError } from './errors'
import { insultBlockMessage } from '../moderation'
import { createProviderClient, getModelInfo } from '../provider-client'
import type {
  AgentEvent,
  AttachmentRef,
  ChatMessage,
  ProviderSettings,
  SendMessagePayload,
  SendMessageResult,
  ToolCallView
} from '../../shared/types'

const MAX_STEPS = 20
const TOOL_RESULT_LIMIT = 60_000
const TOOL_TIMEOUT = 180_000

const builtinTools = new Map<string, ToolDefinition>(
  [
    ...fsTools,
    ...webTools,
    ...docTools,
    ...pdfTools,
    ...manageTools,
    ...knowledgeTools,
    ...terminalTools,
    ...computerTools,
    ...browserTools,
    ...moderationTools
  ].map(
    (tool) => [tool.name, tool]
  )
)

const activeRuns = new Map<string, AbortController>()
const historySummaryCache = new Map<string, string>()

function messageCost(message: ChatMessage): number {
  return (
    estimateTokens(message.content) +
    (message.attachments ?? []).reduce(
      (sum, attachment) => sum + estimateTokens(attachment.extractedText ?? ''),
      0
    )
  )
}

function selectHistory(
  messages: ChatMessage[],
  budgetTokens: number
): { selected: ChatMessage[]; omitted: ChatMessage[]; trimmed: boolean } {
  const selected: ChatMessage[] = []
  let used = 0
  let trimmed = false
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.role === 'assistant' && !message.content.trim()) continue
    const cost = messageCost(message)
    if (selected.length >= 2 && used + cost > budgetTokens) {
      trimmed = true
      break
    }
    selected.unshift(message)
    used += cost
  }
  const firstSelectedIndex = selected.length
    ? messages.findIndex((message) => message.id === selected[0].id)
    : messages.length
  const omitted = messages
    .slice(0, Math.max(0, firstSelectedIndex))
    .filter(
      (message) =>
        message.content.trim() ||
        (message.attachments ?? []).some((attachment) => attachment.extractedText?.trim())
    )
  return { selected, omitted, trimmed }
}

async function summarizeOmittedHistory(
  client: OpenAI,
  provider: ProviderSettings,
  omitted: ChatMessage[],
  locale: 'ru' | 'en',
  signal: AbortSignal
): Promise<string> {
  const transcript = omitted
    .slice(-40)
    .map((message) => {
      const role = message.role === 'user' ? (locale === 'en' ? 'User' : 'Пользователь') : locale === 'en' ? 'Assistant' : 'Ассистент'
      return `${role}: ${message.content.trim().slice(0, 1200)}`
    })
    .filter((line) => !line.endsWith(': '))
    .join('\n\n')
    .slice(-14_000)
  if (!transcript.trim()) return ''

  const cacheKey = createHash('sha1')
    .update(`${provider.presetId}|${provider.model}|${omitted.map((message) => message.id).join(',')}`)
    .digest('hex')
  const cached = historySummaryCache.get(cacheKey)
  if (cached) return cached

  const instruction =
    locale === 'en'
      ? 'You compress older chat history for another model. Keep important facts, names, numbers, dates, links, decisions, user preferences and unfinished tasks. Do not invent anything. Write a compact summary up to 300 words.'
      : 'Ты сжимаешь старую историю диалога для другой модели. Сохрани важные факты, имена, числа, даты, ссылки, решения, предпочтения пользователя и незавершённые задачи. Ничего не выдумывай. Напиши компактное резюме до 300 слов.'

  const stream = await createStream(
    client,
    {
      model: provider.model,
      messages: [
        { role: 'system', content: instruction },
        { role: 'user', content: transcript }
      ],
      temperature: 0.2,
      stream: true
    },
    signal
  )
  let summary = ''
  for await (const chunk of stream) {
    if (signal.aborted) throw new Error('__aborted__')
    const delta = chunk?.choices?.[0]?.delta
    if (typeof delta?.content === 'string' && delta.content) summary += delta.content
  }
  summary = summary.trim()
  if (summary) {
    historySummaryCache.set(cacheKey, summary)
    if (historySummaryCache.size > 40) {
      const oldest = historySummaryCache.keys().next().value
      if (oldest) historySummaryCache.delete(oldest)
    }
  }
  return summary
}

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

function contentTokens(content: unknown): number {
  if (typeof content === 'string') return estimateTokens(content)
  if (Array.isArray(content)) {
    let total = 0
    for (const part of content) {
      if (part?.type === 'text') total += estimateTokens(part.text)
      else if (part?.type === 'image_url') total += 1000
      else total += estimateTokens(part)
    }
    return total
  }
  return content ? estimateTokens(content) : 0
}

function messageTokens(message: Record<string, unknown>): number {
  let total = 4
  total += contentTokens(message.content)
  if (message.tool_calls) total += estimateTokens(message.tool_calls)
  if (typeof message.name === 'string') total += estimateTokens(message.name)
  return total
}

export function estimateMessagesTokens(messages: Array<Record<string, unknown>>): number {
  return messages.reduce((sum, message) => sum + messageTokens(message), 0)
}

function groupMessages(messages: Array<Record<string, unknown>>): Array<Array<Record<string, unknown>>> {
  const groups: Array<Array<Record<string, unknown>>> = []
  let index = 0
  while (index < messages.length) {
    const message = messages[index]
    if (message.role === 'assistant' && Array.isArray(message.tool_calls) && message.tool_calls.length) {
      let end = index + 1
      while (end < messages.length && messages[end].role === 'tool') end++
      groups.push(messages.slice(index, end))
      index = end
      continue
    }
    groups.push([message])
    index++
  }
  return groups
}

function groupTokens(group: Array<Record<string, unknown>>): number {
  return group.reduce((sum, message) => sum + messageTokens(message), 0)
}

/**
 * Keep the system prompt and the newest conversation turns inside the model
 * window. Assistant tool calls always travel together with their tool results.
 */
export function fitMessages(
  messages: Array<Record<string, unknown>>,
  budgetTokens: number
): Array<Record<string, unknown>> {
  const groups = groupMessages(messages)
  const systemGroups = groups.filter((group) => group[0]?.role === 'system')
  const otherGroups = groups.filter((group) => group[0]?.role !== 'system')

  let used = systemGroups.reduce((sum, group) => sum + groupTokens(group), 0)
  const kept: Array<Array<Record<string, unknown>>> = []
  for (let index = otherGroups.length - 1; index >= 0; index--) {
    const group = otherGroups[index]
    const cost = groupTokens(group)
    if (kept.length && used + cost > budgetTokens) break
    kept.unshift(group)
    used += cost
  }

  const trimmed = kept.length < otherGroups.length
  const note: Record<string, unknown> = {
    role: 'system',
    content:
      '[Earlier messages were omitted to fit the model context window. Continue from the messages below.]'
  }
  const result: Array<Record<string, unknown>> = [
    ...systemGroups.flat(),
    ...(trimmed ? [note] : []),
    ...kept.flat()
  ]

  // A single message (a long attachment or tool result) can still exceed the
  // budget. Shrink the largest non-system payload until it fits.
  let guard = 0
  while (estimateMessagesTokens(result) > budgetTokens && guard++ < 32) {
    let target: Record<string, unknown> | null = null
    let targetTokens = 0
    for (const message of result) {
      if (message.role === 'system') continue
      const tokens = messageTokens(message)
      if (tokens > targetTokens) {
        target = message
        targetTokens = tokens
      }
    }
    if (!target || targetTokens < 80) break

    if (Array.isArray(target.tool_calls)) {
      const call = [...target.tool_calls]
        .reverse()
        .find(
          (item: any) =>
            typeof item?.function?.arguments === 'string' &&
            item.function.arguments.length > 200
        )
      if (call) {
        const args = String(call.function.arguments)
        call.function.arguments = `${args.slice(0, Math.floor(args.length / 2))}…`
        continue
      }
    }

    if (typeof target.content === 'string' && target.content.length > 160) {
      const keep = Math.max(160, Math.floor(target.content.length / 2))
      target.content = `${target.content.slice(0, keep).trimEnd()}\n[…обрезано]`
      continue
    }
    if (Array.isArray(target.content)) {
      const part = [...target.content]
        .reverse()
        .find((item: any) => item?.type === 'text' && String(item.text ?? '').length > 160)
      if (part) {
        part.text = String(part.text).slice(0, Math.floor(String(part.text).length / 2)) + '…'
        continue
      }
    }
    break
  }

  return result
}

async function buildHistory(
  messages: ChatMessage[],
  currentUserMessageId: string,
  budgetTokens: number,
  options: { trimNotice?: boolean } = {}
): Promise<Array<Record<string, unknown>>> {
  const { selected, trimmed } = selectHistory(messages, budgetTokens)

  const result: Array<Record<string, unknown>> = []
  if (trimmed && options.trimNotice !== false) {
    result.push({
      role: 'system',
      content:
        '[Earlier messages in this conversation were trimmed to fit the context window.]'
    })
  }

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
  const settings = getSettings()
  const terminalEnabled = settings.terminal.enabled
  const computerEnabled = settings.computer.enabled
  const guardEnabled = settings.chat.insultGuard
  for (const tool of builtinTools.values()) {
    if (tool.name === 'run_command' && !terminalEnabled) continue
    if ((tool.name.startsWith('computer_') || tool.name.startsWith('browser_')) && !computerEnabled) {
      continue
    }
    if (tool.name === 'block_chat' && !guardEnabled) continue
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
  const runId = randomUUID()

  let finalText = ''
  let reasoningText = ''
  let gotFinalAnswer = false
  let suppressSeparator = false
  const allCalls: ToolCallView[] = []
  let assistantSaved = false
  let blockedDuringRun = false

  const saveAssistant = (extra: Partial<ChatMessage>): ChatMessage | null => {
    if (assistantSaved) return null
    assistantSaved = true
    const message: ChatMessage = {
      id: randomUUID(),
      role: 'assistant',
      content: finalText.trim(),
      createdAt: Date.now(),
      reasoning: reasoningText.trim() ? reasoningText.trim() : undefined,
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

    const hasCredentials =
      provider.authMethod === 'oauth'
        ? Boolean(provider.oauth?.accessToken)
        : Boolean(provider.apiKey)
    if (!hasCredentials && !/localhost|127\.0\.0\.1/.test(provider.baseUrl)) {
      throw new Error(
        'Не настроен ключ API. Откройте «Настройки» и вставьте ключ провайдера — после этого можно общаться.'
      )
    }
    if (!provider.model) {
      throw new Error('Не выбрана модель. Откройте «Настройки» и укажите модель.')
    }

    const client = await createProviderClient(provider)
    const tools = toolsForModel()
    const modelInfo = getModelInfo(provider)
    const systemPromptText = buildSystemPrompt(
      workspace,
      locale,
      research,
      settings.chat.insultGuard,
      settings.computer.enabled
    )
    const toolTokens = tools.length ? estimateTokens(JSON.stringify(tools)) : 0
    const outputReserve = Math.max(
      2048,
      Math.min(modelInfo.maxOutput ?? 8192, 16_384)
    )
    const inputBudget = Math.max(
      6000,
      modelInfo.contextWindow - toolTokens - outputReserve - 1024
    )

    let ragText = ''
    if (settings.knowledge.enabled && text.trim().length >= 4) {
      emit({ type: 'status', text: translate(locale, 'Ищу в файлах…') })
      try {
        const hits = await searchKnowledge(
          text.trim().slice(0, 4000),
          settings.knowledge.maxResults
        )
        if (hits.length) {
          ragText = knowledgePrompt(hits, locale)
        }
      } catch {
        // The index is optional; chat must continue even if it is unavailable.
      }
    }

    const historyBudget = Math.max(
      2500,
      inputBudget - estimateTokens(systemPromptText) - estimateTokens(ragText) - 600
    )
    let historyMessages = conversation.messages
    let summaryText = ''
    if (settings.chat.contextStrategy === 'summary') {
      const split = selectHistory(conversation.messages, Math.max(1800, historyBudget - 650))
      if (split.omitted.length) {
        emit({ type: 'status', text: translate(locale, 'Сжимаю историю…') })
        try {
          summaryText = await summarizeOmittedHistory(
            client,
            provider,
            split.omitted,
            locale,
            signal
          )
          if (summaryText) historyMessages = split.selected
        } catch (error) {
          if (signal.aborted) throw error
          // Summary is best-effort; fall back to the normal trim behavior.
          summaryText = ''
        }
      }
    }
    const history = await buildHistory(historyMessages, userMessage.id, historyBudget, {
      trimNotice: settings.chat.contextStrategy !== 'summary' || !summaryText
    })
    const messages: Array<Record<string, unknown>> = [
      {
        role: 'system',
        content: systemPromptText
      },
      ...(ragText ? [{ role: 'system', content: ragText }] : []),
      ...(summaryText
        ? [
            {
              role: 'system',
              content:
                locale === 'en'
                  ? `[Summary of the earlier conversation]\n${summaryText}`
                  : `[Краткое содержание предыдущей беседы]\n${summaryText}`
            }
          ]
        : []),
      ...history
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

    const ctx: ToolContext = {
      workspace,
      conversationId,
      runId,
      attachmentsDir: conversationAttachmentsDir(conversationId),
      signal,
      locale
    }

    emit({ type: 'status', text: translate(locale, 'Думаю…') })

    for (let step = 0; step < MAX_STEPS; step++) {
      if (signal.aborted) throw new Error('__aborted__')
      emit({ type: 'step', index: step })

      const fitted = fitMessages(messages, inputBudget)
      messages.splice(0, messages.length, ...fitted)
      emit({
        type: 'context',
        usedTokens: estimateMessagesTokens(messages) + toolTokens,
        limitTokens: modelInfo.contextWindow
      })

      const params: Record<string, unknown> = {
        model: provider.model,
        messages,
        temperature: provider.temperature,
        stream: true
      }
      // On the last allowed step the model must answer instead of calling tools again.
      if (tools.length && step < MAX_STEPS - 1) {
        params.tools = tools
        params.tool_choice = 'auto'
      }

      const stream = await createStream(client, params, signal)

      let stepText = ''
      let stepHasText = false
      let streamBuffer = ''
      let rawStepContent = ''
      let dsmlStarted = false
      const toolCallMap = new Map<
        number,
        { id: string; name: string; arguments: string }
      >()

      const appendStepText = (chunk: string): void => {
        if (!chunk) return
        if (!stepHasText && finalText.trim() && !suppressSeparator) {
          emit({ type: 'text-delta', text: '\n\n' })
          finalText += '\n\n'
        }
        suppressSeparator = false
        stepHasText = true
        stepText += chunk
        finalText += chunk
        emit({ type: 'text-delta', text: chunk })
      }

      let finishReason = ''
      for await (const chunk of stream) {
        if (signal.aborted) throw new Error('__aborted__')
        const choice = chunk?.choices?.[0]
        if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
          finishReason = choice.finish_reason
        }
        const delta = choice?.delta
        if (!delta) continue

        const reasoning = delta.reasoning_content ?? delta.reasoning
        if (typeof reasoning === 'string' && reasoning) {
          reasoningText += reasoning
          emit({ type: 'reasoning-delta', text: reasoning })
        }

        if (typeof delta.content === 'string' && delta.content) {
          rawStepContent += delta.content
          if (!dsmlStarted) {
            streamBuffer += delta.content
            const safe = safeStreamingPrefix(streamBuffer)
            if (safe < streamBuffer.length) {
              const head = streamBuffer.slice(0, safe)
              streamBuffer = streamBuffer.slice(safe)
              appendStepText(head)
              if (/^<\s*(?:[|｜]\s*)?DSML/i.test(streamBuffer)) {
                dsmlStarted = true
              }
            } else {
              appendStepText(streamBuffer)
              streamBuffer = ''
            }
          }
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

      if (!dsmlStarted && streamBuffer) {
        appendStepText(streamBuffer)
        streamBuffer = ''
      }

      // Some gateways pass DeepSeek tool calls as DSML text in the content.
      const parsedDsml = extractDsmlToolCalls(rawStepContent)
      if (parsedDsml.cleanText.length > stepText.length && parsedDsml.cleanText.startsWith(stepText)) {
        appendStepText(parsedDsml.cleanText.slice(stepText.length))
      }
      if (parsedDsml.calls.length || parsedDsml.cleanText !== stepText) {
        stepText = parsedDsml.cleanText
      }

      const calls = [
        ...[...toolCallMap.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, value]) => value)
          .filter((value) => value.name),
        ...parsedDsml.calls.map((call) => ({
          id: '',
          name: call.name,
          arguments: call.arguments
        }))
      ]

      if (!calls.length) {
        if (finishReason === 'length' && stepText.trim() && step < MAX_STEPS - 1) {
          messages.push({ role: 'assistant', content: stepText })
          messages.push({
            role: 'system',
            content:
              locale === 'en'
                ? 'Your previous answer was cut off by the output limit. Continue from exactly where you stopped. Do not repeat earlier text and do not call tools.'
                : 'Предыдущий ответ был обрезан лимитом вывода. Продолжи с того места, где остановился. Не повторяй уже написанное и не вызывай инструменты.'
          })
          suppressSeparator = true
          emit({ type: 'status', text: translate(locale, 'Продолжаю ответ…') })
          continue
        }
        gotFinalAnswer = Boolean(stepText.trim())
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

        if (isConversationBlocked(conversationId)) {
          blockedDuringRun = true
          break
        }
      }

      if (blockedDuringRun) break

      emit({ type: 'status', text: translate(locale, 'Думаю над результатом…') })
    }

    if (blockedDuringRun) {
      const blockedText = insultBlockMessage(locale)
      const message = saveAssistant({ error: blockedText })
      emit({ type: 'blocked', until: Number.MAX_SAFE_INTEGER, message: blockedText })
      const conv = getConversation(conversationId)
      if (message && conv) {
        emit({
          type: 'done',
          message,
          conversation: {
            id: conv.id,
            title: conv.title,
            createdAt: conv.createdAt,
            updatedAt: conv.updatedAt,
            messageCount: conv.messages.length,
            pinned: conv.pinned,
            blockedUntil: conv.blockedUntil
          }
        })
      } else {
        emit({ type: 'error', message: blockedText })
      }
      return
    }

    // Some models finish after a tool call without a final answer, or hit the
    // step limit in the middle of a complex task. Ask once more with tools
    // disabled, then append the tool results if the model stays silent.
    if (!gotFinalAnswer) {
      emit({ type: 'status', text: translate(locale, 'Формулирую ответ…') })
      const hadPreamble = Boolean(finalText.trim())
      let finalAdded = false
      try {
        messages.push({
          role: 'system',
          content:
            locale === 'en'
              ? 'Give the final answer now. Do not call any tools. Use the results above and answer the user directly, completely and in the user language.'
              : 'Дай итоговый ответ сейчас. Не вызывай инструменты. Используй результаты выше и ответь пользователю напрямую, полностью и на языке пользователя.'
        })
        const fitted = fitMessages(messages, inputBudget)
        const finalStream = await createStream(
          client,
          {
            model: provider.model,
            messages: fitted,
            temperature: provider.temperature,
            stream: true
          },
          signal
        )
        for await (const chunk of finalStream) {
          if (signal.aborted) throw new Error('__aborted__')
          const choice = chunk?.choices?.[0]
          const delta = choice?.delta
          const reasoning = delta?.reasoning_content ?? delta?.reasoning
          if (typeof reasoning === 'string' && reasoning) {
            reasoningText += reasoning
            emit({ type: 'reasoning-delta', text: reasoning })
          }
          if (typeof delta?.content === 'string' && delta.content) {
            if (!finalAdded && hadPreamble) {
              finalText += '\n\n'
              emit({ type: 'text-delta', text: '\n\n' })
            }
            finalAdded = true
            finalText += delta.content
            emit({ type: 'text-delta', text: delta.content })
          }
        }
      } catch (error) {
        if (signal.aborted) throw error
        // Fall through to the tool-result fallback below.
      }

      if (!finalAdded) {
        const lastDone = [...allCalls]
          .reverse()
          .find((call) => call.status === 'done' && call.summary?.trim())
        const tail = lastDone?.summary?.trim()
          ? `${translate(locale, 'Вот что удалось получить:')}\n\n${lastDone.summary
              .trim()
              .slice(0, 6000)}`
          : translate(
              locale,
              'Модель не вернула итоговый ответ. Попробуйте повторить запрос или выбрать другую модель.'
            )
        const prefix = finalText.trim() ? '\n\n' : ''
        finalText += prefix + tail
        emit({ type: 'text-delta', text: prefix + tail })
      }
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
              pinned: conv.pinned,
              blockedUntil: conv.blockedUntil
            }
          : {
              id: conversationId,
              title: translate(locale, 'Беседа'),
              createdAt: Date.now(),
              updatedAt: Date.now(),
              messageCount: 0,
              pinned: false,
              blockedUntil: undefined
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
                pinned: conv.pinned,
                blockedUntil: conv.blockedUntil
              }
            : {
                id: conversationId,
                title: translate(locale, 'Беседа'),
                createdAt: Date.now(),
                updatedAt: Date.now(),
                messageCount: 0,
                pinned: false,
                blockedUntil: undefined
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
    const blockedUntil = isConversationBlocked(payload.conversationId)
    if (blockedUntil) {
      return { ok: false, error: insultBlockMessage(locale) }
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
  const blockedUntil = isConversationBlocked(conversationId)
  if (blockedUntil) {
    return { ok: false, error: insultBlockMessage(locale) }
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
