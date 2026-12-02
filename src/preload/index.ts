import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AgentEventEnvelope,
  AppInfo,
  AppSettings,
  AttachmentRef,
  Conversation,
  ConversationMeta,
  McpServerSettings,
  McpServerStatus,
  ProviderSettings,
  ProviderTestResult,
  SendMessagePayload,
  SendMessageResult,
  UpdateStatus
} from '../shared/types'

const api = {
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:save', patch),
  pickWorkspace: (): Promise<string | null> => ipcRenderer.invoke('settings:pickWorkspace'),
  testProvider: (provider: ProviderSettings): Promise<ProviderTestResult> =>
    ipcRenderer.invoke('settings:testProvider', provider),
  listModels: (provider: ProviderSettings): Promise<string[]> =>
    ipcRenderer.invoke('settings:listModels', provider),
  testMcp: (config: McpServerSettings): Promise<McpServerStatus> =>
    ipcRenderer.invoke('settings:testMcp', config),
  getMcpStatus: (): Promise<McpServerStatus[]> => ipcRenderer.invoke('mcp:status'),

  pickFiles: (conversationId: string): Promise<{ added: AttachmentRef[]; errors: string[] }> =>
    ipcRenderer.invoke('files:pick', conversationId),
  addFiles: (
    conversationId: string,
    paths: string[]
  ): Promise<{ added: AttachmentRef[]; errors: string[] }> =>
    ipcRenderer.invoke('files:addPaths', { conversationId, paths }),
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),

  listConversations: (): Promise<ConversationMeta[]> =>
    ipcRenderer.invoke('conversations:list'),
  createConversation: (): Promise<ConversationMeta> =>
    ipcRenderer.invoke('conversations:create'),
  getConversation: (id: string): Promise<Conversation | null> =>
    ipcRenderer.invoke('conversations:get', id),
  deleteConversation: (id: string): Promise<boolean> =>
    ipcRenderer.invoke('conversations:delete', id),
  renameConversation: (id: string, title: string): Promise<ConversationMeta | null> =>
    ipcRenderer.invoke('conversations:rename', { id, title }),

  sendMessage: (payload: SendMessagePayload): Promise<SendMessageResult> =>
    ipcRenderer.invoke('chat:send', payload),
  abort: (conversationId: string): Promise<boolean> =>
    ipcRenderer.invoke('chat:abort', conversationId),

  onAgentEvent: (callback: (payload: AgentEventEnvelope) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: AgentEventEnvelope): void => {
      callback(payload)
    }
    ipcRenderer.on('agent:event', listener)
    return () => ipcRenderer.removeListener('agent:event', listener)
  },
  onMcpStatus: (callback: (statuses: McpServerStatus[]) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, statuses: McpServerStatus[]): void => {
      callback(statuses)
    }
    ipcRenderer.on('mcp:status', listener)
    return () => ipcRenderer.removeListener('mcp:status', listener)
  },

  getUpdateStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke('updates:getStatus'),
  checkForUpdates: (): Promise<UpdateStatus> => ipcRenderer.invoke('updates:check'),
  installUpdate: (): Promise<boolean> => ipcRenderer.invoke('updates:install'),
  onUpdateStatus: (callback: (status: UpdateStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus): void => {
      callback(status)
    }
    ipcRenderer.on('updates:status', listener)
    return () => ipcRenderer.removeListener('updates:status', listener)
  },

  openPath: (target: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('shell:openPath', target),
  showInFolder: (target: string): Promise<boolean> =>
    ipcRenderer.invoke('shell:showInFolder', target),
  openExternal: (url: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('shell:openExternal', url),

  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke('app:info')
}

export type PreloadApi = typeof api

contextBridge.exposeInMainWorld('api', api)
