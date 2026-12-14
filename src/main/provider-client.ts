import OpenAI from 'openai'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ModelInfo, ProviderSettings, ProviderTestResult } from '../shared/types'
import { describeError } from './agent/errors'
import { translate, type Locale } from '../shared/i18n'
import { getProviderPreset } from '../shared/providers'
import { catalogModelInfo, resolveModelInfo } from '../shared/models'
import { cacheDir, ensureDir } from './paths'
import { ensureOAuthToken } from './oauth'
import { AnthropicOAuthClient } from './oauth/anthropic-client'
import { ChatGptOAuthClient } from './oauth/chatgpt-client'

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

const OPENCODE_SESSION = `assistant-${randomUUID()}`

export function providerHeaders(
  provider: ProviderSettings
): Record<string, string> | undefined {
  const presetId = provider.presetId
  if (presetId === 'yandexgpt') {
    const folder =
      /^gpt:\/\/([^/]+)\//.exec(provider.model.trim())?.[1] ?? provider.projectId
    if (folder && folder !== '<folder_id>') {
      return { 'OpenAI-Project': folder }
    }
    return undefined
  }
  const preset = getProviderPreset(presetId)
  if (preset.oauth === 'anthropic') {
    return {
      'anthropic-version': '2023-06-01'
    }
  }
  if (presetId === 'openrouter') {
    return {
      'HTTP-Referer': 'https://pomoshchnik.app',
      'X-Title': 'Assistant'
    }
  }
  if (presetId === 'opencode-go') {
    return {
      'x-opencode-session': OPENCODE_SESSION,
      'User-Agent': 'Assistant/1.2',
      ...(provider.oauth?.orgId ? { 'x-opencode-org-id': provider.oauth.orgId } : {})
    }
  }
  if (presetId === 'github-copilot') {
    return {
      'Editor-Version': 'vscode/1.95.0',
      'Copilot-Integration-Id': 'vscode-chat',
      'User-Agent': 'GitHubCopilotChat/0.26.7',
      'X-Initiator': 'user'
    }
  }
  return undefined
}

function oauthError(locale: Locale): string {
  return translate(
    locale,
    'Этот провайдер использует вход через аккаунт. Нажмите «Войти» в настройках провайдера.'
  )
}

export async function createProviderClient(
  provider: ProviderSettings,
  timeout = 300_000,
  maxRetries = 1
): Promise<any> {
  const preset = getProviderPreset(provider.presetId)
  let active = provider
  if (active.authMethod === 'oauth') {
    active = await ensureOAuthToken(active)
  }
  const token = active.authMethod === 'oauth' ? active.oauth?.accessToken : active.apiKey

  if (active.authMethod === 'oauth' && preset.oauth === 'anthropic') {
    if (!token) throw new Error(oauthError('en'))
    return new AnthropicOAuthClient(active)
  }
  if (active.authMethod === 'oauth' && preset.oauth === 'chatgpt') {
    if (!token) throw new Error(oauthError('en'))
    return new ChatGptOAuthClient(active)
  }

  if (!token && !/localhost|127\.0\.0\.1/.test(active.baseUrl)) {
    throw new Error(oauthError('en'))
  }

  return new OpenAI({
    apiKey: token || 'local',
    baseURL: normalizeBaseUrl(active.baseUrl),
    timeout,
    maxRetries,
    defaultHeaders: providerHeaders(active)
  })
}

export interface UsageMeter {
  percent: number
  status: string
  resetsAt?: string
}

export async function getOpencodeUsage(
  provider: ProviderSettings
): Promise<Record<string, UsageMeter> | null> {
  let active = provider
  if (active.authMethod === 'oauth') {
    active = await ensureOAuthToken(active)
  }
  const base = normalizeBaseUrl(active.baseUrl)
  const root = base.replace(/\/openai\/v1$/, '').replace(/\/v1$/, '')
  const token = active.authMethod === 'oauth' ? active.oauth?.accessToken : active.apiKey
  if (!token) return null
  const response = await fetch(`${root}/v1/usage`, {
    headers: {
      Authorization: `Bearer ${token}`,
      ...(providerHeaders(active) ?? {})
    },
    signal: AbortSignal.timeout(20_000)
  })
  if (!response.ok) return null
  const data = (await response.json()) as { usage?: Record<string, UsageMeter> }
  return data.usage ?? null
}

export async function testProvider(
  provider: ProviderSettings,
  locale: Locale = 'ru'
): Promise<ProviderTestResult> {
  const started = Date.now()
  if (!provider.baseUrl.trim()) {
    return { ok: false, message: translate(locale, 'Укажите адрес API (base URL).') }
  }
  if (!provider.model.trim()) {
    return { ok: false, message: translate(locale, 'Укажите название модели.') }
  }
  if (
    provider.authMethod !== 'oauth' &&
    !provider.apiKey.trim() &&
    !/localhost|127\.0\.0\.1/.test(provider.baseUrl)
  ) {
    return { ok: false, message: translate(locale, 'Вставьте ключ API.') }
  }
  if (provider.authMethod === 'oauth' && !provider.oauth?.accessToken) {
    return { ok: false, message: oauthError(locale) }
  }

  try {
    const client = await createProviderClient(provider, 45_000, 0)
    const params: Record<string, unknown> = {
      model: provider.model.trim(),
      messages: [{ role: 'user', content: 'Reply with one short word: hello' }],
      temperature: 0,
      stream: true
    }

    const run = async (retry: boolean): Promise<string> => {
      let text = ''
      try {
        const stream = (await client.chat.completions.create(params as any)) as AsyncIterable<any>
        for await (const chunk of stream) {
          const content = chunk?.choices?.[0]?.delta?.content
          if (typeof content === 'string') text += content
          if (text.length > 200) break
        }
      } catch (error) {
        if (
          !retry &&
          (error as any)?.status === 400 &&
          /temperature/i.test(String((error as any)?.message))
        ) {
          delete params.temperature
          return run(true)
        }
        throw error
      }
      return text
    }

    const text = (await run(false)).trim().slice(0, 120)
    return {
      ok: true,
      message: text
        ? translate(locale, 'Модель ответила: «{text}»', { text })
        : translate(locale, 'Подключение работает, модель ответила пустым сообщением.'),
      model: provider.model,
      latencyMs: Date.now() - started
    }
  } catch (error) {
    const message = describeError(error, locale)
    return {
      ok: false,
      message:
        provider.authMethod === 'oauth' && /401|403/.test(String((error as any)?.status))
          ? oauthError(locale)
          : message,
      model: provider.model,
      latencyMs: Date.now() - started
    }
  }
}

interface RemoteModel {
  id?: string
  name?: string
  context_length?: number
  context_window?: number
  max_context_length?: number
  max_model_len?: number
  max_completion_tokens?: number
  max_output_tokens?: number
  top_provider?: {
    context_length?: number
    max_completion_tokens?: number
  }
  pricing?: {
    prompt?: string | number
    completion?: string | number
  }
}

const modelCache = new Map<string, ModelInfo>()
let modelCacheLoaded = false

function modelCacheFile(): string {
  return path.join(cacheDir(), 'model-meta.json')
}

function modelCacheKey(provider: ProviderSettings, model = provider.model): string {
  return `${provider.presetId}|${normalizeBaseUrl(provider.baseUrl)}|${model.trim()}`
}

function loadModelCache(): void {
  if (modelCacheLoaded) return
  modelCacheLoaded = true
  try {
    const raw = JSON.parse(fs.readFileSync(modelCacheFile(), 'utf8')) as {
      models?: Record<string, ModelInfo>
    }
    for (const [key, value] of Object.entries(raw.models ?? {})) {
      if (value && typeof value.contextWindow === 'number' && value.contextWindow > 0) {
        modelCache.set(key, value)
      }
    }
  } catch {
    // no cache yet
  }
}

function saveModelCache(): void {
  try {
    ensureDir(cacheDir())
    const models: Record<string, ModelInfo> = {}
    // Keep the cache small and predictable.
    for (const [key, value] of [...modelCache.entries()].slice(-2000)) {
      models[key] = value
    }
    fs.writeFileSync(modelCacheFile(), JSON.stringify({ models }, null, 2), 'utf8')
  } catch {
    // cache is best-effort
  }
}

function numberValue(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = typeof value === 'string' ? Number(value) : value
    if (typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return undefined
}

function pricePerMillion(value: unknown): number | undefined {
  const parsed = numberValue(value)
  if (parsed === undefined) return undefined
  // OpenRouter and most OpenAI-compatible APIs return USD per token.
  return parsed < 0.01 ? parsed * 1_000_000 : parsed
}

function remoteInfo(item: RemoteModel): {
  contextWindow?: number
  maxOutput?: number
  inputPrice?: number
  outputPrice?: number
} {
  return {
    contextWindow: numberValue(
      item.context_length,
      item.context_window,
      item.max_context_length,
      item.max_model_len,
      item.top_provider?.context_length
    ),
    maxOutput: numberValue(
      item.max_completion_tokens,
      item.max_output_tokens,
      item.top_provider?.max_completion_tokens
    ),
    inputPrice: pricePerMillion(item.pricing?.prompt),
    outputPrice: pricePerMillion(item.pricing?.completion)
  }
}

export function getModelInfo(provider: ProviderSettings): ModelInfo {
  loadModelCache()
  const remote = modelCache.get(modelCacheKey(provider))
  return resolveModelInfo({
    model: provider.model,
    override: provider.contextWindow,
    remote
  })
}

async function fetchModelList(
  provider: ProviderSettings,
  locale: Locale
): Promise<RemoteModel[]> {
  if (!provider.baseUrl.trim()) {
    throw new Error(translate(locale, 'Укажите адрес API (base URL).'))
  }
  let active = provider
  if (provider.authMethod === 'oauth') {
    active = await ensureOAuthToken(provider)
  }
  const token =
    active.authMethod === 'oauth' ? active.oauth?.accessToken : active.apiKey
  if (!token && !/localhost|127\.0\.0\.1/.test(active.baseUrl)) {
    throw new Error(oauthError(locale))
  }

  const base = normalizeBaseUrl(active.baseUrl)
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(providerHeaders(active) ?? {})
  }
  if (token) headers.Authorization = `Bearer ${token}`
  if (active.authMethod === 'oauth' && getProviderPreset(active.presetId).oauth === 'anthropic') {
    headers['anthropic-beta'] = 'oauth-2025-04-20'
  }

  const res = await fetch(`${base}/models`, {
    headers,
    signal: AbortSignal.timeout(25_000)
  })
  if (!res.ok) {
    throw new Error(
      res.status === 401
        ? translate(locale, 'Ключ API не подошёл при загрузке списка моделей.')
        : translate(locale, 'Сервер вернул HTTP {status} при загрузке списка моделей.', {
            status: res.status
          })
    )
  }
  const data = (await res.json()) as {
    data?: RemoteModel[]
    models?: RemoteModel[]
  }
  return data.data ?? data.models ?? []
}

export async function listModelDetails(
  provider: ProviderSettings,
  locale: Locale = 'ru'
): Promise<ModelInfo[]> {
  const list = await fetchModelList(provider, locale)
  loadModelCache()
  const result: ModelInfo[] = []
  const seen = new Set<string>()

  for (const item of list) {
    const id = (item.id ?? item.name ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const info = resolveModelInfo({
      model: id,
      remote: remoteInfo(item)
    })
    modelCache.set(modelCacheKey(provider, id), info)
    result.push(info)
  }

  // Make the built-in suggestions useful even when the provider returns no
  // metadata for them.
  const preset = getProviderPreset(provider.presetId)
  for (const id of preset.models) {
    if (seen.has(id)) continue
    const catalog = catalogModelInfo(id)
    if (!catalog) continue
    result.push(resolveModelInfo({ model: id }))
  }

  saveModelCache()
  return result.sort((a, b) => a.id.localeCompare(b.id))
}

export async function listModels(
  provider: ProviderSettings,
  locale: Locale = 'ru'
): Promise<string[]> {
  const details = await listModelDetails(provider, locale)
  return [...new Set(details.map((item) => item.id))].sort((a, b) => a.localeCompare(b))
}
