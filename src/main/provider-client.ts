import OpenAI from 'openai'
import type { ProviderSettings, ProviderTestResult } from '../shared/types'
import { describeError } from './agent/errors'
import { translate, type Locale } from '../shared/i18n'
import { getProviderPreset } from '../shared/providers'
import { ensureOAuthToken } from './oauth'
import { AnthropicOAuthClient } from './oauth/anthropic-client'
import { ChatGptOAuthClient } from './oauth/chatgpt-client'

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function providerHeaders(presetId: string): Record<string, string> | undefined {
  const preset = getProviderPreset(presetId as ProviderSettings['presetId'])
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
    defaultHeaders: providerHeaders(active.presetId)
  })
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

export async function listModels(
  provider: ProviderSettings,
  locale: Locale = 'ru'
): Promise<string[]> {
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
    ...(providerHeaders(active.presetId) ?? {})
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
    data?: Array<{ id?: string }>
    models?: Array<{ id?: string; name?: string }>
  }
  const list: Array<{ id?: string; name?: string }> = data.data ?? data.models ?? []
  const ids = list
    .map((item) => item.id ?? item.name ?? '')
    .filter((id): id is string => Boolean(id))
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b))
}
