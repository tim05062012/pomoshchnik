import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import { randomUUID } from 'node:crypto'
import { addAttachmentFiles } from './attachments'
import { getSettings, saveSettings } from './settings'
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation
} from './store'
import { abortAgentRun, startAgentRun } from './agent/runtime'
import { mcpManager, testMcpServer } from './mcp'
import { listModels, testProvider } from './provider-client'
import { checkForUpdates, getUpdateStatus, installUpdate } from './updater'
import { setSearchSettingsProvider } from './tools/web'
import type {
  AgentEvent,
  AppSettings,
  McpServerSettings,
  ProviderSettings,
  SendMessagePayload
} from '../shared/types'

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

function windowFrom(event: IpcMainInvokeEvent): BrowserWindow | undefined {
  return BrowserWindow.fromWebContents(event.sender) ?? undefined
}

function normalizeMcpForTest(input: McpServerSettings): McpServerSettings {
  return {
    id: input.id || randomUUID(),
    name: input.name || 'MCP',
    enabled: true,
    transport:
      input.transport === 'stdio' || input.transport === 'http' || input.transport === 'sse'
        ? input.transport
        : input.command
          ? 'stdio'
          : 'http',
    command: input.command,
    args: Array.isArray(input.args) ? input.args : [],
    env: input.env ?? {},
    url: input.url,
    headers: input.headers ?? {}
  }
}

export function registerIpc(): void {
  setSearchSettingsProvider(() => {
    const { search } = getSettings()
    return {
      tavilyKey: search.tavilyKey,
      braveKey: search.braveKey,
      searxUrl: search.searxUrl
    }
  })

  mcpManager.setStatusListener((statuses) => {
    broadcast('mcp:status', statuses)
  })

  ipcMain.handle('settings:get', () => getSettings())

  ipcMain.handle('settings:save', (_event, patch: Partial<AppSettings>) => {
    const settings = saveSettings(patch)
    void mcpManager.sync(settings.mcpServers).catch((error) => {
      console.error('MCP sync failed:', error)
    })
    return settings
  })

  ipcMain.handle('settings:pickWorkspace', async (event) => {
    const win = windowFrom(event)
    const result = await dialog.showOpenDialog(win ?? BrowserWindow.getAllWindows()[0], {
      title: 'Выберите рабочую папку',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Выбрать папку'
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('settings:testProvider', async (_event, provider: ProviderSettings) => {
    return testProvider(provider)
  })

  ipcMain.handle('settings:listModels', async (_event, provider: ProviderSettings) => {
    return listModels(provider)
  })

  ipcMain.handle('settings:testMcp', async (_event, config: McpServerSettings) => {
    return testMcpServer(normalizeMcpForTest(config))
  })

  ipcMain.handle('mcp:status', () => mcpManager.getStatuses())

  ipcMain.handle('files:pick', async (event, conversationId: string) => {
    const win = windowFrom(event)
    const result = await dialog.showOpenDialog(win ?? BrowserWindow.getAllWindows()[0], {
      title: 'Прикрепить файлы',
      buttonLabel: 'Прикрепить',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Документы',
          extensions: ['pdf', 'docx', 'xlsx', 'xls', 'pptx', 'txt', 'md', 'csv', 'html']
        },
        {
          name: 'Изображения',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']
        },
        { name: 'Все файлы', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePaths.length) {
      return { added: [], errors: [] }
    }
    return addAttachmentFiles(conversationId, result.filePaths)
  })

  ipcMain.handle(
    'files:addPaths',
    (_event, payload: { conversationId: string; paths: string[] }) => {
      return addAttachmentFiles(payload.conversationId, payload.paths ?? [])
    }
  )

  ipcMain.handle('conversations:list', () => listConversations())
  ipcMain.handle('conversations:create', () => createConversation())
  ipcMain.handle('conversations:get', (_event, id: string) => getConversation(id))
  ipcMain.handle('conversations:delete', (_event, id: string) => deleteConversation(id))
  ipcMain.handle('conversations:rename', (_event, payload: { id: string; title: string }) =>
    renameConversation(payload.id, payload.title)
  )

  ipcMain.handle('chat:send', (event, payload: SendMessagePayload) => {
    const result = startAgentRun(payload, (agentEvent: AgentEvent) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('agent:event', {
          conversationId: payload.conversationId,
          event: agentEvent
        })
      }
    })
    return result
  })

  ipcMain.handle('chat:abort', (_event, conversationId: string) => {
    return abortAgentRun(conversationId)
  })

  ipcMain.handle('shell:openPath', async (_event, target: string) => {
    const error = await shell.openPath(target)
    return { ok: !error, error }
  })

  ipcMain.handle('shell:showInFolder', (_event, target: string) => {
    shell.showItemInFolder(target)
    return true
  })

  ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    try {
      const parsed = new URL(url)
      if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
        return { ok: false, error: 'Ссылка этого типа не поддерживается' }
      }
      await shell.openExternal(url)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('updates:getStatus', () => getUpdateStatus())
  ipcMain.handle('updates:check', () => checkForUpdates())
  ipcMain.handle('updates:install', async () => {
    await Promise.race([
      mcpManager.closeAll(),
      new Promise((resolve) => setTimeout(resolve, 1500))
    ])
    return installUpdate()
  })

  ipcMain.handle('app:info', () => {
    const settings = getSettings()
    return {
      version: app.getVersion(),
      platform: process.platform,
      userData: app.getPath('userData'),
      workspace: settings.workspace,
      hasKey: Boolean(settings.provider.apiKey)
    }
  })
}
