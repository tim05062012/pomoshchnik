import fs from 'node:fs'
import path from 'node:path'
import { createProviderClient } from './provider-client'
import { getSettings } from './settings'
import { ensureDir } from './paths'
import { translate } from '../shared/i18n'
import type { MeetingSaveResult, MeetingSummaryResult } from '../shared/types'

function sanitizeFileName(value: string): string {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (cleaned || 'Meeting').slice(0, 90)
}

function stamp(value: number): string {
  const date = new Date(value)
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}-${pad(date.getMinutes())}`
}

export async function summarizeMeeting(
  transcript: string,
  locale: 'ru' | 'en'
): Promise<MeetingSummaryResult> {
  const text = transcript.trim()
  if (!text) return { ok: false, error: translate(locale, 'Транскрипт пуст') }
  const settings = getSettings()
  const provider = settings.provider
  if (!provider.model) {
    return { ok: false, error: translate(locale, 'Не выбрана модель') }
  }
  try {
    const client = await createProviderClient(provider, 180_000, 1)
    const prompt =
      locale === 'en'
        ? `You are a meeting secretary. Read the transcript and produce concise meeting notes in English:
1. A 2–4 sentence summary.
2. Decisions.
3. Action items with owners and deadlines if mentioned.
4. Open questions.
If something is not mentioned, write "not mentioned". Do not invent facts.

Transcript:
${text.slice(0, 90_000)}`
        : `Ты — секретарь встречи. Прочитай транскрипт и составь краткий протокол на русском:
1. Резюме на 2–4 предложения.
2. Принятые решения.
3. Задачи: кто, что и к какому сроку (если указано).
4. Открытые вопросы.
Если чего-то нет в тексте — напиши «не указано». Не придумывай факты.

Транскрипт:
${text.slice(0, 90_000)}`

    const stream = (await client.chat.completions.create(
      {
        model: provider.model,
        messages: [
          {
            role: 'system',
            content:
              locale === 'en'
                ? 'You write clear, factual meeting notes.'
                : 'Ты пишешь понятные и фактические протоколы встреч.'
          },
          { role: 'user', content: prompt }
        ],
        temperature: 0.2,
        stream: true
      } as any,
      { signal: AbortSignal.timeout(180_000) }
    )) as AsyncIterable<any>

    let summary = ''
    for await (const chunk of stream) {
      const content = chunk?.choices?.[0]?.delta?.content
      if (typeof content === 'string') summary += content
    }
    summary = summary.trim()
    if (!summary) {
      return {
        ok: false,
        error: translate(locale, 'Модель вернула пустой протокол')
      }
    }
    return { ok: true, summary }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export function saveMeeting(payload: {
  title: string
  transcript: string
  summary?: string
  startedAt: number
  endedAt: number
}): MeetingSaveResult {
  try {
    const workspace = getSettings().workspace
    const folder = path.join(workspace, 'Meetings')
    ensureDir(folder)
    const base = `${stamp(payload.startedAt)} — ${sanitizeFileName(payload.title)}`
    let file = path.join(folder, `${base}.md`)
    let counter = 2
    while (fs.existsSync(file)) {
      file = path.join(folder, `${base} (${counter}).md`)
      counter++
    }
    const duration = Math.max(0, Math.round((payload.endedAt - payload.startedAt) / 1000))
    const minutes = Math.floor(duration / 60)
    const seconds = duration % 60
    const content = [
      `# ${payload.title || 'Встреча'}`,
      '',
      `- Начало: ${new Date(payload.startedAt).toLocaleString('ru-RU')}`,
      `- Длительность: ${minutes} мин ${seconds} сек`,
      '',
      '## Протокол',
      '',
      payload.summary?.trim() || '_Протокол не сформирован._',
      '',
      '## Транскрипт',
      '',
      payload.transcript.trim() || '_Транскрипт пуст._',
      ''
    ].join('\n')
    fs.writeFileSync(file, content, 'utf8')
    return { ok: true, path: file }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
