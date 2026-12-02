import type { ProviderSettings } from '../../shared/types'

interface OpenAIToolCall {
  index: number
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

function parseDataUrl(url: string): { mediaType: string; data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(url)
  return match ? { mediaType: match[1], data: match[2] } : null
}

function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (part?.type === 'text' ? String(part.text ?? '') : ''))
      .join('\n')
  }
  return ''
}

function toAnthropicMessages(messages: any[]): {
  system: string
  messages: any[]
} {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => textOfContent(message.content))
    .join('\n\n')

  const result: any[] = []
  for (const message of messages) {
    if (message.role === 'system') continue

    if (message.role === 'tool') {
      const block = {
        type: 'tool_result',
        tool_use_id: message.tool_call_id,
        content: String(message.content ?? '')
      }
      const last = result[result.length - 1]
      if (last?.role === 'user' && Array.isArray(last.content)) {
        last.content.push(block)
      } else {
        result.push({ role: 'user', content: [block] })
      }
      continue
    }

    if (message.role === 'assistant') {
      const content: any[] = []
      const text = textOfContent(message.content)
      if (text.trim()) content.push({ type: 'text', text })
      for (const call of message.tool_calls ?? []) {
        let input: unknown = {}
        try {
          input = JSON.parse(call.function?.arguments || '{}')
        } catch {
          input = {}
        }
        content.push({
          type: 'tool_use',
          id: call.id,
          name: call.function?.name,
          input
        })
      }
      if (content.length) result.push({ role: 'assistant', content })
      continue
    }

    if (message.role === 'user') {
      if (typeof message.content === 'string') {
        result.push({ role: 'user', content: message.content || ' ' })
        continue
      }
      const blocks: any[] = []
      for (const part of Array.isArray(message.content) ? message.content : []) {
        if (part?.type === 'text') {
          blocks.push({ type: 'text', text: String(part.text ?? '') })
        } else if (part?.type === 'image_url') {
          const image = parseDataUrl(part.image_url?.url ?? '')
          if (image) {
            blocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: image.mediaType,
                data: image.data
              }
            })
          }
        }
      }
      result.push({ role: 'user', content: blocks.length ? blocks : ' ' })
    }
  }

  return { system, messages: result }
}

function anthropicTools(tools: any[] | undefined): any[] | undefined {
  if (!Array.isArray(tools) || !tools.length) return undefined
  return tools.map((tool) => ({
    name: tool.function?.name,
    description: tool.function?.description ?? '',
    input_schema: tool.function?.parameters ?? { type: 'object', properties: {} }
  }))
}

/**
 * Minimal Anthropic Messages adapter that looks like the OpenAI chat client
 * used by the agent runtime. It is used only for Claude OAuth sign-in.
 */
export class AnthropicOAuthClient {
  constructor(private readonly provider: ProviderSettings) {}

  chat = {
    completions: {
      create: async (
        params: Record<string, any>,
        options?: { signal?: AbortSignal }
      ): Promise<AsyncIterable<any>> => {
        const token = this.provider.oauth?.accessToken
        if (!token) throw new Error('Claude sign-in is required')

        const { system, messages } = toAnthropicMessages(params.messages ?? [])
        const body: Record<string, unknown> = {
          model: params.model,
          max_tokens: 8192,
          system,
          messages,
          stream: true
        }
        if (Array.isArray(params.tools) && params.tools.length) {
          body.tools = anthropicTools(params.tools)
          body.tool_choice = { type: 'auto' }
        }
        if (typeof params.temperature === 'number') {
          body.temperature = Math.min(Math.max(params.temperature, 0), 1)
        }

        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'anthropic-version': '2023-06-01',
            'anthropic-beta': 'oauth-2025-04-20',
            'content-type': 'application/json',
            'user-agent': 'claude-cli/2.0.0 (external, cli)',
            'x-app': 'cli'
          },
          body: JSON.stringify(body),
          signal: options?.signal
        })

        if (!response.ok) {
          const text = await response.text().catch(() => '')
          const error = new Error(
            `Claude OAuth: HTTP ${response.status}${text ? ` — ${text.slice(0, 400)}` : ''}`
          ) as Error & { status?: number }
          error.status = response.status
          throw error
        }

        return parseAnthropicStream(response, options?.signal)
      }
    }
  }
}

async function* parseAnthropicStream(
  response: Response,
  signal?: AbortSignal
): AsyncGenerator<any> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Claude returned an empty stream')
  const decoder = new TextDecoder()
  let buffer = ''
  const toolIndexes = new Map<number, number>()
  let nextToolIndex = 0

  while (true) {
    if (signal?.aborted) {
      await reader.cancel()
      throw new Error('Aborted')
    }
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      let event: any
      try {
        event = JSON.parse(payload)
      } catch {
        continue
      }

      if (event.type === 'error') {
        throw new Error(event.error?.message ?? 'Claude stream error')
      }
      if (event.type === 'content_block_start') {
        const block = event.content_block
        if (block?.type === 'tool_use') {
          const toolIndex = nextToolIndex++
          toolIndexes.set(event.index, toolIndex)
          const call: OpenAIToolCall = {
            index: toolIndex,
            id: block.id,
            type: 'function',
            function: { name: block.name, arguments: '' }
          }
          yield { choices: [{ index: 0, delta: { tool_calls: [call] }, finish_reason: null }] }
        }
      }
      if (event.type === 'content_block_delta') {
        const delta = event.delta
        if (delta?.type === 'text_delta' && delta.text) {
          yield { choices: [{ index: 0, delta: { content: delta.text }, finish_reason: null }] }
        } else if (delta?.type === 'thinking_delta' && delta.thinking) {
          yield {
            choices: [
              { index: 0, delta: { reasoning_content: delta.thinking }, finish_reason: null }
            ]
          }
        } else if (delta?.type === 'input_json_delta') {
          const toolIndex = toolIndexes.get(event.index)
          if (toolIndex !== undefined) {
            yield {
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index: toolIndex,
                        function: { arguments: delta.partial_json ?? '' }
                      }
                    ]
                  },
                  finish_reason: null
                }
              ]
            }
          }
        }
      }
      if (event.type === 'message_delta' && event.delta?.stop_reason) {
        const reason =
          event.delta.stop_reason === 'tool_use'
            ? 'tool_calls'
            : event.delta.stop_reason === 'max_tokens'
              ? 'length'
              : 'stop'
        yield { choices: [{ index: 0, delta: {}, finish_reason: reason }] }
      }
    }
  }
}
