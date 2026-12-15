import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AgentEventEnvelope,
  AppInfo,
  AppSettings,
  AttachmentRef,
  CompanionInfo,
  ChatMessage,
  Conversation,
  ConversationMeta,
  FileEntry,
  FilePreview,
  GeneratedFile,
  KnowledgeHit,
  KnowledgeStatus,
  LocalSpeechModelId,
  LocalSpeechProgress,
  LocalSpeechStatus,
  McpServerSettings,
  McpServerStatus,
  MeetingSaveResult,
  MeetingSummaryResult,
  ModelInfo,
  OAuthProviderId,
  OAuthStartResult,
  OAuthStatus,
  PluginStatus,
  ProviderPresetId,
  ProviderSettings,
  ProviderTestResult,
  SendMessagePayload,
  SendMessageResult,
  SyncChoiceState,
  SyncStatus,
  ToolConfirmRequest,
  TranscriptionResult,
  UpdateStatus
} from '../shared/types'

const api = {
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:save', patch),
  switchProvider: (presetId: ProviderPresetId): Promise<ProviderSettings> =>
    ipcRenderer.invoke('settings:switchProvider', presetId),
  oauthStart: (presetId: ProviderPresetId): Promise<OAuthStartResult> =>
    ipcRenderer.invoke('oauth:start', presetId),
  oauthComplete: (
    presetId: ProviderPresetId,
    code: string,
    state?: string
  ): Promise<OAuthStartResult> =>
    ipcRenderer.invoke('oauth:complete', { presetId, code, state }),
  oauthCancel: (provider: OAuthProviderId): Promise<boolean> =>
    ipcRenderer.invoke('oauth:cancel', provider),
  onOAuthStatus: (callback: (status: OAuthStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: OAuthStatus): void => {
      callback(status)
    }
    ipcRenderer.on('oauth:status', listener)
    return () => ipcRenderer.removeListener('oauth:status', listener)
  },
  pickWorkspace: (): Promise<string | null> => ipcRenderer.invoke('settings:pickWorkspace'),
  testProvider: (
    provider: ProviderSettings,
    locale: 'ru' | 'en' = 'ru'
  ): Promise<ProviderTestResult> =>
    ipcRenderer.invoke('settings:testProvider', provider, locale),
  listModels: (provider: ProviderSettings, locale: 'ru' | 'en' = 'ru'): Promise<string[]> =>
    ipcRenderer.invoke('settings:listModels', provider, locale),
  getOpencodeUsage: (
    provider: ProviderSettings
  ): Promise<Record<string, { percent: number; status: string; resetsAt?: string }> | null> =>
    ipcRenderer.invoke('settings:opencodeUsage', provider),
  getUsageStats: (
    model: string
  ): Promise<{
    chats: number
    messages: number
    inputTokens: number
    outputTokens: number
    cost: number
    model: string
  }> => ipcRenderer.invoke('stats:usage', model),
  listModelDetails: (
    provider: ProviderSettings,
    locale: 'ru' | 'en' = 'ru'
  ): Promise<ModelInfo[]> =>
    ipcRenderer.invoke('settings:listModelDetails', provider, locale),
  getModelInfo: (): Promise<ModelInfo> => ipcRenderer.invoke('settings:modelInfo'),

  onToolConfirm: (callback: (request: ToolConfirmRequest) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: ToolConfirmRequest): void => {
      callback(request)
    }
    ipcRenderer.on('tool:confirm', listener)
    return () => ipcRenderer.removeListener('tool:confirm', listener)
  },
  respondToolConfirm: (id: string, allowed: boolean): Promise<boolean> =>
    ipcRenderer.invoke('tool:confirm:response', id, allowed),
  getSyncStatus: (): Promise<SyncStatus> => ipcRenderer.invoke('sync:status'),
  getSyncChoice: (): Promise<SyncChoiceState> => ipcRenderer.invoke('sync:choice'),
  syncChoose: (source: string): Promise<void> => ipcRenderer.invoke('sync:choose', source),
  onSyncChoice: (callback: (state: SyncChoiceState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: SyncChoiceState): void => {
      callback(state)
    }
    ipcRenderer.on('sync:choice', listener)
    return () => ipcRenderer.removeListener('sync:choice', listener)
  },
  syncNow: (): Promise<SyncStatus> => ipcRenderer.invoke('sync:now'),
  registerSyncAccount: (): Promise<SyncStatus> => ipcRenderer.invoke('sync:register'),
  loginSyncAccount: (): Promise<SyncStatus> => ipcRenderer.invoke('sync:login'),
  pickSyncFolder: (): Promise<string | null> => ipcRenderer.invoke('sync:pickFolder'),

  getCompanionInfo: (): Promise<CompanionInfo> => ipcRenderer.invoke('companion:info'),
  rotateCompanionCode: (): Promise<CompanionInfo> => ipcRenderer.invoke('companion:rotate'),
  resetCompanionAccess: (): Promise<CompanionInfo> => ipcRenderer.invoke('companion:reset'),

  getKnowledgeStatus: (): Promise<KnowledgeStatus> =>
    ipcRenderer.invoke('knowledge:status'),
  rebuildKnowledge: (): Promise<KnowledgeStatus> =>
    ipcRenderer.invoke('knowledge:rebuild'),
  searchKnowledge: (query: string, limit = 4): Promise<KnowledgeHit[]> =>
    ipcRenderer.invoke('knowledge:search', { query, limit }),
  testMcp: (config: McpServerSettings): Promise<McpServerStatus> =>
    ipcRenderer.invoke('settings:testMcp', config),
  getMcpStatus: (): Promise<McpServerStatus[]> => ipcRenderer.invoke('mcp:status'),
  getPluginStatus: (): Promise<PluginStatus[]> => ipcRenderer.invoke('plugins:status'),
  setPluginState: (payload: {
    id: string
    installed?: boolean
    enabled?: boolean
  }): Promise<PluginStatus[]> => ipcRenderer.invoke('plugins:set', payload),
  onPluginsStatus: (callback: (statuses: PluginStatus[]) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, statuses: PluginStatus[]): void => {
      callback(statuses)
    }
    ipcRenderer.on('plugins:status', listener)
    return () => ipcRenderer.removeListener('plugins:status', listener)
  },

  pickFiles: (conversationId: string): Promise<{ added: AttachmentRef[]; errors: string[] }> =>
    ipcRenderer.invoke('files:pick', conversationId),
  addFiles: (
    conversationId: string,
    paths: string[]
  ): Promise<{ added: AttachmentRef[]; errors: string[] }> =>
    ipcRenderer.invoke('files:addPaths', { conversationId, paths }),
  addFileBuffer: (
    conversationId: string,
    data: ArrayBuffer,
    name: string,
    mime: string
  ): Promise<{ added: AttachmentRef | null; error?: string }> =>
    ipcRenderer.invoke('files:addBuffer', { conversationId, data, name, mime }),
  listFiles: (query = ''): Promise<FileEntry[]> => ipcRenderer.invoke('files:tree', query),
  previewFile: (target: string): Promise<FilePreview> =>
    ipcRenderer.invoke('files:preview', target),
  trashFile: (target: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('files:trash', target),
  captureScreen: (
    conversationId: string
  ): Promise<{ added: AttachmentRef | null; error?: string }> =>
    ipcRenderer.invoke('screenshots:capture', conversationId),
  getLocalSpeechStatus: (): Promise<LocalSpeechStatus> =>
    ipcRenderer.invoke('voice:localStatus'),
  downloadLocalSpeechModel: (model: LocalSpeechModelId): Promise<LocalSpeechStatus> =>
    ipcRenderer.invoke('voice:localDownload', model),
  onLocalSpeechProgress: (
    callback: (progress: LocalSpeechProgress) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      progress: LocalSpeechProgress
    ): void => {
      callback(progress)
    }
    ipcRenderer.on('voice:localProgress', listener)
    return () => ipcRenderer.removeListener('voice:localProgress', listener)
  },
  transcribe: (
    data: ArrayBuffer,
    mime: string,
    language: 'auto' | 'ru' | 'en'
  ): Promise<TranscriptionResult> =>
    ipcRenderer.invoke('voice:transcribe', { data, mime, language }),
  transcribeMeeting: (
    data: ArrayBuffer,
    mime: string,
    language: 'auto' | 'ru' | 'en'
  ): Promise<TranscriptionResult> =>
    ipcRenderer.invoke('meetings:transcribe', { data, mime, language }),
  summarizeMeeting: (
    transcript: string,
    locale: 'ru' | 'en'
  ): Promise<MeetingSummaryResult> =>
    ipcRenderer.invoke('meetings:summarize', { transcript, locale }),
  saveMeeting: (payload: {
    title: string
    transcript: string
    summary?: string
    startedAt: number
    endedAt: number
  }): Promise<MeetingSaveResult> => ipcRenderer.invoke('meetings:save', payload),
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),

  listConversations: (): Promise<ConversationMeta[]> =>
    ipcRenderer.invoke('conversations:list'),
  searchConversations: (query: string): Promise<ConversationMeta[]> =>
    ipcRenderer.invoke('conversations:search', query),
  createConversation: (): Promise<ConversationMeta> =>
    ipcRenderer.invoke('conversations:create'),
  getConversation: (id: string): Promise<Conversation | null> =>
    ipcRenderer.invoke('conversations:get', id),
  deleteConversation: (id: string): Promise<boolean> =>
    ipcRenderer.invoke('conversations:delete', id),
  renameConversation: (id: string, title: string): Promise<ConversationMeta | null> =>
    ipcRenderer.invoke('conversations:rename', { id, title }),
  pinConversation: (id: string, pinned: boolean): Promise<ConversationMeta | null> =>
    ipcRenderer.invoke('conversations:pin', { id, pinned }),
  updateConversationMeta: (payload: {
    id: string
    folder?: string
    tags?: string[]
    archived?: boolean
  }): Promise<ConversationMeta | null> =>
    ipcRenderer.invoke('conversations:meta', payload),
  exportConversation: (
    id: string,
    format: 'docx' | 'pdf'
  ): Promise<{ ok: boolean; file?: GeneratedFile; error?: string }> =>
    ipcRenderer.invoke('conversations:export', { id, format }),
  rewindConversation: (
    id: string,
    messageId: string
  ): Promise<{
    ok: boolean
    conversation?: Conversation
    message?: ChatMessage
    error?: string
  }> => ipcRenderer.invoke('conversations:rewind', { id, messageId }),

  sendMessage: (payload: SendMessagePayload): Promise<SendMessageResult> =>
    ipcRenderer.invoke('chat:send', payload),
  abort: (conversationId: string): Promise<boolean> =>
    ipcRenderer.invoke('chat:abort', conversationId),
  regenerate: (conversationId: string): Promise<SendMessageResult> =>
    ipcRenderer.invoke('chat:regenerate', conversationId),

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
