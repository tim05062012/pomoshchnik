import { getConversation, listConversations } from './store'
import { estimateTokens } from '../shared/models'

const PRICES: Array<{ match: RegExp; input: number; output: number }> = [
  { match: /gpt-6|gpt-5/, input: 1.25, output: 10 },
  { match: /gpt-4\.1|gpt-4o/, input: 2, output: 8 },
  { match: /claude/, input: 3, output: 15 },
  { match: /gemini/, input: 0.3, output: 2.5 },
  { match: /deepseek/, input: 0.3, output: 1.2 },
  { match: /qwen/, input: 0.4, output: 1.2 },
  { match: /grok/, input: 3, output: 15 },
  { match: /glm|z\.ai/, input: 0.6, output: 2 },
  { match: /kimi|moonshot/, input: 0.6, output: 2.5 },
  { match: /mistral|llama/, input: 0.4, output: 1.2 }
]

export interface UsageStats {
  chats: number
  messages: number
  inputTokens: number
  outputTokens: number
  cost: number
  model: string
}

export function getUsageStats(model: string): UsageStats {
  const price = PRICES.find((item) => item.match.test(model.toLowerCase())) ?? {
    input: 1,
    output: 3
  }
  let inputTokens = 0
  let outputTokens = 0
  let messages = 0
  const metas = listConversations()
  for (const meta of metas) {
    const conversation = getConversation(meta.id)
    if (!conversation) continue
    for (const message of conversation.messages) {
      const cost = estimateTokens(message.content)
      messages++
      if (message.role === 'user') inputTokens += cost
      else outputTokens += cost
    }
  }
  const total =
    (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output
  return {
    chats: metas.length,
    messages,
    inputTokens,
    outputTokens,
    cost: total,
    model
  }
}
