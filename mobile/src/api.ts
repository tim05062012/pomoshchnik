import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { streamRequest } from './streamHttp'
import {
  loadAgentMemory,
  mobileTools,
  runMobileTool,
  toolLabel,
  type AgentConfirmRequest
} from './agentTools'

export type Role = 'user' | 'assistant'

export interface ImageAttachment {
  id: string
  kind: 'image'
  name: string
  mediaType: string
  dataUrl: string
}

export interface TextAttachment {
  id: string
  kind: 'text'
  name: string
  text: string
}

export type ChatAttachment = ImageAttachment | TextAttachment

export interface ChatMessage {
  id: string
  role: Role
  content: string
  createdAt: number
  error?: string
  attachments?: ChatAttachment[]
  /** Ordered reasoning and tool activity for the assistant answer. */
  trace?: AgentTraceEntry[]
}

export interface AgentTraceEntry {
  id: string
  kind: 'thought' | 'tool'
  /** Short category label: Мысль / Телефон / Файлы / Поиск. */
  label: string
  /** Reasoning text for thought entries. */
  text?: string
  /** Tool name for tool entries. */
  tool?: string
  /** Compact arguments preview for tool entries. */
  detail?: string
  /** Compact result preview for tool entries. */
  output?: string
  status: 'running' | 'done' | 'error'
  startedAt: number
  durationMs?: number
}

export type AgentTraceEvent =
  | { type: 'thought-start'; id: string; startedAt: number }
  | { type: 'thought-delta'; id: string; delta: string }
  | { type: 'thought-end'; id: string; durationMs?: number }
  | {
      type: 'tool-start'
      id: string
      tool: string
      label: string
      detail?: string
      startedAt: number
    }
  | {
      type: 'tool-end'
      id: string
      status: 'done' | 'error'
      durationMs?: number
      output?: string
    }

export interface ConversationMeta {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
  pinned?: boolean
  blockedUntil?: number
  folder?: string
  tags?: string[]
  archived?: boolean
}

export interface Conversation extends ConversationMeta {
  messages: ChatMessage[]
}

export interface ProviderProfile {
  baseUrl: string
  apiKey: string
  model: string
  oauthRefreshToken?: string
  oauthExpiresAt?: number
}

export interface Config {
  mode: 'standalone' | 'companion'
  presetId: string
  baseUrl: string
  apiKey: string
  model: string
  serverUrl: string
  token: string
  locale: 'ru' | 'en'
  syncServerUrl: string
  syncEmail: string
  syncPassword: string
  syncToken: string
  syncKdfSalt: string
  syncLastVersion: number
  mqttUrl: string
  mqttCode: string
  mqttDeviceId: string
  mqttDeviceName: string
  knownDevices: string[]
  lastDecisionAt: number
  mqttUpdatedAt: number
  deletedChats: Record<string, number>
  profiles: Record<string, ProviderProfile>
  oauthRefreshToken?: string
  oauthExpiresAt?: number
  systemPrompt: string
  temperature: number
  voiceUrl: string
  voiceKey: string
  voiceModel: string
  voiceLanguage: string
  voiceLocal: boolean
  ttsEnabled: boolean
  ttsRate: number
  knowledgeEnabled: boolean
  searchEnabled: boolean
  appLock: boolean
  backgroundSync: boolean
  insultGuard: boolean
  blockMinutes: number
}

export interface Preset {
  id: string
  name: string
  baseUrl: string
  models: string[]
  protocol?: 'openai' | 'anthropic'
}

export const PRESETS: Preset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: [
      'gpt-5.6',
      'gpt-5.6-mini',
      'gpt-5.2',
      'gpt-4.1',
      'gpt-4.1-mini',
      'gpt-4o-mini',
      'o4-mini'
    ]
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      'openai/gpt-5.6',
      'anthropic/claude-sonnet-4.5',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-chat-v3.1',
      'qwen/qwen3-coder',
      'x-ai/grok-4'
    ]
  },
  {
    id: 'opencode-go',
    name: 'OpenCode Go (subscription)',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    models: [
      'kimi-k3',
      'kimi-k3.1-pro',
      'glm-5.3-flash',
      'glm-5.4',
      'deepseek-v4.1-flash',
      'gpt-5.6-luna',
      'gpt-6-luna',
      'claude-haiku-5-5',
      'qwen3.8-max',
      'minimax-m4',
      'mimo-v2.6-pro',
      'grok-4.7'
    ]
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    models: [
      'gemini-3-pro-preview',
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite'
    ]
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-opus-4-5', 'claude-sonnet-4-5', 'claude-haiku-4-5'],
    protocol: 'anthropic'
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: [
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
      'qwen/qwen3-32b',
      'moonshotai/kimi-k2-instruct'
    ]
  },
  {
    id: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    models: [
      'mistral-large-latest',
      'mistral-medium-latest',
      'codestral-latest',
      'ministral-8b-latest'
    ]
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    models: ['grok-4', 'grok-4-fast', 'grok-3', 'grok-code-fast-1']
  },
  {
    id: 'qwen',
    name: 'Qwen / DashScope',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    models: ['qwen3-max', 'qwen3-coder-plus', 'qwen3.5-plus', 'qwen-plus', 'qwen-turbo']
  },
  {
    id: 'qwen-oauth',
    name: 'Qwen (sign-in)',
    baseUrl: 'https://portal.qwen.ai/v1',
    models: ['qwen3-coder-plus', 'qwen3.5-plus', 'qwen3-max', 'qwen3-coder-flash']
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'Qwen/Qwen3-235B-A22B-Instruct-2507',
      'deepseek-ai/DeepSeek-V3',
      'moonshotai/Kimi-K2-Instruct'
    ]
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    models: [
      'accounts/fireworks/models/llama-v3p3-70b-instruct',
      'accounts/fireworks/models/deepseek-v3',
      'accounts/fireworks/models/qwen3-235b-a22b'
    ]
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    models: ['llama-3.3-70b', 'qwen-3-32b', 'gpt-oss-120b']
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    baseUrl: 'https://api.perplexity.ai',
    models: ['sonar', 'sonar-pro', 'sonar-reasoning', 'sonar-reasoning-pro']
  },
  {
    id: 'cohere',
    name: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    models: ['command-a-03-2025', 'command-r-plus', 'command-r']
  },
  {
    id: 'moonshot',
    name: 'Moonshot / Kimi',
    baseUrl: 'https://api.moonshot.ai/v1',
    models: ['kimi-k2-0905-preview', 'kimi-k2-turbo-preview', 'moonshot-v1-128k']
  },
  {
    id: 'zai',
    name: 'Z.ai / GLM',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    models: ['glm-4.6', 'glm-4.5', 'glm-4.5-air']
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    baseUrl: 'https://api.minimax.io/v1',
    models: ['MiniMax-M2', 'MiniMax-Text-01', 'abab6.5s-chat']
  },
  {
    id: 'nebius',
    name: 'Nebius AI Studio',
    baseUrl: 'https://api.studio.nebius.com/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct',
      'Qwen/Qwen3-235B-A22B',
      'deepseek-ai/DeepSeek-V3'
    ]
  },
  {
    id: 'deepinfra',
    name: 'DeepInfra',
    baseUrl: 'https://api.deepinfra.com/v1/openai',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct',
      'deepseek-ai/DeepSeek-V3',
      'Qwen/Qwen3-235B-A22B-Instruct-2507'
    ]
  },
  {
    id: 'novita',
    name: 'Novita AI',
    baseUrl: 'https://api.novita.ai/v3/openai',
    models: [
      'deepseek/deepseek-v3',
      'qwen/qwen3-235b-a22b',
      'meta-llama/llama-3.3-70b-instruct'
    ]
  },
  {
    id: 'hyperbolic',
    name: 'Hyperbolic',
    baseUrl: 'https://api.hyperbolic.xyz/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct',
      'Qwen/Qwen3-235B-A22B',
      'deepseek-ai/DeepSeek-V3'
    ]
  },
  {
    id: 'ollama',
    name: 'Ollama (local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: ['qwen2.5:7b', 'llama3.1:8b', 'gemma3:4b']
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (local)',
    baseUrl: 'http://127.0.0.1:1234/v1',
    models: ['local-model']
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-compatible',
    baseUrl: '',
    models: []
  }
]

export function presetById(id: string): Preset {
  return PRESETS.find((item) => item.id === id) ?? PRESETS[0]
}

export function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function providerHeaders(config: Config): Record<string, string> {
  if (config.presetId === 'opencode-go') {
    return {
      'x-opencode-session': config.mqttDeviceId || 'assistant-mobile',
      'User-Agent': 'Assistant/0.5.7'
    }
  }
  return {}
}

/** Reads the provider's live model list. Errors are treated as "no list". */
export async function listProviderModels(config: Config): Promise<string[]> {
  const preset = presetById(config.presetId)
  const base = normalizeUrl(config.baseUrl || preset.baseUrl)
  if (!base) return []
  const anthropic = preset.protocol === 'anthropic'
  if (!config.apiKey.trim() && !anthropic) return []
  const response = await requestJson(`${base}/models`, {
    headers: anthropic
      ? { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' }
      : { Authorization: `Bearer ${config.apiKey}`, ...providerHeaders(config) }
  })
  if (!response.ok) return []
  const data = response.data as any
  const rows = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.models)
      ? data.models
      : []
  return rows
    .map((row: any) =>
      (typeof row === 'string' ? row : String(row?.id ?? row?.name ?? '')).trim()
    )
    .filter((id: string) => Boolean(id))
}

export function guessContextWindow(model: string): number {
  const id = model.toLowerCase()
  if (/gpt-6|gpt-5|gpt-4\.1/.test(id)) return 400_000
  if (/gpt-4o|o[34]/.test(id)) return id.includes('gpt-4o') ? 128_000 : 200_000
  if (/claude/.test(id)) return 200_000
  if (/gemini/.test(id)) return 1_048_576
  if (/qwen3-coder-plus/.test(id)) return 1_000_000
  if (/qwen/.test(id)) return 262_144
  if (/deepseek/.test(id)) return 131_072
  if (/grok|kimi|glm|command|minimax/.test(id)) return 200_000
  if (/llama|mixtral|mistral/.test(id)) return 131_072
  return 128_000
}

export function estimateTokens(text: string): number {
  let ascii = 0
  let wide = 0
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) < 128) ascii++
    else wide++
  }
  return Math.ceil(ascii / 4 + wide / 2.2)
}

function friendlyError(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const value = data as any
    const message =
      value.error?.message ?? value.error ?? value.message ?? value.detail
    if (typeof message === 'string' && message.trim()) return message
  }
  if (typeof data === 'string' && data.trim()) return data.slice(0, 300)
  return `HTTP ${status}`
}

async function requestJson(
  url: string,
  options: {
    method?: string
    headers?: Record<string, string>
    body?: unknown
    timeout?: number
  } = {}
): Promise<{ ok: boolean; status: number; data: any }> {
  const method = options.method ?? 'GET'
  const headers = options.headers ?? {}
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.request({
      url,
      method,
      headers,
      data: options.body,
      connectTimeout: 30_000,
      readTimeout: options.timeout ?? 180_000
    })
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      data: response.data
    }
  }
  const response = await fetch(url, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  const text = await response.text()
  let data: any = text
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // keep text
  }
  return { ok: response.ok, status: response.status, data }
}

export async function requestForm(
  url: string,
  body: Record<string, string>
): Promise<{ ok: boolean; status: number; data: any }> {
  const payload = new URLSearchParams(body).toString()
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.request({
      url,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      data: payload,
      connectTimeout: 30_000,
      readTimeout: 60_000
    })
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      data: response.data
    }
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: payload
  })
  const text = await response.text()
  let data: any = text
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // keep text
  }
  return { ok: response.ok, status: response.status, data }
}

export function messageText(message: ChatMessage): string {
  let text = message.content
  for (const attachment of message.attachments ?? []) {
    if (attachment.kind !== 'text') continue
    text += `\n\n--- ${attachment.name} ---\n${attachment.text.slice(0, 40_000)}`
  }
  return text
}

function messageCost(message: ChatMessage): number {
  const images = (message.attachments ?? []).filter((item) => item.kind === 'image').length
  return estimateTokens(messageText(message)) + images * 1_200
}

function selectHistory(messages: ChatMessage[], system: string, model: string): ChatMessage[] {
  const budget = Math.max(
    4000,
    guessContextWindow(model) - 8192 - estimateTokens(system) - 1000
  )
  const selected: ChatMessage[] = []
  let used = 0
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    if (!messageText(message).trim()) continue
    const cost = messageCost(message)
    if (selected.length >= 2 && used + cost > budget) break
    selected.unshift(message)
    used += cost
  }
  return selected
}

function openAiContent(message: ChatMessage): unknown {
  const images = (message.attachments ?? []).filter(
    (item): item is ImageAttachment => item.kind === 'image'
  )
  const text = messageText(message)
  if (!images.length) return text
  return [
    { type: 'text', text },
    ...images.map((image) => ({
      type: 'image_url',
      image_url: { url: image.dataUrl }
    }))
  ]
}

function anthropicContent(message: ChatMessage): unknown {
  const images = (message.attachments ?? []).filter(
    (item): item is ImageAttachment => item.kind === 'image'
  )
  const text = messageText(message)
  if (!images.length) return text
  return [
    ...images.map((image) => ({
      type: 'image',
      source: {
        type: 'base64',
        media_type: image.mediaType,
        data: image.dataUrl.split(',')[1] ?? ''
      }
    })),
    { type: 'text', text }
  ]
}

function openAiMessages(
  messages: ChatMessage[],
  system: string,
  model: string
): Array<{ role: Role | 'system'; content: unknown }> {
  return [
    { role: 'system', content: system },
    ...selectHistory(messages, system, model).map((message) => ({
      role: message.role,
      content: openAiContent(message)
    }))
  ]
}

function anthropicMessages(
  messages: ChatMessage[],
  system: string,
  model: string
): Array<{ role: Role; content: unknown }> {
  return selectHistory(messages, system, model).map((message) => ({
    role: message.role,
    content: anthropicContent(message)
  }))
}

function systemPrompt(config: Config): string {
  const custom = config.systemPrompt?.trim()
  if (custom) return custom
  return config.locale === 'en'
    ? 'You are Assistant, a concise and helpful AI assistant. Answer in the user language.'
    : 'Ты Assistant — краткий и полезный ИИ-помощник. Отвечай на языке пользователя.'
}

function promptWithKnowledge(config: Config, knowledge: string): string {
  const base = systemPrompt(config)
  return knowledge
    ? `${base}\n\nUse the following excerpts from the user's knowledge base when they help. Cite the document name.\n\n${knowledge}`
    : base
}

async function sendOpenAICompatible(
  config: Config,
  messages: ChatMessage[],
  knowledge = ''
): Promise<string> {
  const preset = presetById(config.presetId)
  const base = normalizeUrl(config.baseUrl || preset.baseUrl)
  const system = promptWithKnowledge(config, knowledge)
  const response = await requestJson(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      ...providerHeaders(config)
    },
    body: {
      model: config.model,
      messages: openAiMessages(messages, system, config.model),
      temperature: config.temperature ?? 0.4,
      stream: false
    }
  })
  if (!response.ok) throw new Error(friendlyError(response.data, response.status))
  const text = response.data?.choices?.[0]?.message?.content
  if (typeof text === 'string' && text.trim()) return text.trim()
  throw new Error(
    config.locale === 'en' ? 'The model returned an empty answer' : 'Модель вернула пустой ответ'
  )
}

async function sendAnthropic(
  config: Config,
  messages: ChatMessage[],
  knowledge = ''
): Promise<string> {
  const base = normalizeUrl(config.baseUrl || 'https://api.anthropic.com/v1')
  const system = promptWithKnowledge(config, knowledge)
  const response = await requestJson(`${base}/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json'
    },
    body: {
      model: config.model,
      max_tokens: 4096,
      temperature: config.temperature ?? 0.4,
      system,
      messages: anthropicMessages(messages, system, config.model)
    }
  })
  if (!response.ok) throw new Error(friendlyError(response.data, response.status))
  const blocks = Array.isArray(response.data?.content) ? response.data.content : []
  const text = blocks
    .filter((block: any) => block?.type === 'text')
    .map((block: any) => String(block.text ?? ''))
    .join('\n')
    .trim()
  if (text) return text
  throw new Error(
    config.locale === 'en' ? 'Claude returned an empty answer' : 'Claude вернул пустой ответ'
  )
}

function consumeSse(buffer: string, onData: (payload: string) => void): string {
  const lines = buffer.split(/\r?\n/)
  const rest = lines.pop() ?? ''
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const payload = trimmed.slice(5).trim()
    if (payload && payload !== '[DONE]') onData(payload)
  }
  return rest
}

async function streamOpenAICompatible(
  config: Config,
  messages: ChatMessage[],
  onDelta: (text: string) => void,
  signal: AbortSignal,
  knowledge = ''
): Promise<void> {
  const preset = presetById(config.presetId)
  const base = normalizeUrl(config.baseUrl || preset.baseUrl)
  let buffer = ''
  await streamRequest({
    url: `${base}/chat/completions`,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      ...providerHeaders(config)
    },
    body: {
      model: config.model,
      messages: openAiMessages(messages, promptWithKnowledge(config, knowledge), config.model),
      temperature: config.temperature ?? 0.4,
      stream: true
    },
    signal,
    onChunk: (chunk) => {
      buffer += chunk
      buffer = consumeSse(buffer, (payload) => {
        try {
          const event = JSON.parse(payload)
          const content = event?.choices?.[0]?.delta?.content
          if (typeof content === 'string' && content) onDelta(content)
        } catch {
          // ignore malformed keepalives
        }
      })
    }
  })
}

async function streamAnthropic(
  config: Config,
  messages: ChatMessage[],
  onDelta: (text: string) => void,
  signal: AbortSignal,
  knowledge = ''
): Promise<void> {
  const base = normalizeUrl(config.baseUrl || 'https://api.anthropic.com/v1')
  let buffer = ''
  await streamRequest({
    url: `${base}/messages`,
    headers: {
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json'
    },
    body: {
      model: config.model,
      max_tokens: 4096,
      temperature: config.temperature ?? 0.4,
      system: promptWithKnowledge(config, knowledge),
      messages: anthropicMessages(
        messages,
        promptWithKnowledge(config, knowledge),
        config.model
      ),
      stream: true
    },
    signal,
    onChunk: (chunk) => {
      buffer += chunk
      buffer = consumeSse(buffer, (payload) => {
        try {
          const event = JSON.parse(payload)
          if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
            const text = String(event.delta.text ?? '')
            if (text) onDelta(text)
          }
          if (event.type === 'error') {
            throw new Error(event.error?.message ?? 'Claude stream error')
          }
        } catch (error) {
          if (error instanceof Error && error.message.includes('Claude')) throw error
        }
      })
    }
  })
}

export async function sendStandaloneStream(
  config: Config,
  messages: ChatMessage[],
  onDelta: (text: string) => void,
  signal: AbortSignal,
  knowledge = ''
): Promise<void> {
  if (!config.apiKey.trim()) {
    throw new Error(
      config.locale === 'en' ? 'Enter an API key in settings.' : 'Введите API-ключ в настройках.'
    )
  }
  if (!config.model.trim()) {
    throw new Error(
      config.locale === 'en' ? 'Choose a model in settings.' : 'Выберите модель в настройках.'
    )
  }
  const preset = presetById(config.presetId)
  if (preset.protocol === 'anthropic') {
    await streamAnthropic(config, messages, onDelta, signal, knowledge)
  } else {
    await streamOpenAICompatible(config, messages, onDelta, signal, knowledge)
  }
}

export interface AgentCallbacks {
  onDelta: (text: string) => void
  onStatus: (text: string) => void
  confirm: (request: AgentConfirmRequest) => Promise<boolean>
  onTrace?: (event: AgentTraceEvent) => void
}

interface AgentToolCall {
  id: string
  name: string
  arguments: string
}

interface OpenAiTurn {
  text: string
  calls: AgentToolCall[]
}

interface AnthropicTurn {
  text: string
  calls: AgentToolCall[]
}

function agentSystemPrompt(
  config: Config,
  knowledge: string
): string {
  const base = promptWithKnowledge(config, knowledge)
  const memory = loadAgentMemory()
  const memoryNote = memory.length
    ? config.locale === 'en'
      ? `\n\nRemembered facts about the user:\n${memory.map((item) => `- ${item}`).join('\n')}\nUse them when relevant; do not invent other facts.`
      : `\n\nСохранённые факты о пользователе:\n${memory.map((item) => `- ${item}`).join('\n')}\nИспользуй их, когда уместно; не выдумывай другие факты.`
    : ''
  if (config.locale === 'en') {
    return `${base}${memoryNote}

AGENT MODE (Android):
- Use the provided tools when the task needs files, search, knowledge, the current time, reminders, memory, or another app on this phone.
- Phone control: call phone_status first if unsure. Then phone_open_app → phone_snapshot. Read only text visible in the accessibility tree; never invent chats, notifications or messages. Use phone_action with node ids, including swipe_up/swipe_down/swipe_left/swipe_right when needed. After an action, take a fresh phone_snapshot.
- Notifications: phone_notifications reads active notifications after notification access is enabled. Never invent notifications; if access is off, tell the user to enable it in Android Settings → Notification access.
- System actions (set alarm, calendar event, dial, SMS compose, camera) use phone_system. They open the system app; tell the user what remains to confirm.
- Files: create_document, create_spreadsheet, create_presentation, create_pdf save to Downloads (or share). list_downloads/open_download/delete_download manage Downloads. delete_download asks confirmation.
- Reminders: create_reminder schedules a local notification; use minutesFromNow or an ISO date-time in at. list_reminders/cancel_reminder manage them.
- Long-term memory: when the user asks to remember something or states a durable preference, call remember. Use list_memory/forget_memory when asked. Do not store secrets.
- If phone control is disabled, tell the user to open Android Settings → Accessibility and enable Assistant. Do not pretend you can see the screen.
- Do not expose internal tool JSON. Give the user a short, useful result.`
  }
  return `${base}${memoryNote}

РЕЖИМ АГЕНТА (Android):
- Используй инструменты, когда нужны файлы, поиск, база знаний, текущее время, напоминания, память или другое приложение на телефоне.
- Управление телефоном: если не уверен, сначала phone_status. Затем phone_open_app → phone_snapshot. Читай только текст, видимый в дереве доступности; никогда не выдумывай чаты, уведомления или сообщения. Действуй по id через phone_action, при необходимости используй swipe_up/swipe_down/swipe_left/swipe_right. После действия делай новый phone_snapshot.
- Уведомления: phone_notifications читает активные уведомления, если включён доступ к уведомлениям. Никогда не выдумывай уведомления; если доступ выключен, попроси включить его в «Настройки Android → Доступ к уведомлениям».
- Системные действия (будильник, событие календаря, звонок, SMS, камера) — через phone_system. Они открывают системное приложение; скажи пользователю, что осталось подтвердить.
- Файлы: create_document, create_spreadsheet, create_presentation, create_pdf сохраняют в «Загрузки» (или открывают «Поделиться»). list_downloads/open_download/delete_download управляют «Загрузками». Удаление спрашивает подтверждение.
- Напоминания: create_reminder создаёт локальное уведомление; используй minutesFromNow или ISO-дату в at. list_reminders/cancel_reminder управляют ими.
- Долгая память: когда пользователь просит запомнить или сообщает устойчивое предпочтение, вызывай remember. Для просмотра/удаления — list_memory/forget_memory. Не сохраняй секреты.
- Если управление телефоном выключено, попроси открыть «Настройки Android → Специальные возможности» и включить Assistant. Не делай вид, что видишь экран.
- Не показывай пользователю внутренний JSON инструментов. Дай короткий полезный результат.`
}

function openAiToolSchemas(): Array<Record<string, unknown>> {
  return mobileTools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters
    }
  }))
}

function anthropicToolSchemas(): Array<Record<string, unknown>> {
  return mobileTools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters
  }))
}

function parseToolArguments(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function traceCategory(name: string, locale: 'ru' | 'en'): string {
  if (name === 'phone_notifications') return locale === 'en' ? 'Notifications' : 'Уведомления'
  if (name === 'phone_system') return locale === 'en' ? 'System' : 'Система'
  if (name.startsWith('phone_')) return locale === 'en' ? 'Phone' : 'Телефон'
  if (name.includes('reminder')) return locale === 'en' ? 'Reminders' : 'Напоминания'
  if (name.includes('download')) return locale === 'en' ? 'Files' : 'Файлы'
  if (name === 'remember' || name === 'list_memory' || name === 'forget_memory') {
    return locale === 'en' ? 'Memory' : 'Память'
  }
  if (name.startsWith('create_')) return locale === 'en' ? 'Files' : 'Файлы'
  if (name === 'web_search') return locale === 'en' ? 'Search' : 'Поиск'
  if (name === 'search_knowledge') return locale === 'en' ? 'Knowledge' : 'Знания'
  if (name === 'get_current_datetime') return locale === 'en' ? 'Time' : 'Время'
  if (name === 'open_url') return locale === 'en' ? 'Link' : 'Ссылка'
  return name
}

function traceToolDetail(name: string, args: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(args)) {
    if (value === null || value === undefined || value === '') continue
    const text =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : JSON.stringify(value)
    parts.push(`${key}=${text.replace(/\s+/g, ' ').slice(0, 90)}`)
  }
  return (parts.join(' ') || name).slice(0, 220)
}

async function streamOpenAiAgentTurn(
  config: Config,
  messages: Array<Record<string, unknown>>,
  allowTools: boolean,
  onDelta: (text: string) => void,
  onReasoning: (text: string) => void,
  signal: AbortSignal
): Promise<OpenAiTurn> {
  const preset = presetById(config.presetId)
  const base = normalizeUrl(config.baseUrl || preset.baseUrl)
  let buffer = ''
  let text = ''
  let thinkMode = false
  let thinkResolved = false
  let thinkPrefix = ''
  const calls: AgentToolCall[] = []

  const appendAnswer = (value: string): void => {
    if (!value) return
    text += value
    onDelta(value)
  }

  const processContent = (chunk: string): void => {
    let current = chunk
    while (current) {
      if (thinkMode) {
        const end = current.indexOf('</think>')
        if (end < 0) {
          onReasoning(current)
          return
        }
        if (end > 0) onReasoning(current.slice(0, end))
        thinkMode = false
        current = current.slice(end + 8)
      } else {
        const start = current.indexOf('<think>')
        if (start < 0) {
          appendAnswer(current)
          return
        }
        if (start > 0) appendAnswer(current.slice(0, start))
        thinkMode = true
        current = current.slice(start + 7)
      }
    }
  }

  const acceptContent = (chunk: string): void => {
    if (!chunk) return
    if (!thinkResolved) {
      thinkPrefix += chunk
      const trimmed = thinkPrefix.trimStart()
      if ('<think>'.startsWith(trimmed) && trimmed.length < 7) return
      thinkResolved = true
      if (trimmed.startsWith('<think>')) {
        thinkMode = true
        const rest = trimmed.slice(7)
        thinkPrefix = ''
        if (rest) processContent(rest)
        return
      }
      const pending = thinkPrefix
      thinkPrefix = ''
      processContent(pending)
      return
    }
    processContent(chunk)
  }

  const body: Record<string, unknown> = {
    model: config.model,
    messages,
    temperature: config.temperature ?? 0.4,
    stream: true
  }
  if (allowTools) body.tools = openAiToolSchemas()
  await streamRequest({
    url: `${base}/chat/completions`,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      ...providerHeaders(config)
    },
    body,
    signal,
    onChunk: (chunk) => {
      buffer += chunk
      buffer = consumeSse(buffer, (payload) => {
        try {
          const event = JSON.parse(payload)
          const choice = event?.choices?.[0]
          const delta = choice?.delta ?? choice?.message
          if (!delta) return
          const reasoning =
            typeof delta.reasoning_content === 'string'
              ? delta.reasoning_content
              : typeof delta.reasoning === 'string'
                ? delta.reasoning
                : typeof delta.thinking === 'string'
                  ? delta.thinking
                  : ''
          if (reasoning) onReasoning(reasoning)
          if (typeof delta.content === 'string' && delta.content) {
            acceptContent(delta.content)
          }
          const toolCalls = Array.isArray(delta.tool_calls) ? delta.tool_calls : []
          for (const part of toolCalls) {
            const index = Number.isFinite(part?.index) ? Number(part.index) : calls.length
            if (!calls[index]) {
              calls[index] = { id: '', name: '', arguments: '' }
            }
            const call = calls[index]
            if (typeof part?.id === 'string' && part.id) call.id = part.id
            if (typeof part?.function?.name === 'string' && part.function.name) {
              call.name += part.function.name
            }
            if (typeof part?.function?.arguments === 'string') {
              call.arguments += part.function.arguments
            }
          }
        } catch {
          // Ignore malformed keepalives.
        }
      })
    }
  })
  if (thinkPrefix) {
    const pending = thinkPrefix
    thinkPrefix = ''
    if (!thinkResolved) processContent(pending)
  }
  return {
    text,
    calls: calls
      .filter((call) => call?.name)
      .map((call, index) => ({
        ...call,
        id: call.id || `call_${Date.now()}_${index}`
      }))
  }
}

async function streamAnthropicAgentTurn(
  config: Config,
  messages: Array<Record<string, unknown>>,
  system: string,
  allowTools: boolean,
  onDelta: (text: string) => void,
  onReasoning: (text: string) => void,
  signal: AbortSignal
): Promise<AnthropicTurn> {
  const base = normalizeUrl(config.baseUrl || 'https://api.anthropic.com/v1')
  let buffer = ''
  let text = ''
  const streamError: { message?: string } = {}
  const pending = new Map<number, { id: string; name: string; json: string }>()
  const body: Record<string, unknown> = {
    model: config.model,
    max_tokens: 4096,
    temperature: config.temperature ?? 0.4,
    system,
    messages,
    stream: true
  }
  if (allowTools) body.tools = anthropicToolSchemas()
  await streamRequest({
    url: `${base}/messages`,
    headers: {
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json'
    },
    body,
    signal,
    onChunk: (chunk) => {
      buffer += chunk
      buffer = consumeSse(buffer, (payload) => {
        try {
          const event = JSON.parse(payload)
          if (event.type === 'error') {
            streamError.message = String(event.error?.message ?? 'Claude stream error')
            return
          }
          if (event.type === 'content_block_start') {
            const block = event.content_block
            if (block?.type === 'text' && typeof block.text === 'string' && block.text) {
              text += block.text
              onDelta(block.text)
            }
            if (block?.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) {
              onReasoning(block.thinking)
            }
            if (block?.type === 'tool_use') {
              pending.set(Number(event.index), {
                id: String(block.id ?? ''),
                name: String(block.name ?? ''),
                json: ''
              })
            }
            return
          }
          if (event.type === 'content_block_delta') {
            const delta = event.delta
            if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
              text += delta.text
              onDelta(delta.text)
            }
            if (
              delta?.type === 'thinking_delta' &&
              typeof delta.thinking === 'string' &&
              delta.thinking
            ) {
              onReasoning(delta.thinking)
            }
            if (delta?.type === 'input_json_delta') {
              const entry = pending.get(Number(event.index))
              if (entry) entry.json += String(delta.partial_json ?? '')
            }
          }
        } catch {
          // Ignore malformed keepalives.
        }
      })
    }
  })
  if (streamError.message) throw new Error(streamError.message)
  return {
    text,
    calls: [...pending.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, entry]) => ({
        id: entry.id || `call_${Date.now()}`,
        name: entry.name,
        arguments: entry.json || '{}'
      }))
      .filter((call) => call.name)
  }
}

async function executeAgentTool(
  call: AgentToolCall,
  callbacks: AgentCallbacks,
  config: Config,
  confirmPhone: () => Promise<boolean>
): Promise<string> {
  const args = parseToolArguments(call.arguments)
  const label = toolLabel(call.name, args, config.locale)
  const traceId = `tool_${call.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  const startedAt = Date.now()
  callbacks.onTrace?.({
    type: 'tool-start',
    id: traceId,
    tool: call.name,
    label: traceCategory(call.name, config.locale),
    detail: traceToolDetail(call.name, args),
    startedAt
  })
  callbacks.onStatus(label)
  const result = await runMobileTool(call.name, args, {
    config,
    locale: config.locale,
    onStatus: callbacks.onStatus,
    confirm: callbacks.confirm,
    confirmPhone
  })
  callbacks.onTrace?.({
    type: 'tool-end',
    id: traceId,
    status: result.ok ? 'done' : 'error',
    durationMs: Date.now() - startedAt,
    output: result.result.slice(0, 800)
  })
  return JSON.stringify({
    ok: result.ok,
    result: result.result.slice(0, 30_000),
    files: result.files
  })
}

export async function sendStandaloneAgent(
  config: Config,
  messages: ChatMessage[],
  knowledge: string,
  callbacks: AgentCallbacks,
  signal: AbortSignal
): Promise<string> {
  if (!config.apiKey.trim()) {
    throw new Error(
      config.locale === 'en' ? 'Enter an API key in settings.' : 'Введите API-ключ в настройках.'
    )
  }
  if (!config.model.trim()) {
    throw new Error(
      config.locale === 'en' ? 'Choose a model in settings.' : 'Выберите модель в настройках.'
    )
  }
  const system = agentSystemPrompt(config, knowledge)
  const preset = presetById(config.presetId)
  let phoneApproved = false
  const confirmPhone = async (): Promise<boolean> => {
    if (phoneApproved) return true
    const allowed = await callbacks.confirm({
      title:
        config.locale === 'en' ? 'Allow phone control?' : 'Разрешить управление телефоном?',
      detail:
        config.locale === 'en'
          ? 'Assistant will read the accessibility tree of the screen and press buttons or type text in apps you ask it to control. No screenshots are taken.'
          : 'Assistant прочитает дерево доступности экрана и сможет нажимать кнопки или вводить текст в приложениях, которыми вы попросили управлять. Скриншоты не делаются.',
      kind: 'phone'
    })
    if (allowed) phoneApproved = true
    return allowed
  }

  let finalText = ''
  let lastToolResult = ''
  let lastToolText = ''
  const MAX_STEPS = 12
  const recoveryInstruction =
    config.locale === 'en'
      ? 'Give the final answer now. Do not call any tools. Use all results above and answer the user directly, completely and in the user language.'
      : 'Дай итоговый ответ сейчас. Не вызывай инструменты. Используй все результаты выше и ответь пользователю напрямую, полностью и на языке пользователя.'
  const fallbackTail = (): string => {
    const text = lastToolText.trim()
    if (text) {
      return `${
        config.locale === 'en' ? 'Here is what I found:' : 'Вот что удалось получить:'
      }\n\n${text.slice(0, 6000)}`
    }
    return config.locale === 'en'
      ? 'The model did not produce a final answer. Try again or pick another model.'
      : 'Модель не вернула итоговый ответ. Попробуйте повторить запрос или выбрать другую модель.'
  }
  const rememberToolResult = (raw: string): void => {
    lastToolResult = raw
    try {
      const parsed = JSON.parse(raw) as { result?: unknown }
      if (typeof parsed.result === 'string') lastToolText = parsed.result
    } catch {
      // keep the previous readable result
    }
  }

  if (preset.protocol === 'anthropic') {
    const providerMessages: Array<Record<string, unknown>> = anthropicMessages(
      messages,
      system,
      config.model
    )
    let gotFinal = false
    for (let step = 0; step < MAX_STEPS; step++) {
      if (signal.aborted) throw new Error('AbortError')
      callbacks.onStatus(
        step === 0
          ? config.locale === 'en'
            ? 'Thinking…'
            : 'Думаю…'
          : config.locale === 'en'
            ? 'Continuing…'
            : 'Продолжаю…'
      )
      const thoughtId = `thought_${step}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      const thoughtStartedAt = Date.now()
      callbacks.onTrace?.({ type: 'thought-start', id: thoughtId, startedAt: thoughtStartedAt })
      const turn = await streamAnthropicAgentTurn(
        config,
        providerMessages,
        system,
        step < MAX_STEPS - 1,
        (delta) => {
          finalText += delta
          callbacks.onDelta(delta)
        },
        (delta) => {
          callbacks.onTrace?.({ type: 'thought-delta', id: thoughtId, delta })
        },
        signal
      )
      callbacks.onTrace?.({
        type: 'thought-end',
        id: thoughtId,
        durationMs: Date.now() - thoughtStartedAt
      })
      if (!turn.calls.length) {
        if (turn.text.trim()) gotFinal = true
        break
      }
      const content: Array<Record<string, unknown>> = []
      if (turn.text) content.push({ type: 'text', text: turn.text })
      for (const call of turn.calls) {
        content.push({
          type: 'tool_use',
          id: call.id,
          name: call.name,
          input: parseToolArguments(call.arguments)
        })
      }
      providerMessages.push({ role: 'assistant', content })
      const toolResults: Array<Record<string, unknown>> = []
      for (const call of turn.calls) {
        const result = await executeAgentTool(call, callbacks, config, confirmPhone)
        rememberToolResult(result)
        toolResults.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: result
        })
      }
      providerMessages.push({ role: 'user', content: toolResults })
    }

    if (!gotFinal) {
      callbacks.onStatus(config.locale === 'en' ? 'Writing the answer…' : 'Формулирую ответ…')
      const thoughtId = `thought_final_${Date.now()}`
      const thoughtStartedAt = Date.now()
      callbacks.onTrace?.({ type: 'thought-start', id: thoughtId, startedAt: thoughtStartedAt })
      const hadPreamble = Boolean(finalText.trim())
      let added = false
      try {
        const recovery = await streamAnthropicAgentTurn(
          config,
          providerMessages,
          `${system}\n\n${recoveryInstruction}`,
          false,
          (delta) => {
            if (!added && hadPreamble) {
              finalText += '\n\n'
              callbacks.onDelta('\n\n')
            }
            added = true
            finalText += delta
            callbacks.onDelta(delta)
          },
          (delta) => {
            callbacks.onTrace?.({ type: 'thought-delta', id: thoughtId, delta })
          },
          signal
        )
        if (!recovery.text.trim()) added = false
      } catch (error) {
        if (signal.aborted) throw error
      } finally {
        callbacks.onTrace?.({
          type: 'thought-end',
          id: thoughtId,
          durationMs: Date.now() - thoughtStartedAt
        })
      }
      if (!added) {
        const prefix = finalText.trim() ? '\n\n' : ''
        const tail = fallbackTail()
        finalText += prefix + tail
        callbacks.onDelta(prefix + tail)
      }
    }
    return finalText.trim() || 'No answer.'
  }

  const providerMessages: Array<Record<string, unknown>> = openAiMessages(
    messages,
    system,
    config.model
  )
  let gotFinal = false
  for (let step = 0; step < MAX_STEPS; step++) {
    if (signal.aborted) throw new Error('AbortError')
    callbacks.onStatus(
      step === 0
        ? config.locale === 'en'
          ? 'Thinking…'
          : 'Думаю…'
        : config.locale === 'en'
          ? 'Continuing…'
          : 'Продолжаю…'
    )
    const thoughtId = `thought_${step}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    const thoughtStartedAt = Date.now()
    callbacks.onTrace?.({ type: 'thought-start', id: thoughtId, startedAt: thoughtStartedAt })
    const turn = await streamOpenAiAgentTurn(
      config,
      providerMessages,
      step < MAX_STEPS - 1,
      (delta) => {
        finalText += delta
        callbacks.onDelta(delta)
      },
      (delta) => {
        callbacks.onTrace?.({ type: 'thought-delta', id: thoughtId, delta })
      },
      signal
    )
    callbacks.onTrace?.({
      type: 'thought-end',
      id: thoughtId,
      durationMs: Date.now() - thoughtStartedAt
    })
    if (!turn.calls.length) {
      if (turn.text.trim()) gotFinal = true
      break
    }
    providerMessages.push({
      role: 'assistant',
      content: turn.text || null,
      tool_calls: turn.calls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments || '{}' }
      }))
    })
    for (const call of turn.calls) {
      const result = await executeAgentTool(call, callbacks, config, confirmPhone)
      rememberToolResult(result)
      providerMessages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: result
      })
    }
  }

  if (!gotFinal) {
    callbacks.onStatus(config.locale === 'en' ? 'Writing the answer…' : 'Формулирую ответ…')
    const thoughtId = `thought_final_${Date.now()}`
    const thoughtStartedAt = Date.now()
    callbacks.onTrace?.({ type: 'thought-start', id: thoughtId, startedAt: thoughtStartedAt })
    const hadPreamble = Boolean(finalText.trim())
    let added = false
    try {
      providerMessages.push({ role: 'system', content: recoveryInstruction })
      const recovery = await streamOpenAiAgentTurn(
        config,
        providerMessages,
        false,
        (delta) => {
          if (!added && hadPreamble) {
            finalText += '\n\n'
            callbacks.onDelta('\n\n')
          }
          added = true
          finalText += delta
          callbacks.onDelta(delta)
        },
        (delta) => {
          callbacks.onTrace?.({ type: 'thought-delta', id: thoughtId, delta })
        },
        signal
      )
      if (!recovery.text.trim()) added = false
    } catch (error) {
      if (signal.aborted) throw error
    } finally {
      callbacks.onTrace?.({
        type: 'thought-end',
        id: thoughtId,
        durationMs: Date.now() - thoughtStartedAt
      })
    }
    if (!added) {
      const prefix = finalText.trim() ? '\n\n' : ''
      const tail = fallbackTail()
      finalText += prefix + tail
      callbacks.onDelta(prefix + tail)
    }
  }
  return finalText.trim() || 'No answer.'
}

export async function sendStandalone(
  config: Config,
  messages: ChatMessage[],
  knowledge = ''
): Promise<string> {
  if (!config.apiKey.trim()) {
    throw new Error(
      config.locale === 'en' ? 'Enter an API key in settings.' : 'Введите API-ключ в настройках.'
    )
  }
  if (!config.model.trim()) {
    throw new Error(
      config.locale === 'en' ? 'Choose a model in settings.' : 'Выберите модель в настройках.'
    )
  }
  const preset = presetById(config.presetId)
  if (preset.protocol === 'anthropic') return sendAnthropic(config, messages, knowledge)
  return sendOpenAICompatible(config, messages, knowledge)
}

export async function pairCompanion(
  serverUrl: string,
  code: string
): Promise<{ token: string; name: string; model: string }> {
  const base = normalizeUrl(serverUrl)
  if (!/^https?:\/\//i.test(base)) {
    throw new Error('Адрес должен начинаться с http:// или https://')
  }
  const response = await requestJson(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { code: code.trim() }
  })
  if (!response.ok || !response.data?.token) {
    throw new Error(friendlyError(response.data, response.status))
  }
  return {
    token: String(response.data.token),
    name: String(response.data.server?.name ?? 'Assistant'),
    model: String(response.data.server?.model ?? '')
  }
}

export interface UsageMeter {
  percent: number
  status: string
  resetsAt?: string
}

export async function getOpencodeUsage(
  config: Config
): Promise<Record<string, UsageMeter> | null> {
  const base = normalizeUrl(config.baseUrl || presetById(config.presetId).baseUrl)
  const root = base.replace(/\/openai\/v1$/, '').replace(/\/v1$/, '')
  const response = await requestJson(`${root}/v1/usage`, {
    headers: { Authorization: `Bearer ${config.apiKey}`, ...providerHeaders(config) }
  })
  if (!response.ok) return null
  const usage = (response.data as any)?.usage
  return usage && typeof usage === 'object' ? usage : null
}

export async function companionAlive(config: Config): Promise<boolean> {
  const base = normalizeUrl(config.serverUrl)
  if (!base) return false
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    const response = await fetch(`${base}/api/health`, { signal: controller.signal })
    clearTimeout(timer)
    return response.ok
  } catch {
    return false
  }
}

function authorized(config: Config): Record<string, string> {
  return {
    Authorization: `Bearer ${config.token}`,
    'Content-Type': 'application/json'
  }
}

export async function listCompanionConversations(
  config: Config
): Promise<ConversationMeta[]> {
  const response = await requestJson(
    `${normalizeUrl(config.serverUrl)}/api/conversations`,
    { headers: authorized(config) }
  )
  if (!response.ok) throw new Error(friendlyError(response.data, response.status))
  return Array.isArray(response.data?.conversations) ? response.data.conversations : []
}

export async function getCompanionConversation(
  config: Config,
  id: string
): Promise<Conversation> {
  const response = await requestJson(
    `${normalizeUrl(config.serverUrl)}/api/conversations/${encodeURIComponent(id)}`,
    { headers: authorized(config) }
  )
  if (!response.ok || !response.data?.conversation) {
    throw new Error(friendlyError(response.data, response.status))
  }
  return response.data.conversation
}

export async function createCompanionConversation(
  config: Config
): Promise<ConversationMeta> {
  const response = await requestJson(
    `${normalizeUrl(config.serverUrl)}/api/conversations`,
    { method: 'POST', headers: authorized(config), body: {} }
  )
  if (!response.ok || !response.data?.conversation) {
    throw new Error(friendlyError(response.data, response.status))
  }
  return response.data.conversation
}

export async function deleteCompanionConversation(
  config: Config,
  id: string
): Promise<void> {
  const response = await requestJson(
    `${normalizeUrl(config.serverUrl)}/api/conversations/${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: authorized(config) }
  )
  if (!response.ok) throw new Error(friendlyError(response.data, response.status))
}

export interface AgentEvent {
  type: string
  text?: string
  message?: any
  call?: any
  usedTokens?: number
  limitTokens?: number
  until?: number
}

export async function streamCompanionChat(
  config: Config,
  payload: { conversationId: string; text: string; research?: boolean },
  onEvent: (event: AgentEvent) => void,
  signal: AbortSignal
): Promise<void> {
  const response = await fetch(`${normalizeUrl(config.serverUrl)}/api/chat`, {
    method: 'POST',
    headers: authorized(config),
    body: JSON.stringify({ ...payload, attachments: [] }),
    signal
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(text.slice(0, 300) || `HTTP ${response.status}`)
  }
  if (!response.body) throw new Error('No response stream')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const data = trimmed.slice(5).trim()
      if (!data) continue
      try {
        onEvent(JSON.parse(data) as AgentEvent)
      } catch {
        // ignore malformed event
      }
    }
  }
}

export function loadConfig(fallbackLocale: 'ru' | 'en'): Config {
  try {
    const raw = JSON.parse(localStorage.getItem('assistant.config') ?? 'null') as Partial<Config>
    return {
      mode: raw?.mode === 'companion' ? 'companion' : 'standalone',
      presetId: typeof raw?.presetId === 'string' ? raw.presetId : 'openai',
      baseUrl: typeof raw?.baseUrl === 'string' ? raw.baseUrl : PRESETS[0].baseUrl,
      apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey : '',
      model: typeof raw?.model === 'string' && raw.model ? raw.model : PRESETS[0].models[0],
      serverUrl: typeof raw?.serverUrl === 'string' ? raw.serverUrl : '',
      token: typeof raw?.token === 'string' ? raw.token : '',
      locale:
        raw?.locale === 'ru' || raw?.locale === 'en' ? raw.locale : fallbackLocale,
      syncServerUrl: typeof raw?.syncServerUrl === 'string' ? raw.syncServerUrl : '',
      syncEmail: typeof raw?.syncEmail === 'string' ? raw.syncEmail : '',
      syncPassword: typeof raw?.syncPassword === 'string' ? raw.syncPassword : '',
      syncToken: typeof raw?.syncToken === 'string' ? raw.syncToken : '',
      syncKdfSalt: typeof raw?.syncKdfSalt === 'string' ? raw.syncKdfSalt : '',
      syncLastVersion:
        typeof raw?.syncLastVersion === 'number' ? raw.syncLastVersion : 0,
      mqttUrl:
        typeof raw?.mqttUrl === 'string' && raw.mqttUrl
          ? raw.mqttUrl
          : 'wss://broker.hivemq.com:8884/mqtt',
      mqttCode: typeof raw?.mqttCode === 'string' ? raw.mqttCode : '',
      mqttDeviceId: typeof raw?.mqttDeviceId === 'string' ? raw.mqttDeviceId : '',
      mqttDeviceName:
        typeof raw?.mqttDeviceName === 'string' ? raw.mqttDeviceName : '',
      knownDevices: Array.isArray(raw?.knownDevices)
        ? raw.knownDevices.filter((item): item is string => typeof item === 'string')
        : [],
      lastDecisionAt:
        typeof raw?.lastDecisionAt === 'number' ? raw.lastDecisionAt : 0,
      mqttUpdatedAt:
        typeof raw?.mqttUpdatedAt === 'number' ? raw.mqttUpdatedAt : 0,
      deletedChats:
        raw?.deletedChats && typeof raw.deletedChats === 'object'
          ? (raw.deletedChats as Record<string, number>)
          : {},
      profiles:
        raw?.profiles && typeof raw.profiles === 'object'
          ? (raw.profiles as Record<string, ProviderProfile>)
          : {},
      oauthRefreshToken:
        typeof raw?.oauthRefreshToken === 'string' ? raw.oauthRefreshToken : undefined,
      oauthExpiresAt: typeof raw?.oauthExpiresAt === 'number' ? raw.oauthExpiresAt : undefined,
      systemPrompt: typeof raw?.systemPrompt === 'string' ? raw.systemPrompt : '',
      temperature:
        typeof raw?.temperature === 'number' && raw.temperature >= 0 && raw.temperature <= 2
          ? raw.temperature
          : 0.4,
      voiceUrl:
        typeof raw?.voiceUrl === 'string' && raw.voiceUrl
          ? raw.voiceUrl
          : 'https://api.openai.com/v1',
      voiceKey: typeof raw?.voiceKey === 'string' ? raw.voiceKey : '',
      voiceModel:
        typeof raw?.voiceModel === 'string' && raw.voiceModel ? raw.voiceModel : 'whisper-1',
      voiceLanguage:
        typeof raw?.voiceLanguage === 'string' && raw.voiceLanguage
          ? raw.voiceLanguage
          : 'auto',
      voiceLocal: raw?.voiceLocal !== false,
      ttsEnabled: raw?.ttsEnabled === true,
      ttsRate:
        typeof raw?.ttsRate === 'number' && raw.ttsRate >= 0.5 && raw.ttsRate <= 2
          ? raw.ttsRate
          : 1,
      knowledgeEnabled: raw?.knowledgeEnabled === true,
      searchEnabled: raw?.searchEnabled === true,
      appLock: raw?.appLock === true,
      backgroundSync: raw?.backgroundSync === true,
      insultGuard: raw?.insultGuard !== false,
      blockMinutes:
        typeof raw?.blockMinutes === 'number' &&
        raw.blockMinutes >= 1 &&
        raw.blockMinutes <= 240
          ? Math.round(raw.blockMinutes)
          : 10
    }
  } catch {
    return {
      mode: 'standalone',
      presetId: 'openai',
      baseUrl: PRESETS[0].baseUrl,
      apiKey: '',
      model: PRESETS[0].models[0],
      serverUrl: '',
      token: '',
      locale: fallbackLocale,
      syncServerUrl: '',
      syncEmail: '',
      syncPassword: '',
      syncToken: '',
      syncKdfSalt: '',
      syncLastVersion: 0,
      mqttUrl: 'wss://broker.hivemq.com:8884/mqtt',
      mqttCode: '',
      mqttDeviceId: '',
      mqttDeviceName: '',
      knownDevices: [],
      lastDecisionAt: 0,
      mqttUpdatedAt: 0,
      deletedChats: {},
      profiles: {},
      systemPrompt: '',
      temperature: 0.4,
      voiceUrl: 'https://api.openai.com/v1',
      voiceKey: '',
      voiceModel: 'whisper-1',
      voiceLanguage: 'auto',
      voiceLocal: true,
      ttsEnabled: false,
      ttsRate: 1,
      knowledgeEnabled: false,
      searchEnabled: false,
      appLock: false,
      backgroundSync: false,
      insultGuard: true,
      blockMinutes: 10
    }
  }
}

export function saveConfig(config: Config): void {
  localStorage.setItem('assistant.config', JSON.stringify(config))
}

export function loadLocalConversations(): Conversation[] {
  try {
    const raw = JSON.parse(localStorage.getItem('assistant.chats') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function saveLocalConversations(conversations: Conversation[]): void {
  localStorage.setItem('assistant.chats', JSON.stringify(conversations.slice(0, 60)))
}
