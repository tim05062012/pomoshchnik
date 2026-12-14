import { extractDsmlToolCalls, safeStreamingPrefix } from '../src/main/agent/dsml'

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message)
}

const sample = `Проверяю два подозрительных места детально.

<｜DSML｜calls>
<｜DSML｜invoke name="run_command">
<｜DSML｜parameter name="command" string="true">python -c "print('ok')"</｜DSML｜parameter>
</｜DSML｜invoke>
<｜DSML｜invoke name="web_search">
<｜DSML｜parameter name="query" string="true">погода в Москве 15 декабря 2026</｜DSML｜parameter>
<｜DSML｜parameter name="max_results" string="false">5</｜DSML｜parameter>
</｜DSML｜invoke>
</｜DSML｜calls>`

const parsed = extractDsmlToolCalls(sample)
assert(parsed.calls.length === 2, `expected 2 calls, got ${parsed.calls.length}`)
assert(parsed.calls[0].name === 'run_command', `first tool: ${parsed.calls[0].name}`)
assert(
  JSON.parse(parsed.calls[0].arguments).command === `python -c "print('ok')"`,
  `first args: ${parsed.calls[0].arguments}`
)
assert(parsed.calls[1].name === 'web_search', `second tool: ${parsed.calls[1].name}`)
assert(
  JSON.parse(parsed.calls[1].arguments).max_results === 5,
  `second args: ${parsed.calls[1].arguments}`
)
assert(!/DSML/i.test(parsed.cleanText), `markup left in text: ${parsed.cleanText}`)
assert(parsed.cleanText === 'Проверяю два подозрительных места детально.', `clean text: ${parsed.cleanText}`)
console.log('dsml parse OK:', parsed.cleanText, parsed.calls.map((call) => call.name).join(', '))

const spaced = `< | DSML | calls>\n< | DSML | invoke name="get_current_time">\n</ | DSML | invoke>\n</ | DSML | calls>`
const spacedParsed = extractDsmlToolCalls(spaced)
assert(spacedParsed.calls.length === 1, `spaced calls: ${spacedParsed.calls.length}`)
assert(spacedParsed.cleanText === '', `spaced clean: ${spacedParsed.cleanText}`)
console.log('dsml spaced tags OK')

// Streaming must hide a DSML marker split across chunks while keeping normal text.
const streamed = `Сейчас проверю. ${spaced}`
let buffer = ''
let emitted = ''
let started = false
for (const char of streamed) {
  if (started) continue
  buffer += char
  const safe = safeStreamingPrefix(buffer)
  if (safe < buffer.length) {
    emitted += buffer.slice(0, safe)
    buffer = buffer.slice(safe)
    if (/^<\s*(?:[|｜]\s*)?DSML/i.test(buffer)) started = true
  } else {
    emitted += buffer
    buffer = ''
  }
}
if (!started && buffer) emitted += buffer
assert(emitted === 'Сейчас проверю. ', `streamed text leaked: ${JSON.stringify(emitted)}`)
console.log('streaming prefix OK')

// A simple less-than sign in normal text is not swallowed.
const normal = 'If a < b and c > d, ответ готов.'
let normalEmitted = ''
let normalBuffer = ''
for (const char of normal) {
  normalBuffer += char
  const safe = safeStreamingPrefix(normalBuffer)
  normalEmitted += normalBuffer.slice(0, safe)
  normalBuffer = normalBuffer.slice(safe)
}
if (normalBuffer) normalEmitted += normalBuffer
assert(normalEmitted === normal, `normal text mangled: ${normalEmitted}`)
console.log('normal text OK')
console.log('DSML TESTS OK')
