import type { ModelInfo } from './types'

interface CatalogEntry {
  match: RegExp
  contextWindow: number
  maxOutput?: number
  inputPrice?: number
  outputPrice?: number
}

/**
 * Approximate metadata for well-known models. Provider APIs do not always
 * expose context sizes, so this table is the fallback. Values are intentionally
 * conservative: an underestimated window is safer than an overestimated one.
 */
const CATALOG: CatalogEntry[] = [
  // OpenAI
  { match: /gpt-6/i, contextWindow: 400_000, maxOutput: 128_000 },
  { match: /gpt-5\.6/i, contextWindow: 400_000, maxOutput: 128_000 },
  { match: /gpt-5/i, contextWindow: 400_000, maxOutput: 128_000 },
  { match: /gpt-4\.1/i, contextWindow: 1_047_576, maxOutput: 32_768 },
  { match: /gpt-4o/i, contextWindow: 128_000, maxOutput: 16_384 },
  { match: /^o[34]/i, contextWindow: 200_000, maxOutput: 100_000 },
  { match: /gpt-oss/i, contextWindow: 131_072, maxOutput: 32_768 },
  // Anthropic
  { match: /claude/i, contextWindow: 200_000, maxOutput: 64_000 },
  // Google
  { match: /gemini-3/i, contextWindow: 1_048_576, maxOutput: 65_536 },
  { match: /gemini-2\.5/i, contextWindow: 1_048_576, maxOutput: 65_536 },
  { match: /gemini/i, contextWindow: 1_048_576, maxOutput: 65_536 },
  // DeepSeek
  { match: /deepseek-reasoner/i, contextWindow: 131_072, maxOutput: 65_536 },
  { match: /deepseek/i, contextWindow: 131_072, maxOutput: 8192 },
  // Qwen
  { match: /qwen3-coder-plus/i, contextWindow: 1_000_000, maxOutput: 65_536 },
  { match: /qwen/i, contextWindow: 262_144, maxOutput: 32_768 },
  // Meta / Mistral / xAI
  { match: /llama/i, contextWindow: 131_072, maxOutput: 16_384 },
  { match: /codestral/i, contextWindow: 256_000, maxOutput: 32_768 },
  { match: /mistral/i, contextWindow: 131_072, maxOutput: 32_768 },
  { match: /grok/i, contextWindow: 256_000, maxOutput: 32_768 },
  // Others
  { match: /kimi/i, contextWindow: 262_144, maxOutput: 32_768 },
  { match: /moonshot/i, contextWindow: 131_072, maxOutput: 16_384 },
  { match: /glm/i, contextWindow: 204_800, maxOutput: 32_768 },
  { match: /minimax/i, contextWindow: 204_800, maxOutput: 32_768 },
  { match: /command/i, contextWindow: 262_144, maxOutput: 16_384 },
  { match: /sonar/i, contextWindow: 127_072, maxOutput: 8192 },
  { match: /mixtral/i, contextWindow: 32_768, maxOutput: 16_384 }
]

export const DEFAULT_CONTEXT_WINDOW = 128_000
export const DEFAULT_MAX_OUTPUT = 8192

export function catalogModelInfo(model: string): {
  contextWindow: number
  maxOutput?: number
  inputPrice?: number
  outputPrice?: number
} | null {
  const id = model.trim()
  if (!id) return null
  for (const entry of CATALOG) {
    if (entry.match.test(id)) {
      return {
        contextWindow: entry.contextWindow,
        maxOutput: entry.maxOutput,
        inputPrice: entry.inputPrice,
        outputPrice: entry.outputPrice
      }
    }
  }
  return null
}

export function resolveModelInfo(options: {
  model: string
  override?: number
  remote?: {
    contextWindow?: number
    maxOutput?: number
    inputPrice?: number
    outputPrice?: number
  }
}): ModelInfo {
  const id = options.model.trim()
  const remote = options.remote
  const catalog = catalogModelInfo(id)

  if (options.override && options.override > 0) {
    return {
      id,
      contextWindow: Math.round(options.override),
      maxOutput: remote?.maxOutput ?? catalog?.maxOutput,
      inputPrice: remote?.inputPrice ?? catalog?.inputPrice,
      outputPrice: remote?.outputPrice ?? catalog?.outputPrice,
      source: 'manual'
    }
  }

  if (remote?.contextWindow && remote.contextWindow > 0) {
    return {
      id,
      contextWindow: Math.round(remote.contextWindow),
      maxOutput: remote.maxOutput ?? catalog?.maxOutput,
      inputPrice: remote.inputPrice ?? catalog?.inputPrice,
      outputPrice: remote.outputPrice ?? catalog?.outputPrice,
      source: 'provider'
    }
  }

  if (catalog) {
    return {
      id,
      contextWindow: catalog.contextWindow,
      maxOutput: catalog.maxOutput,
      inputPrice: catalog.inputPrice,
      outputPrice: catalog.outputPrice,
      source: 'catalog'
    }
  }

  return {
    id,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxOutput: DEFAULT_MAX_OUTPUT,
    source: 'default'
  }
}

/**
 * Rough token estimate without a tokenizer. Latin text is about 4 chars per
 * token, Cyrillic and CJK are closer to 2.2 chars per token.
 */
export function estimateTokens(value: unknown): number {
  if (typeof value === 'number') return Math.max(0, Math.ceil(value))
  if (!value) return 0
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  if (!text) return 0
  let ascii = 0
  let wide = 0
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) < 128) ascii++
    else wide++
  }
  return Math.ceil(ascii / 4 + wide / 2.2)
}

export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0'
  if (tokens >= 1_000_000) {
    const value = tokens / 1_000_000
    return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}M`
  }
  if (tokens >= 1000) {
    const value = tokens / 1000
    return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)}k`
  }
  return String(Math.round(tokens))
}
