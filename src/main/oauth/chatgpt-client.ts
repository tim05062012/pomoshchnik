import { randomUUID } from 'node:crypto'
import type { ProviderSettings } from '../../shared/types'

function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (part?.type === 'text' ? String(part.text ?? '') : ''))
      .join('\n')
  }
  return ''
}

function toResponsesInput(messages: any[]): { instructions: string; input: any[] } {
  const instructions = messages
    .filter((message) => message.role === 'system')
    .map((message) => textOfContent(message.content))
    .join('\n\n')
  const input: any[] = []

  for (const message of messages) {
    if (message.role === 'system') continue

    if (message.role === 'tool') {
      input.push({
        type: 'function_call_output',
        call_id: message.tool_call_id,
        output: String(message.content ?? '')
      })
      continue
    }

    if (message.role === 'assistant') {
      const text = textOfContent(message.content)
      if (text.trim()) {
        input.push({
          role: 'assistant',
          content: [{ type: 'output_text', text }]
        })
      }
      for (const call of message.tool_calls ?? []) {
        input.push({
          type: 'function_call',
          call_id: call.id,
          name: call.function?.name,
          arguments: call.function?.arguments ?? '{}'
        })
      }
      continue
    }

    if (message.role === 'user') {
      const content: any[] = []
      if (typeof message.content === 'string') {
        content.push({ type: 'input_text', text: message.content || ' ' })
      } else {
        for (const part of Array.isArray(message.content) ? message.content : []) {
          if (part?.type === 'text') {
            content.push({ type: 'input_text', text: String(part.text ?? '') })
          } else if (part?.type === 'image_url') {
            content.push({
              type: 'input_image',
              image_url: part.image_url?.url
            })
          }
        }
      }
      input.push({ role: 'user', content })
    }
  }

  return { instructions, input }
}

function responsesTools(tools: any[] | undefined): any[] | undefined {
  if (!Array.isArray(tools) || !tools.length) return undefined
  return tools.map((tool) => ({
    type: 'function',
    name: tool.function?.name,
    description: tool.function?.description ?? '',
    parameters: tool.function?.parameters ?? { type: 'object', properties: {} }
  }))
}

/**
 * ChatGPT subscription tokens use the Codex Responses endpoint, not
 * /chat/completions. This adapter translates the agent's OpenAI-style
 * messages and yields OpenAI-style chunks.
 */
export class ChatGptOAuthClient {
  private readonly sessionId = randomUUID()

  constructor(private readonly provider: ProviderSettings) {}

  chat = {
    completions: {
      create: async (
        params: Record<string, any>,
        options?: { signal?: AbortSignal }
      ): Promise<AsyncIterable<any>> => {
        const token = this.provider.oauth?.accessToken
        if (!token) throw new Error('ChatGPT sign-in is required')

        const { instructions, input } = toResponsesInput(params.messages ?? [])
        const body: Record<string, unknown> = {
          model: params.model,
          instructions,
          input,
          stream: true,
          store: false
        }
        const tools = responsesTools(params.tools)
        if (tools) {
          body.tools = tools
          body.tool_choice = 'auto'
          body.parallel_tool_calls = true
        }

        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          originator: 'assistant',
          'session-id': this.sessionId,
          'thread-id': this.sessionId,
          'x-client-request-id': randomUUID()
        }
        if (this.provider.oauth?.accountId) {
          headers['chatgpt-account-id'] = this.provider.oauth.accountId
        }

        const response = await fetch(
          'https://chatgpt.com/backend-api/codex/responses',
          {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: options?.signal
          }
        )

        if (!response.ok) {
          const text = await response.text().catch(() => '')
          const error = new Error(
            `ChatGPT: HTTP ${response.status}${text ? ` — ${text.slice(0, 500)}` : ''}`
          ) as Error & { status?: number }
          error.status = response.status
          throw error
        }

        return parseResponsesStream(response, options?.signal)
      }
    }
  }
}

async function* parseResponsesStream(
  response: Response,
  signal?: AbortSignal
): AsyncGenerator<any> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('ChatGPT returned an empty stream')
  const decoder = new TextDecoder()
  let buffer = ''
  const toolIndexes = new Map<string, number>()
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

      if (event.type === 'response.output_text.delta' && event.delta) {
        yield { choices: [{ index: 0, delta: { content: event.delta }, finish_reason: null }] }
      }

      if (event.type === 'response.output_item.added' && event.item?.type === 'function_call') {
        const item = event.item
        const toolIndex = nextToolIndex++
        const callId = item.call_id ?? item.id ?? randomUUID()
        toolIndexes.set(item.id ?? callId, toolIndex)
        yield {
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: toolIndex,
                    id: callId,
                    type: 'function',
                    function: { name: item.name, arguments: '' }
                  }
                ]
              },
              finish_reason: null
            }
          ]
        }
      }

      if (event.type === 'response.function_call_arguments.delta') {
        const key = event.item_id ?? event.output_index
        const toolIndex =
          toolIndexes.get(key) ?? toolIndexes.get(String(event.output_index))
        if (toolIndex !== undefined) {
          yield {
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: toolIndex,
                      function: { arguments: event.delta ?? '' }
                    }
                  ]
                },
                finish_reason: null
              }
            ]
          }
        }
      }

      if (event.type === 'response.completed') {
        yield {
          choices: [
            {
              index: 0,
              delta: {},
              finish_reason: nextToolIndex ? 'tool_calls' : 'stop'
            }
          ]
        }
      }

      if (event.type === 'error' || event.type === 'response.failed') {
        throw new Error(
          event.error?.message ??
            event.response?.error?.message ??
            'ChatGPT stream error'
        )
      }
    }
  }
}
