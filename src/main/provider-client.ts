import OpenAI from 'openai'
import type { ProviderSettings, ProviderTestResult } from '../shared/types'
import { describeError } from './agent/errors'
import { translate, type Locale } from '../shared/i18n'

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function providerHeaders(presetId: string): Record<string, string> | undefined {
  if (presetId === 'anthropic') {
    return { 'anthropic-version': '2023-06-01' }
  }
  if (presetId === 'openrouter') {
    return {
      'HTTP-Referer': 'https://pomoshchnik.app',
      'X-Title': 'Pomoshchnik'
    }
  }
  return undefined
}

export function createProviderClient(
  provider: ProviderSettings,
  timeout = 300_000,
  maxRetries = 1
): OpenAI {
  return new OpenAI({
    apiKey: provider.apiKey || 'local',
    baseURL: normalizeBaseUrl(provider.baseUrl),
    timeout,
    maxRetries,
    defaultHeaders: providerHeaders(provider.presetId)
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
  if (!provider.apiKey.trim() && !/localhost|127\.0\.0\.1/.test(provider.baseUrl)) {
    return { ok: false, message: translate(locale, 'Вставьте ключ API.') }
  }

  const client = createProviderClient(provider, 45_000, 0)
  try {
    const params: Record<string, unknown> = {
      model: provider.model.trim(),
      messages: [{ role: 'user', content: 'Ответь одним коротким словом: привет' }],
      temperature: 0
    }
    let completion: any
    try {
      completion = await client.chat.completions.create(params as any)
    } catch (error) {
      if ((error as any)?.status === 400 && /temperature/i.test(String((error as any)?.message))) {
        delete params.temperature
        completion = await client.chat.completions.create(params as any)
      } else {
        throw error
      }
    }
    const content = completion?.choices?.[0]?.message?.content
    const text = typeof content === 'string' ? content.trim().slice(0, 120) : ''
    return {
      ok: true,
      message: text
        ? translate(locale, 'Модель ответила: «{text}»', { text })
        : translate(locale, 'Подключение работает, модель ответила пустым сообщением.'),
      model: provider.model,
      latencyMs: Date.now() - started
    }
  } catch (error) {
    return {
      ok: false,
      message: describeError(error, locale),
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
  const base = normalizeBaseUrl(provider.baseUrl)
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(providerHeaders(provider.presetId) ?? {})
  }
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`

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
