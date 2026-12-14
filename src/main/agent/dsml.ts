/**
 * Some OpenAI-compatible gateways pass DeepSeek tool calls through as plain
 * text in the DSML format instead of structured `tool_calls`:
 *
 *   <｜DSML｜calls>
 *     <｜DSML｜invoke name="web_search">
 *       <｜DSML｜parameter name="query" string="true">weather</｜DSML｜parameter>
 *     </｜DSML｜invoke>
 *   </｜DSML｜calls>
 *
 * This module extracts such calls so they can be executed normally and hides
 * the markup from the user.
 */

const BAR = '[|｜]'
const DSML = `[|｜]\\s*DSML\\s*${BAR}`
const OPEN = `<\\s*${DSML}\\s*`
const CLOSE = `<\\s*\\/\\s*${DSML}\\s*`

const CALLS_ROOT = '(?:calls|function_calls|tool_calls)'
const CALLS_BLOCK_RE = new RegExp(
  `${OPEN}${CALLS_ROOT}\\s*>([\\s\\S]*?)${CLOSE}${CALLS_ROOT}\\s*>`,
  'gi'
)
const INVOKE_BLOCK_RE = new RegExp(
  `${OPEN}invoke\\b([^>]*)>([\\s\\S]*?)${CLOSE}invoke\\s*>`,
  'gi'
)
const PARAMETER_RE = new RegExp(
  `${OPEN}parameter\\b([^>]*)>([\\s\\S]*?)${CLOSE}parameter\\s*>`,
  'gi'
)
const ANY_DSML_TAG_RE = new RegExp(`<\\s*\\/?\\s*${DSML}[^>]*>`, 'gi')

export interface ExtractedToolCall {
  name: string
  arguments: string
}

function attribute(attrs: string, name: string): string {
  const match = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs)
  return (match?.[1] ?? match?.[2] ?? '').trim()
}

function parseInvokeBlock(attrs: string, body: string): ExtractedToolCall | null {
  const name = attribute(attrs, 'name')
  if (!name) return null
  const args: Record<string, unknown> = {}
  PARAMETER_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = PARAMETER_RE.exec(body))) {
    const paramAttrs = match[1] ?? ''
    const paramName = attribute(paramAttrs, 'name')
    if (!paramName) continue
    const raw = match[2] ?? ''
    const isString = attribute(paramAttrs, 'string').toLowerCase() !== 'false'
    if (isString) {
      args[paramName] = raw.trim()
    } else {
      const text = raw.trim()
      try {
        args[paramName] = JSON.parse(text)
      } catch {
        const value = Number(text)
        args[paramName] = Number.isFinite(value) && text !== '' ? value : text
      }
    }
  }
  return { name, arguments: JSON.stringify(args) }
}

function extractCallsFromInside(body: string): ExtractedToolCall[] {
  const calls: ExtractedToolCall[] = []
  INVOKE_BLOCK_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = INVOKE_BLOCK_RE.exec(body))) {
    const call = parseInvokeBlock(match[1] ?? '', match[2] ?? '')
    if (call) calls.push(call)
  }
  return calls
}

/**
 * Returns the visible text with DSML markup removed and all DSML tool calls
 * found in the text.
 */
export function extractDsmlToolCalls(text: string): {
  cleanText: string
  calls: ExtractedToolCall[]
} {
  if (!text) return { cleanText: '', calls: [] }
  const calls: ExtractedToolCall[] = []
  let clean = text

  CALLS_BLOCK_RE.lastIndex = 0
  let block: RegExpExecArray | null
  const ranges: Array<[number, number]> = []
  while ((block = CALLS_BLOCK_RE.exec(text))) {
    calls.push(...extractCallsFromInside(block[1] ?? ''))
    ranges.push([block.index, block.index + block[0].length])
  }

  // Remove root blocks (including calls that could not be parsed).
  for (let i = ranges.length - 1; i >= 0; i--) {
    const [start, end] = ranges[i]
    clean = clean.slice(0, start) + '\n' + clean.slice(end)
  }

  // Handle stray invoke blocks without a calls root.
  INVOKE_BLOCK_RE.lastIndex = 0
  clean = clean.replace(INVOKE_BLOCK_RE, (...args: any[]) => {
    const full = String(args[0])
    const attrs = String(args[1] ?? '')
    const body = String(args[2] ?? '')
    const call = parseInvokeBlock(attrs, body)
    if (call) calls.push(call)
    return ''
  })

  // Drop any leftover DSML tags and unclosed DSML tail.
  clean = clean.replace(ANY_DSML_TAG_RE, ' ')
  const leftover = new RegExp(`<\\s*${DSML}`, 'i').exec(clean)
  if (leftover) clean = clean.slice(0, leftover.index)
  const partial = new RegExp(`<\\s*${BAR}?\\s*D?S?M?L?$`, 'i').exec(clean)
  if (partial && /[|｜]|DSML/i.test(partial[0])) clean = clean.slice(0, partial.index)

  clean = clean
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return { cleanText: clean, calls }
}

/**
 * While streaming, returns how much of the buffer is safe to show now.
 * Holds a possible partial DSML opening tag or anything from a DSML marker on.
 */
export function safeStreamingPrefix(buffer: string): number {
  if (!buffer) return 0
  const start = new RegExp(`<\\s*(?:${BAR}\\s*)?DSML`, 'i').exec(buffer)
  if (start) return start.index

  // Hold a trailing partial marker such as "<", "< | D", "<｜DS" until the next chunk.
  const lookbehind = Math.max(0, buffer.length - 24)
  for (let index = buffer.length - 1; index >= lookbehind; index--) {
    if (buffer[index] !== '<') continue
    const tail = buffer.slice(index)
    if (/^<[\s|｜DdSsMmLl]*$/.test(tail)) return index
    break
  }
  return buffer.length
}
