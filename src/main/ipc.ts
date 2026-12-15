import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import { randomUUID } from 'node:crypto'
import { addAttachmentBuffer, addAttachmentFiles } from './attachments'
import { getSettings, saveSettings, switchProvider } from './settings'
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  rewindToMessage,
  searchConversations,
  setPinned,
  updateConversation,
} from './store'
import {
  abortAgentRun,
  isRunActive,
  startAgentRun,
  startRegeneration
} from './agent/runtime'
import { exportConversation } from './chat-export'
import { captureScreen, listWorkspaceTree, previewFile, transcribeAudio, trashFile } from './files'
import { downloadLocalSpeechModel, getLocalSpeechStatus } from './local-speech'
import { saveMeeting, summarizeMeeting } from './meetings'
import { getUsageStats } from './usage'
import {
  getSyncStatus,
  loginCloudAccount,
  registerCloudAccount,
  syncNow
} from './sync'
import {
  chooseMqttSource,
  getMqttChoice,
  getMqttStatus,
  setMqttChoiceListener,
  startMqttSync,
  stopMqttSync,
  syncMqttNow
} from './mqtt-sync'
import { mcpManager, testMcpServer } from './mcp'
import { pluginManager } from './plugins/manager'
import {
  getModelInfo,
  getOpencodeUsage,
  listModelDetails,
  listModels,
  testProvider
} from './provider-client'
import { checkForUpdates, getUpdateStatus, installUpdate } from './updater'
import { completeOAuth, cancelOAuth, setOAuthStatusListener, startOAuth } from './oauth'
import { resolveToolConfirmation, setToolConfirmBroadcaster } from './agent/confirm'
import {
  getKnowledgeStatus,
  invalidateKnowledgeIndex,
  rebuildKnowledgeIndex,
  searchKnowledge,
  warmKnowledgeIndex
} from './rag'
import {
  getCompanionInfo,
  resetCompanionAccess,
  restartCompanionServer,
  rotateCompanionPairingCode
} from './companion'
import type { OAuthProviderId, ProviderPresetId } from '../shared/types'
import { setSearchSettingsProvider } from './tools/web'
import { translate } from '../shared/i18n'
import type {
  AgentEvent,
  AppSettings,
  LocalSpeechModelId,
  LocalSpeechProgress,
  McpServerSettings,
  ProviderSettings,
  SendMessagePayload
} from '../shared/types'

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

let localSpeechDownload: Promise<Awaited<ReturnType<typeof downloadLocalSpeechModel>>> | null =
  null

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
  pluginManager.setStatusListener((statuses) => {
    broadcast('plugins:status', statuses)
  })
  setOAuthStatusListener((status) => {
    broadcast('oauth:status', status)
  })
  setMqttChoiceListener((state) => {
    broadcast('sync:choice', state)
  })
  setToolConfirmBroadcaster((request) => {
    broadcast('tool:confirm', request)
  })
  ipcMain.handle('tool:confirm:response', (_event, id: string, allowed: boolean) => {
    resolveToolConfirmation(id, allowed)
    return true
  })

  ipcMain.handle('settings:get', () => getSettings())

  ipcMain.handle('settings:switchProvider', (_event, presetId: ProviderPresetId) => {
    return switchProvider(presetId)
  })

  ipcMain.handle('oauth:start', (_event, presetId: ProviderPresetId) => {
    return startOAuth(presetId)
  })

  ipcMain.handle(
    'oauth:complete',
    (_event, payload: { presetId: ProviderPresetId; code: string; state?: string }) => {
      return completeOAuth(payload.presetId, payload.code, payload.state)
    }
  )

  ipcMain.handle('oauth:cancel', (_event, provider: OAuthProviderId) => {
    cancelOAuth(provider)
    return true
  })

  ipcMain.handle('settings:save', (_event, patch: Partial<AppSettings>) => {
    const previous = getSettings()
    const settings = saveSettings(patch)
    if (
      settings.workspace !== previous.workspace ||
      settings.knowledge.enabled !== previous.knowledge.enabled
    ) {
      invalidateKnowledgeIndex()
      if (settings.knowledge.enabled) {
        setTimeout(() => warmKnowledgeIndex(), 300)
      }
    }
    if (settings.sync.enabled && settings.sync.mode === 'mqtt') {
      startMqttSync()
    } else {
      stopMqttSync()
    }
    if (
      settings.companion.enabled !== previous.companion.enabled ||
      settings.companion.port !== previous.companion.port
    ) {
      void restartCompanionServer().catch((error) => {
        console.error('Companion server restart failed:', error)
      })
    }
    void mcpManager.sync(settings.mcpServers).catch((error) => {
      console.error('MCP sync failed:', error)
    })
    void pluginManager.sync(settings.plugins).catch((error) => {
      console.error('Plugin sync failed:', error)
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

  ipcMain.handle(
    'settings:testProvider',
    async (_event, provider: ProviderSettings, locale: 'ru' | 'en' = 'ru') => {
      return testProvider(provider, locale)
    }
  )

  ipcMain.handle(
    'settings:listModels',
    async (_event, provider: ProviderSettings, locale: 'ru' | 'en' = 'ru') => {
      return listModels(provider, locale)
    }
  )

  ipcMain.handle(
    'settings:listModelDetails',
    async (_event, provider: ProviderSettings, locale: 'ru' | 'en' = 'ru') => {
      return listModelDetails(provider, locale)
    }
  )

  ipcMain.handle('settings:modelInfo', () => getModelInfo(getSettings().provider))
  ipcMain.handle('settings:opencodeUsage', (_event, provider: ProviderSettings) =>
    getOpencodeUsage(provider)
  )
  ipcMain.handle('stats:usage', (_event, model: string) => getUsageStats(model))

  ipcMain.handle('sync:status', () =>
    getSettings().sync.mode === 'mqtt' ? getMqttStatus() : getSyncStatus()
  )
  ipcMain.handle('sync:now', () =>
    getSettings().sync.mode === 'mqtt' ? syncMqttNow() : syncNow()
  )
  ipcMain.handle('sync:choice', () =>
    getSettings().sync.mode === 'mqtt'
      ? getMqttChoice()
      : { open: false, devices: [], requestedAt: 0 }
  )
  ipcMain.handle('sync:choose', (_event, source: string) => chooseMqttSource(source))
  ipcMain.handle('sync:register', () => registerCloudAccount())
  ipcMain.handle('sync:login', () => loginCloudAccount())
  ipcMain.handle('sync:pickFolder', async (event) => {
    const win = windowFrom(event)
    const result = await dialog.showOpenDialog(win ?? BrowserWindow.getAllWindows()[0], {
      title: 'Выберите папку синхронизации',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Выбрать папку'
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('companion:info', () => getCompanionInfo())
  ipcMain.handle('companion:rotate', () => rotateCompanionPairingCode())
  ipcMain.handle('companion:reset', () => resetCompanionAccess())

  ipcMain.handle('knowledge:status', () => getKnowledgeStatus())
  ipcMain.handle('knowledge:rebuild', async () => {
    const promise = rebuildKnowledgeIndex()
    if (getSettings().knowledge.scope === 'system') {
      void promise.catch((error) => {
        console.error('Knowledge rebuild failed:', error)
      })
      return getKnowledgeStatus()
    }
    return promise
  })
  ipcMain.handle(
    'knowledge:search',
    (_event, payload: { query: string; limit?: number }) =>
      searchKnowledge(payload.query ?? '', payload.limit ?? 4)
  )

  ipcMain.handle('settings:testMcp', async (_event, config: McpServerSettings) => {
    return testMcpServer(normalizeMcpForTest(config))
  })

  ipcMain.handle('mcp:status', () => mcpManager.getStatuses())
  ipcMain.handle('plugins:status', () => pluginManager.getStatuses())
  ipcMain.handle(
    'plugins:set',
    async (
      _event,
      payload: { id: string; installed?: boolean; enabled?: boolean }
    ) => {
      const settings = getSettings()
      const states = [...settings.plugins]
      let state = states.find((item) => item.id === payload.id)
      if (!state) {
        state = { id: payload.id, installed: false, enabled: false }
        states.push(state)
      }
      if (typeof payload.installed === 'boolean') {
        state.installed = payload.installed
        if (!payload.installed) state.enabled = false
      }
      if (typeof payload.enabled === 'boolean') {
        state.enabled = payload.enabled
        if (payload.enabled) state.installed = true
      }
      const saved = saveSettings({ plugins: states })
      return pluginManager.sync(saved.plugins)
    }
  )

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

  ipcMain.handle(
    'files:addBuffer',
    (
      _event,
      payload: {
        conversationId: string
        data: ArrayBuffer
        name: string
        mime: string
      }
    ) => {
      return addAttachmentBuffer(
        payload.conversationId,
        new Uint8Array(payload.data),
        payload.name,
        payload.mime
      )
    }
  )

  ipcMain.handle('files:tree', (_event, query: string) => listWorkspaceTree(query ?? ''))

  ipcMain.handle('files:preview', async (_event, target: string) => {
    return previewFile(target, getSettings().ui.locale)
  })

  ipcMain.handle('files:trash', (_event, target: string) => trashFile(target))

  ipcMain.handle('screenshots:capture', async (event, conversationId: string) => {
    return captureScreen(conversationId, windowFrom(event) ?? null)
  })

  ipcMain.handle('voice:localStatus', () => getLocalSpeechStatus())
  ipcMain.handle('voice:localDownload', (_event, model: LocalSpeechModelId) => {
    if (!localSpeechDownload) {
      localSpeechDownload = downloadLocalSpeechModel(model, (progress: LocalSpeechProgress) => {
        broadcast('voice:localProgress', progress)
      }).finally(() => {
        localSpeechDownload = null
      })
    }
    return localSpeechDownload
  })

  ipcMain.handle('voice:transcribe',
    (
      _event,
      payload: { data: ArrayBuffer; mime: string; language: 'auto' | 'ru' | 'en' }
    ) => {
      return transcribeAudio(
        new Uint8Array(payload.data),
        payload.mime || 'audio/webm',
        payload.language ?? 'auto'
      )
    }
  )

  ipcMain.handle(
    'meetings:transcribe',
    (
      _event,
      payload: { data: ArrayBuffer; mime: string; language: 'auto' | 'ru' | 'en' }
    ) => {
      return transcribeAudio(
        new Uint8Array(payload.data),
        payload.mime || 'audio/webm',
        payload.language ?? 'auto'
      )
    }
  )

  ipcMain.handle(
    'meetings:summarize',
    (_event, payload: { transcript: string; locale: 'ru' | 'en' }) =>
      summarizeMeeting(payload.transcript ?? '', payload.locale ?? 'ru')
  )

  ipcMain.handle(
    'meetings:save',
    (
      _event,
      payload: {
        title: string
        transcript: string
        summary?: string
        startedAt: number
        endedAt: number
      }
    ) => saveMeeting(payload)
  )

  ipcMain.handle('conversations:list', () => listConversations())
  ipcMain.handle('conversations:search', (_event, query: string) =>
    searchConversations(query ?? '')
  )
  ipcMain.handle('conversations:create', () => createConversation())
  ipcMain.handle('conversations:get', (_event, id: string) => getConversation(id))
  ipcMain.handle('conversations:delete', (_event, id: string) => {
    const settings = getSettings()
    const deletedChats: Record<string, number> = {
      ...(settings.sync.deletedChats ?? {}),
      [id]: Date.now()
    }
    saveSettings({
      sync: { ...settings.sync, deletedChats, localUpdatedAt: Date.now() }
    })
    const ok = deleteConversation(id)
    if (settings.sync.enabled && settings.sync.mode === 'mqtt') {
      void syncMqttNow()
    }
    return ok
  })
  ipcMain.handle('conversations:rename', (_event, payload: { id: string; title: string }) =>
    renameConversation(payload.id, payload.title)
  )
  ipcMain.handle(
    'conversations:pin',
    (_event, payload: { id: string; pinned: boolean }) =>
      setPinned(payload.id, payload.pinned)
  )
  ipcMain.handle(
    'conversations:meta',
    (
      _event,
      payload: {
        id: string
        folder?: string
        tags?: string[]
        archived?: boolean
      }
    ) => updateConversation(payload.id, payload)
  )
  ipcMain.handle(
    'conversations:export',
    (_event, payload: { id: string; format: 'docx' | 'pdf' }) =>
      exportConversation(payload.id, payload.format, getSettings().ui.locale)
  )
  ipcMain.handle('conversations:rewind', (_event, payload: { id: string; messageId: string }) => {
    if (isRunActive(payload.id)) {
      abortAgentRun(payload.id)
      return {
        ok: false,
        error: translate(getSettings().ui.locale, 'Сначала остановите текущий ответ')
      }
    }
    const result = rewindToMessage(payload.id, payload.messageId)
    return result
      ? { ok: true, conversation: result.conversation, message: result.message }
      : { ok: false, error: 'Сообщение не найдено' }
  })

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

  ipcMain.handle('chat:regenerate', (event, conversationId: string) => {
    return startRegeneration(conversationId, (agentEvent: AgentEvent) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('agent:event', { conversationId, event: agentEvent })
      }
    })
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
      Promise.allSettled([mcpManager.closeAll(), pluginManager.closeAll()]),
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
