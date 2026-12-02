import { randomUUID } from 'node:crypto'
import { getSettings, saveSettings } from '../settings'
import { mcpManager } from '../mcp'
import { pluginManager } from '../plugins/manager'
import { getPlugin, PLUGIN_CATALOG } from '../../shared/plugins'
import { translate } from '../../shared/i18n'
import type { ToolDefinition, ToolOutcome } from './types'
import type { McpServerSettings, PluginState } from '../../shared/types'

function fail(text: string): ToolOutcome {
  return { ok: false, summary: text }
}

function mcpSummary(servers: McpServerSettings[]): string {
  if (!servers.length) return 'MCP server list is empty.'
  return servers
    .map((server) => {
      const target =
        server.transport === 'stdio'
          ? `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
          : server.url ?? ''
      return `- id: ${server.id}\n  name: ${server.name}\n  transport: ${server.transport}\n  target: ${target}\n  enabled: ${server.enabled}`
    })
    .join('\n')
}

function pluginSummary(states: PluginState[]): string {
  return PLUGIN_CATALOG.map((plugin) => {
    const state = states.find((item) => item.id === plugin.id)
    return `- id: ${plugin.id}\n  name: ${plugin.name.en}\n  installed: ${Boolean(
      state?.installed
    )}\n  enabled: ${Boolean(state?.enabled)}`
  }).join('\n')
}

export const manageTools: ToolDefinition[] = [
  {
    name: 'manage_mcp',
    description:
      'Read and edit the list of external MCP servers. Actions: list, add, update, remove, enable, disable. Use this when the user asks to connect, disconnect, change or inspect MCP servers. Never add a server the user did not ask for.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'add', 'update', 'remove', 'enable', 'disable'],
          description: 'Operation to perform'
        },
        id: { type: 'string', description: 'Server id for update/remove/enable/disable' },
        name: { type: 'string', description: 'Human-readable server name' },
        transport: {
          type: 'string',
          enum: ['stdio', 'http', 'sse'],
          description: 'Connection type'
        },
        command: { type: 'string', description: 'Executable for stdio transport' },
        args: { type: 'array', items: { type: 'string' }, description: 'Arguments for stdio' },
        env: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Environment variables for stdio'
        },
        url: { type: 'string', description: 'Server URL for http/sse' },
        headers: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'HTTP headers for http/sse'
        },
        enabled: { type: 'boolean', description: 'Enable or disable the server' }
      },
      required: ['action'],
      additionalProperties: false
    },
    label: (_args, locale) => translate(locale, 'Управляю MCP-серверами'),
    run: async (args): Promise<ToolOutcome> => {
      const settings = getSettings()
      const servers = [...settings.mcpServers]
      const action = String(args.action ?? 'list')

      if (action === 'list') {
        return { ok: true, summary: mcpSummary(servers) }
      }

      const findIndex = (): number => {
        if (typeof args.id === 'string') {
          return servers.findIndex((server) => server.id === args.id)
        }
        if (typeof args.name === 'string') {
          return servers.findIndex(
            (server) => server.name.toLowerCase() === String(args.name).toLowerCase()
          )
        }
        return -1
      }

      if (action === 'add') {
        const name = String(args.name ?? '').trim()
        if (!name) return fail('Server name is required')
        if (servers.some((server) => server.name.toLowerCase() === name.toLowerCase())) {
          return fail('A server with this name already exists')
        }
        const transport =
          args.transport === 'http' || args.transport === 'sse' ? args.transport : 'stdio'
        if (transport === 'stdio' && !args.command) return fail('Command is required for stdio')
        if (transport !== 'stdio' && !args.url) return fail('URL is required for http/sse')

        const server: McpServerSettings = {
          id: randomUUID(),
          name,
          enabled: args.enabled !== false,
          transport,
          command: args.command ? String(args.command) : undefined,
          args: Array.isArray(args.args) ? args.args.map(String) : [],
          env: args.env && typeof args.env === 'object' ? (args.env as Record<string, string>) : {},
          url: args.url ? String(args.url) : undefined,
          headers:
            args.headers && typeof args.headers === 'object'
              ? (args.headers as Record<string, string>)
              : {}
        }
        servers.push(server)
        saveSettings({ mcpServers: servers })
        const statuses = await mcpManager.sync(servers)
        const status = statuses.find((item) => item.id === server.id)
        return {
          ok: true,
          summary: `MCP server “${name}” added${status?.connected ? `, ${status.toolCount} tools available` : '. Connection will be checked in the background.'}`
        }
      }

      const index = findIndex()
      if (index < 0) return fail('Server not found')

      if (action === 'remove') {
        const removed = servers.splice(index, 1)[0]
        saveSettings({ mcpServers: servers })
        await mcpManager.sync(servers)
        return { ok: true, summary: `MCP server “${removed.name}” removed` }
      }

      if (action === 'enable' || action === 'disable') {
        servers[index] = { ...servers[index], enabled: action === 'enable' }
        saveSettings({ mcpServers: servers })
        await mcpManager.sync(servers)
        return {
          ok: true,
          summary: `MCP server “${servers[index].name}” ${action === 'enable' ? 'enabled' : 'disabled'}`
        }
      }

      if (action === 'update') {
        const current = servers[index]
        const transport =
          args.transport === 'stdio' || args.transport === 'http' || args.transport === 'sse'
            ? args.transport
            : current.transport
        const updated: McpServerSettings = {
          ...current,
          name: args.name ? String(args.name) : current.name,
          transport,
          command: args.command !== undefined ? String(args.command) : current.command,
          args: Array.isArray(args.args) ? args.args.map(String) : current.args,
          env:
            args.env && typeof args.env === 'object'
              ? (args.env as Record<string, string>)
              : current.env,
          url: args.url !== undefined ? String(args.url) : current.url,
          headers:
            args.headers && typeof args.headers === 'object'
              ? (args.headers as Record<string, string>)
              : current.headers,
          enabled: typeof args.enabled === 'boolean' ? args.enabled : current.enabled
        }
        servers[index] = updated
        saveSettings({ mcpServers: servers })
        await mcpManager.sync(servers)
        return { ok: true, summary: `MCP server “${updated.name}” updated` }
      }

      return fail(`Unknown action: ${action}`)
    }
  },
  {
    name: 'manage_plugins',
    description:
      'Read, install, uninstall, enable or disable built-in plugins. Plugins are packaged with app updates and work as MCP servers. Actions: list, install, uninstall, enable, disable.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'install', 'uninstall', 'enable', 'disable'],
          description: 'Operation to perform'
        },
        id: {
          type: 'string',
          description: 'Plugin id: weather, currency, wikipedia or holidays'
        }
      },
      required: ['action'],
      additionalProperties: false
    },
    label: (_args, locale) => translate(locale, 'Управляю плагинами'),
    run: async (args): Promise<ToolOutcome> => {
      const settings = getSettings()
      const states = [...settings.plugins]
      const action = String(args.action ?? 'list')
      if (action === 'list') {
        return { ok: true, summary: pluginSummary(states) }
      }

      const id = String(args.id ?? '')
      const plugin = getPlugin(id)
      if (!plugin) return fail(`Plugin not found: ${id}`)
      let state = states.find((item) => item.id === id)
      if (!state) {
        state = { id, installed: false, enabled: false }
        states.push(state)
      }
      if (action === 'install') {
        state.installed = true
        state.enabled = true
      } else if (action === 'uninstall') {
        state.installed = false
        state.enabled = false
      } else if (action === 'enable') {
        if (!state.installed) return fail('Plugin is not installed')
        state.enabled = true
      } else if (action === 'disable') {
        state.enabled = false
      } else {
        return fail(`Unknown action: ${action}`)
      }

      saveSettings({ plugins: states })
      const statuses = await pluginManager.sync(states)
      const status = statuses.find((item) => item.id === id)
      return {
        ok: true,
        summary: `Plugin “${plugin.name.en}”: installed=${Boolean(
          state.installed
        )}, enabled=${Boolean(state.enabled)}${status?.error ? `, error: ${status.error}` : ''}`
      }
    }
  }
]
