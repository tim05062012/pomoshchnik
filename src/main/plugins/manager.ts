import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createPluginServer } from './servers'
import { getPlugin } from '../../shared/plugins'
import type { Locale } from '../../shared/i18n'
import type { PluginState, PluginStatus } from '../../shared/types'

interface PluginConnection {
  id: string
  client: Client
  server: McpServer
  tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
}

interface PluginBinding {
  exposedName: string
  pluginId: string
  originalName: string
  description: string
  inputSchema: Record<string, unknown>
}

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

function sanitizeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28)
}

function contentToText(result: any): string {
  const parts: string[] = []
  const content = Array.isArray(result?.content) ? result.content : []
  for (const item of content) {
    if (item?.type === 'text' && typeof item.text === 'string') parts.push(item.text)
    else if (item?.type === 'image') parts.push('[image]')
    else if (item?.type === 'resource' && item.resource?.text) parts.push(item.resource.text)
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

class PluginManager {
  private connections = new Map<string, PluginConnection>()
  private bindings = new Map<string, PluginBinding>()
  private statuses = new Map<string, PluginStatus>()
  private listener: ((statuses: PluginStatus[]) => void) | null = null

  setStatusListener(listener: (statuses: PluginStatus[]) => void): void {
    this.listener = listener
  }

  getStatuses(): PluginStatus[] {
    return [...this.statuses.values()]
  }

  private emit(): void {
    this.listener?.(this.getStatuses())
  }

  private async close(id: string): Promise<void> {
    const connection = this.connections.get(id)
    if (!connection) return
    this.connections.delete(id)
    try {
      await connection.client.close()
    } catch {
      // ignore
    }
    try {
      await connection.server.close()
    } catch {
      // ignore
    }
  }

  async sync(states: PluginState[]): Promise<PluginStatus[]> {
    const wanted = new Map(
      states
        .filter((state) => state.installed && state.enabled)
        .map((state) => [state.id, state])
    )

    for (const id of [...this.connections.keys()]) {
      if (!wanted.has(id)) await this.close(id)
    }

    for (const state of states) {
      const plugin = getPlugin(state.id)
      if (!plugin) continue
      if (!state.installed) {
        await this.close(state.id)
        this.statuses.set(state.id, {
          id: state.id,
          installed: false,
          enabled: false,
          connected: false,
          toolCount: 0,
          tools: []
        })
        continue
      }

      if (!state.enabled) {
        await this.close(state.id)
        this.statuses.set(state.id, {
          id: state.id,
          installed: true,
          enabled: false,
          connected: false,
          toolCount: 0,
          tools: []
        })
        continue
      }

      if (this.connections.has(state.id)) continue

      try {
        const server = createPluginServer(state.id)
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
        const client = new Client(
          { name: 'pomoshchnik', version: '1.0.0' },
          { capabilities: {} }
        )
        await withTimeout(
          Promise.all([
            server.connect(serverTransport),
            client.connect(clientTransport)
          ]),
          10_000,
          `Plugin ${state.id} did not start`
        )
        const listed = await withTimeout(
          client.listTools(),
          10_000,
          `Plugin ${state.id} did not return tools`
        )
        const tools = (listed.tools ?? []).map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: (tool.inputSchema as Record<string, unknown>) ?? undefined
        }))
        this.connections.set(state.id, { id: state.id, client, server, tools })
        this.statuses.set(state.id, {
          id: state.id,
          installed: true,
          enabled: true,
          connected: true,
          toolCount: tools.length,
          tools: tools.map((tool) => tool.name)
        })
      } catch (error) {
        this.statuses.set(state.id, {
          id: state.id,
          installed: true,
          enabled: true,
          connected: false,
          toolCount: 0,
          tools: [],
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }

    for (const [id, connection] of this.connections) {
      const state = states.find((item) => item.id === id)
      if (!state) continue
      this.statuses.set(id, {
        id,
        installed: true,
        enabled: true,
        connected: true,
        toolCount: connection.tools.length,
        tools: connection.tools.map((tool) => tool.name)
      })
    }

    this.rebuildBindings()
    this.emit()
    return this.getStatuses()
  }

  private rebuildBindings(): void {
    this.bindings.clear()
    for (const [pluginId, connection] of this.connections) {
      const plugin = getPlugin(pluginId)
      for (const tool of connection.tools) {
        let exposed = `plugin__${sanitizeName(pluginId)}__${sanitizeName(tool.name)}`
        if (exposed.length > 64) exposed = exposed.slice(0, 64)
        let candidate = exposed
        let counter = 2
        while (this.bindings.has(candidate)) {
          candidate = `${exposed.slice(0, 60)}_${counter}`
          counter++
        }
        this.bindings.set(candidate, {
          exposedName: candidate,
          pluginId,
          originalName: tool.name,
          description: `[Plugin: ${plugin?.name.en ?? pluginId}] ${tool.description ?? tool.name}`,
          inputSchema:
            tool.inputSchema && typeof tool.inputSchema === 'object'
              ? tool.inputSchema
              : { type: 'object', properties: {} }
        })
      }
    }
  }

  hasTool(exposedName: string): boolean {
    return this.bindings.has(exposedName)
  }

  listTools(): PluginBinding[] {
    return [...this.bindings.values()]
  }

  labelFor(exposedName: string, locale: Locale): string | null {
    const binding = this.bindings.get(exposedName)
    if (!binding) return null
    const plugin = getPlugin(binding.pluginId)
    const name = plugin?.name[locale] ?? binding.pluginId
    return `${name}: ${binding.originalName}`
  }

  async callTool(
    exposedName: string,
    args: Record<string, unknown>
  ): Promise<{ ok: boolean; text: string }> {
    const binding = this.bindings.get(exposedName)
    if (!binding) return { ok: false, text: `Plugin tool ${exposedName} is unavailable` }
    const connection = this.connections.get(binding.pluginId)
    if (!connection) return { ok: false, text: 'Plugin is not running' }
    try {
      const result = (await withTimeout(
        connection.client.callTool({
          name: binding.originalName,
          arguments: args
        }) as Promise<any>,
        60_000,
        'Plugin tool did not respond in time'
      )) as any
      return { ok: !result?.isError, text: contentToText(result) || 'Done' }
    } catch (error) {
      return {
        ok: false,
        text: `Plugin error: ${error instanceof Error ? error.message : String(error)}`
      }
    }
  }

  async closeAll(): Promise<void> {
    for (const id of [...this.connections.keys()]) await this.close(id)
    this.bindings.clear()
    this.statuses.clear()
  }
}

export const pluginManager = new PluginManager()
