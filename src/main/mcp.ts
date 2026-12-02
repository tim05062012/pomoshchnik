import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { createHash } from 'node:crypto'
import type {
  GeneratedFile,
  McpServerSettings,
  McpServerStatus
} from '../shared/types'

interface McpToolBinding {
  exposedName: string
  serverId: string
  serverName: string
  originalName: string
  description: string
  inputSchema: Record<string, unknown>
}

interface ConnectedServer {
  config: McpServerSettings
  signature: string
  client: Client
  transport: Transport
  tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
}

const CONNECT_TIMEOUT = 20_000
const CALL_TIMEOUT = 120_000

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

const TRANSLIT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya'
}

function slug(value: string): string {
  const transliterated = [...value.toLowerCase()]
    .map((char) => TRANSLIT[char] ?? char)
    .join('')
  return transliterated
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
}

function shortHash(value: string): string {
  return createHash('sha1').update(value).digest('hex').slice(0, 8)
}

function sanitizeSchema(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} }
  }
  try {
    const clone = JSON.parse(JSON.stringify(schema)) as Record<string, unknown>
    delete clone.$schema
    if (!clone.type) clone.type = 'object'
    if (!clone.properties || typeof clone.properties !== 'object') clone.properties = {}
    return clone
  } catch {
    return { type: 'object', properties: {} }
  }
}

function signatureOf(config: McpServerSettings): string {
  return JSON.stringify({
    transport: config.transport,
    command: config.command,
    args: config.args,
    env: config.env,
    url: config.url,
    headers: config.headers
  })
}

function createTransport(config: McpServerSettings): Transport {
  if (config.transport === 'stdio') {
    if (!config.command) throw new Error('Не указана команда запуска MCP-сервера')
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === 'string') env[key] = value
    }
    for (const [key, value] of Object.entries(config.env ?? {})) env[key] = value

    let command = config.command
    let args = config.args ?? []
    // На Windows npx/npm и .cmd-файлы нельзя запустить напрямую через spawn.
    if (
      process.platform === 'win32' &&
      (/\.(cmd|bat)$/i.test(command) ||
        /^(npx|npm|pnpm|yarn|bunx)$/i.test(command))
    ) {
      const shell = process.env.ComSpec || 'cmd.exe'
      args = ['/c', command, ...args]
      command = shell
    }

    return new StdioClientTransport({
      command,
      args,
      env,
      stderr: 'pipe'
    })
  }

  if (!config.url) throw new Error('Не указан URL MCP-сервера')
  const url = new URL(config.url)
  const options = {
    requestInit: { headers: config.headers ?? {} }
  }
  if (config.transport === 'sse') {
    return new SSEClientTransport(url, options)
  }
  return new StreamableHTTPClientTransport(url, options)
}

async function connectClient(config: McpServerSettings): Promise<{
  client: Client
  transport: Transport
  tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
}> {
  const transport = createTransport(config)

  if (transport instanceof StdioClientTransport) {
    transport.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim()
      if (text) console.log(`[mcp:${config.name}] ${text.slice(0, 500)}`)
    })
  }

  const client = new Client(
    { name: 'pomoshchnik', version: '0.1.0' },
    { capabilities: {} }
  )

  try {
    await withTimeout(
      client.connect(transport),
      CONNECT_TIMEOUT,
      `MCP-сервер «${config.name}» не ответил за ${CONNECT_TIMEOUT / 1000} секунд`
    )
    const listed = await withTimeout(
      client.listTools(),
      15_000,
      'MCP-сервер не прислал список инструментов'
    )
    return {
      client,
      transport,
      tools: (listed.tools ?? []).map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: (tool.inputSchema as Record<string, unknown>) ?? undefined
      }))
    }
  } catch (error) {
    try {
      await client.close()
    } catch {
      // ignore
    }
    throw error
  }
}

function contentToText(result: any): string {
  const parts: string[] = []
  const content = Array.isArray(result?.content) ? result.content : []
  for (const item of content) {
    if (!item || typeof item !== 'object') continue
    if (item.type === 'text' && typeof item.text === 'string') {
      parts.push(item.text)
    } else if (item.type === 'image') {
      parts.push(`[изображение: ${item.mimeType ?? 'image'}]`)
    } else if (item.type === 'resource') {
      const resource = item.resource
      if (resource?.text) parts.push(String(resource.text))
      else if (resource?.uri) parts.push(`[ресурс: ${resource.uri}]`)
    } else if (item.type === 'audio') {
      parts.push(`[аудио: ${item.mimeType ?? 'audio'}]`)
    }
  }
  if (result?.structuredContent) {
    try {
      parts.push(JSON.stringify(result.structuredContent, null, 2))
    } catch {
      // ignore
    }
  }
  return parts.join('\n\n').trim()
}

class McpManager {
  private servers = new Map<string, ConnectedServer>()
  private bindings = new Map<string, McpToolBinding>()
  private statuses = new Map<string, McpServerStatus>()
  private onStatusChange: ((statuses: McpServerStatus[]) => void) | null = null

  setStatusListener(listener: (statuses: McpServerStatus[]) => void): void {
    this.onStatusChange = listener
  }

  getStatuses(): McpServerStatus[] {
    return [...this.statuses.values()]
  }

  private emitStatuses(): void {
    this.onStatusChange?.(this.getStatuses())
  }

  private async closeServer(id: string): Promise<void> {
    const server = this.servers.get(id)
    if (!server) return
    this.servers.delete(id)
    try {
      await server.client.close()
    } catch {
      // ignore
    }
  }

  async sync(configs: McpServerSettings[]): Promise<McpServerStatus[]> {
    const enabled = configs.filter((c) => c.enabled)
    const enabledIds = new Set(enabled.map((c) => c.id))

    for (const [id] of this.servers) {
      if (!enabledIds.has(id)) await this.closeServer(id)
    }
    for (const id of [...this.statuses.keys()]) {
      if (!enabledIds.has(id)) this.statuses.delete(id)
    }

    for (const config of enabled) {
      const existing = this.servers.get(config.id)
      const signature = signatureOf(config)
      if (existing && existing.signature === signature) continue

      if (existing) await this.closeServer(config.id)

      try {
        const connected = await connectClient(config)
        this.servers.set(config.id, {
          config,
          signature,
          client: connected.client,
          transport: connected.transport,
          tools: connected.tools
        })
        this.statuses.set(config.id, {
          id: config.id,
          name: config.name,
          connected: true,
          toolCount: connected.tools.length,
          tools: connected.tools.map((t) => t.name)
        })
      } catch (error) {
        this.statuses.set(config.id, {
          id: config.id,
          name: config.name,
          connected: false,
          toolCount: 0,
          tools: [],
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }

    this.rebuildBindings()
    this.emitStatuses()
    return this.getStatuses()
  }

  private rebuildBindings(): void {
    this.bindings.clear()
    const used = new Set<string>()

    for (const [serverId, server] of this.servers) {
      for (const tool of server.tools) {
        let exposed = `mcp__${slug(server.config.name) || 'server'}__${slug(tool.name) || 'tool'}`
        if (exposed.length > 64) {
          exposed = exposed.slice(0, 55) + '_' + shortHash(serverId + tool.name)
        }
        let candidate = exposed
        let counter = 2
        while (used.has(candidate)) {
          const suffix = `_${counter}`
          candidate = exposed.slice(0, 64 - suffix.length) + suffix
          counter++
        }
        used.add(candidate)

        this.bindings.set(candidate, {
          exposedName: candidate,
          serverId,
          serverName: server.config.name,
          originalName: tool.name,
          description: tool.description ?? `Инструмент MCP «${tool.name}»`,
          inputSchema: sanitizeSchema(tool.inputSchema)
        })
      }
    }
  }

  hasTool(exposedName: string): boolean {
    return this.bindings.has(exposedName)
  }

  listTools(): McpToolBinding[] {
    return [...this.bindings.values()]
  }

  getToolForModel(exposedName: string): {
    name: string
    description: string
    parameters: Record<string, unknown>
  } | null {
    const binding = this.bindings.get(exposedName)
    if (!binding) return null
    return {
      name: binding.exposedName,
      description: `[MCP: ${binding.serverName}] ${binding.description}`.slice(0, 1500),
      parameters: binding.inputSchema
    }
  }

  async callTool(
    exposedName: string,
    args: Record<string, unknown>
  ): Promise<{ ok: boolean; text: string; files?: GeneratedFile[] }> {
    const binding = this.bindings.get(exposedName)
    if (!binding) {
      return { ok: false, text: `MCP-инструмент «${exposedName}» недоступен` }
    }
    const server = this.servers.get(binding.serverId)
    if (!server) {
      return {
        ok: false,
        text: `MCP-сервер «${binding.serverName}» отключён. Проверьте настройки.`
      }
    }

    try {
      const result = await withTimeout(
        server.client.callTool({
          name: binding.originalName,
          arguments: args
        }) as Promise<any>,
        CALL_TIMEOUT,
        `MCP-инструмент «${binding.originalName}» не ответил за ${CALL_TIMEOUT / 1000} секунд`
      )
      const text = contentToText(result)
      return {
        ok: !result?.isError,
        text: text || (result?.isError ? 'Инструмент вернул ошибку' : 'Готово')
      }
    } catch (error) {
      return {
        ok: false,
        text: `Ошибка MCP-инструмента «${binding.originalName}»: ${
          error instanceof Error ? error.message : String(error)
        }`
      }
    }
  }

  async closeAll(): Promise<void> {
    for (const id of [...this.servers.keys()]) {
      await this.closeServer(id)
    }
    this.bindings.clear()
    this.statuses.clear()
  }
}

export async function testMcpServer(config: McpServerSettings): Promise<McpServerStatus> {
  try {
    const connected = await connectClient({ ...config, enabled: true })
    const status: McpServerStatus = {
      id: config.id,
      name: config.name,
      connected: true,
      toolCount: connected.tools.length,
      tools: connected.tools.map((t) => t.name)
    }
    try {
      await connected.client.close()
    } catch {
      // ignore
    }
    return status
  } catch (error) {
    return {
      id: config.id,
      name: config.name,
      connected: false,
      toolCount: 0,
      tools: [],
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export const mcpManager = new McpManager()
