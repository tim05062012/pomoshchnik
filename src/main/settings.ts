import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { dirname } from 'node:path'
import { defaultWorkspace, ensureDir, settingsFile } from './paths'
import {
  defaultProviderForPreset,
  getProviderPreset
} from '../shared/providers'
import { PLUGIN_CATALOG } from '../shared/plugins'
import type {
  AppSettings,
  ChatSettings,
  CompanionSettings,
  ComputerSettings,
  KnowledgeSettings,
  SyncSettings,
  McpServerSettings,
  OAuthTokens,
  PluginState,
  ProviderPresetId,
  ProviderSettings,
  UiSettings,
  VoiceSettings
} from '../shared/types'

const DEFAULT_SETTINGS: AppSettings = {
  provider: defaultProviderForPreset('openai-chatgpt'),
  providerProfiles: {},
  search: {
    tavilyKey: '',
    braveKey: '',
    searxUrl: ''
  },
  workspace: '',
  mcpServers: [],
  plugins: [],
  voice: {
    transcriptionModel: '',
    language: 'auto',
    engine: 'local',
    localModel: 'base',
    baseUrl: '',
    apiKey: ''
  },
  knowledge: {
    enabled: true,
    maxResults: 4,
    scope: 'system'
  },
  companion: {
    enabled: false,
    port: 47821
  },
  chat: {
    insultGuard: true,
    blockMinutes: 10,
    contextStrategy: 'trim'
  },
  terminal: {
    enabled: true,
    confirmMode: 'dangerous',
    timeoutSeconds: 60
  },
  computer: {
    enabled: true,
    confirmMode: 'run'
  },
  sync: {
    enabled: false,
    mode: 'folder',
    folder: '',
    passphrase: '',
    serverUrl: '',
    email: '',
    password: '',
    token: '',
    kdfSalt: '',
    lastVersion: 0,
    mqttUrl: 'wss://broker.hivemq.com:8884/mqtt',
    mqttCode: '',
    mqttDeviceId: '',
    mqttDeviceName: '',
    knownDevices: [],
    lastDecisionAt: 0,
    deletedChats: {}
  },
  ui: {
    fontSize: 'normal',
    theme: 'light',
    locale: 'en'
  },
  onboardingDone: false
}

let cached: AppSettings | null = null

function encryptSecret(value: string): string {
  if (!value) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(value).toString('base64')
    }
  } catch {
    // ignore
  }
  return 'plain:' + Buffer.from(value, 'utf8').toString('base64')
}

function decryptSecret(value: unknown): string {
  if (typeof value !== 'string' || value === '') return ''
  if (value.startsWith('enc:')) {
    try {
      return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'))
    } catch {
      return ''
    }
  }
  if (value.startsWith('plain:')) {
    return Buffer.from(value.slice(6), 'base64').toString('utf8')
  }
  return value
}

function normalizeOAuth(raw: unknown): OAuthTokens | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const value = raw as Partial<OAuthTokens>
  if (typeof value.accessToken !== 'string' || !value.accessToken) return undefined
  return {
    accessToken: decryptSecret(value.accessToken),
    refreshToken: value.refreshToken
      ? decryptSecret(value.refreshToken)
      : undefined,
    expiresAt:
      typeof value.expiresAt === 'number' && value.expiresAt > 0
        ? value.expiresAt
        : undefined,
    clientId: typeof value.clientId === 'string' ? value.clientId : undefined,
    email: typeof value.email === 'string' ? value.email : undefined,
    accountId: typeof value.accountId === 'string' ? value.accountId : undefined,
    orgId: typeof value.orgId === 'string' ? value.orgId : undefined,
    scope: typeof value.scope === 'string' ? value.scope : undefined
  }
}

function normalizeProvider(raw: unknown): ProviderSettings {
  const p = (raw ?? {}) as Partial<ProviderSettings>
  const preset = getProviderPreset(p.presetId ?? DEFAULT_SETTINGS.provider.presetId)
  const oauth = normalizeOAuth(p.oauth)
  const authMethod =
    p.authMethod === 'oauth'
      ? 'oauth'
      : p.authMethod === 'apiKey'
        ? 'apiKey'
        : oauth
          ? 'oauth'
          : 'apiKey'
  return {
    presetId: preset.id,
    baseUrl: typeof p.baseUrl === 'string' ? p.baseUrl : preset.baseUrl,
    apiKey: decryptSecret(p.apiKey),
    model: typeof p.model === 'string' && p.model ? p.model : (preset.models[0] ?? ''),
    temperature:
      typeof p.temperature === 'number' && p.temperature >= 0 && p.temperature <= 2
        ? p.temperature
        : DEFAULT_SETTINGS.provider.temperature,
    authMethod,
    oauth,
    contextWindow:
      typeof p.contextWindow === 'number' &&
      Number.isFinite(p.contextWindow) &&
      p.contextWindow >= 1000 &&
      p.contextWindow <= 10_000_000
        ? Math.round(p.contextWindow)
        : undefined,
    projectId:
      typeof p.projectId === 'string' && p.projectId.trim()
        ? p.projectId.trim()
        : undefined
  }
}

function normalizeProfiles(raw: unknown): Record<string, ProviderSettings> {
  if (!raw || typeof raw !== 'object') return {}
  const result: Record<string, ProviderSettings> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const candidate = value as Partial<ProviderSettings>
    const provider = normalizeProvider({
      ...candidate,
      presetId: candidate.presetId ?? (key as ProviderPresetId)
    })
    result[provider.presetId] = provider
  }
  return result
}

function encryptProvider(provider: ProviderSettings): ProviderSettings {
  return {
    ...provider,
    apiKey: encryptSecret(provider.apiKey),
    oauth: provider.oauth
      ? {
          ...provider.oauth,
          accessToken: encryptSecret(provider.oauth.accessToken),
          refreshToken: provider.oauth.refreshToken
            ? encryptSecret(provider.oauth.refreshToken)
            : undefined
        }
      : undefined
  }
}

function normalizeMcpServers(raw: unknown): McpServerSettings[] {
  if (!Array.isArray(raw)) return []
  const result: McpServerSettings[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const s = item as Partial<McpServerSettings>
    const name = typeof s.name === 'string' && s.name.trim() ? s.name.trim() : 'MCP'
    const transport =
      s.transport === 'stdio' || s.transport === 'http' || s.transport === 'sse'
        ? s.transport
        : s.command
          ? 'stdio'
          : 'http'
    if (transport === 'stdio' && !s.command) continue
    if (transport !== 'stdio' && !s.url) continue
    result.push({
      id: typeof s.id === 'string' && s.id ? s.id : randomUUID(),
      name,
      enabled: s.enabled !== false,
      transport,
      command: typeof s.command === 'string' ? s.command : undefined,
      args: Array.isArray(s.args) ? s.args.filter((a): a is string => typeof a === 'string') : [],
      env: s.env && typeof s.env === 'object' ? (s.env as Record<string, string>) : {},
      url: typeof s.url === 'string' ? s.url : undefined,
      headers:
        s.headers && typeof s.headers === 'object'
          ? (s.headers as Record<string, string>)
          : {}
    })
  }
  return result
}

function normalizePlugins(raw: unknown): PluginState[] {
  if (!Array.isArray(raw)) return []
  const known = new Set(PLUGIN_CATALOG.map((plugin) => plugin.id))
  const seen = new Set<string>()
  const result: PluginState[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const state = item as Partial<PluginState>
    if (typeof state.id !== 'string' || !known.has(state.id) || seen.has(state.id)) continue
    seen.add(state.id)
    result.push({
      id: state.id,
      installed: state.installed !== false,
      enabled: state.enabled !== false
    })
  }
  return result
}

function normalizeVoice(raw: unknown): VoiceSettings {
  const voice = (raw ?? {}) as Partial<VoiceSettings>
  return {
    transcriptionModel:
      typeof voice.transcriptionModel === 'string' ? voice.transcriptionModel : '',
    language:
      voice.language === 'ru' || voice.language === 'en' ? voice.language : 'auto',
    engine: voice.engine === 'cloud' ? 'cloud' : 'local',
    localModel:
      voice.localModel === 'tiny' || voice.localModel === 'small'
        ? voice.localModel
        : 'base',
    baseUrl: typeof voice.baseUrl === 'string' ? voice.baseUrl.trim() : '',
    apiKey: typeof voice.apiKey === 'string' ? voice.apiKey : ''
  }
}

function normalizeKnowledge(raw: unknown): KnowledgeSettings {
  const value = (raw ?? {}) as Partial<KnowledgeSettings>
  return {
    enabled: value.enabled !== false,
    maxResults:
      typeof value.maxResults === 'number' && value.maxResults >= 1 && value.maxResults <= 12
        ? Math.round(value.maxResults)
        : DEFAULT_SETTINGS.knowledge.maxResults,
    scope: value.scope === 'workspace' ? 'workspace' : 'system'
  }
}

function normalizeChat(raw: unknown): ChatSettings {
  const value = (raw ?? {}) as Partial<ChatSettings>
  return {
    insultGuard: value.insultGuard !== false,
    blockMinutes:
      typeof value.blockMinutes === 'number' &&
      value.blockMinutes >= 1 &&
      value.blockMinutes <= 240
        ? Math.round(value.blockMinutes)
        : DEFAULT_SETTINGS.chat.blockMinutes,
    contextStrategy: value.contextStrategy === 'summary' ? 'summary' : 'trim'
  }
}

function normalizeSync(raw: unknown): SyncSettings {
  const value = (raw ?? {}) as Partial<SyncSettings>
  return {
    enabled: value.enabled === true,
    mode:
      value.mode === 'cloud' ? 'cloud' : value.mode === 'mqtt' ? 'mqtt' : 'folder',
    folder: typeof value.folder === 'string' ? value.folder : '',
    passphrase:
      typeof value.passphrase === 'string' ? decryptSecret(value.passphrase) : '',
    serverUrl: typeof value.serverUrl === 'string' ? value.serverUrl : '',
    email: typeof value.email === 'string' ? value.email : '',
    password:
      typeof value.password === 'string' ? decryptSecret(value.password) : '',
    token: typeof value.token === 'string' ? decryptSecret(value.token) : '',
    kdfSalt: typeof value.kdfSalt === 'string' ? value.kdfSalt : '',
    lastVersion:
      typeof value.lastVersion === 'number' && value.lastVersion >= 0
        ? value.lastVersion
        : 0,
    mqttUrl:
      typeof value.mqttUrl === 'string' && value.mqttUrl
        ? value.mqttUrl
        : 'wss://broker.hivemq.com:8884/mqtt',
    mqttCode:
      typeof value.mqttCode === 'string' ? decryptSecret(value.mqttCode) : '',
    mqttDeviceId:
      typeof value.mqttDeviceId === 'string' ? value.mqttDeviceId : '',
    mqttDeviceName:
      typeof value.mqttDeviceName === 'string' ? value.mqttDeviceName : '',
    knownDevices: Array.isArray(value.knownDevices)
      ? value.knownDevices.filter((item): item is string => typeof item === 'string')
      : [],
    lastDecisionAt:
      typeof value.lastDecisionAt === 'number' && value.lastDecisionAt > 0
        ? value.lastDecisionAt
        : 0,
    deletedChats:
      value.deletedChats && typeof value.deletedChats === 'object'
        ? Object.fromEntries(
            Object.entries(value.deletedChats).filter(
              ([id, at]) => typeof id === 'string' && typeof at === 'number' && at > 0
            )
          )
        : {},
    lastSyncAt:
      typeof value.lastSyncAt === 'number' && value.lastSyncAt > 0
        ? value.lastSyncAt
        : undefined,
    localUpdatedAt:
      typeof value.localUpdatedAt === 'number' && value.localUpdatedAt > 0
        ? value.localUpdatedAt
        : undefined
  }
}

function normalizeCompanion(raw: unknown): CompanionSettings {
  const value = (raw ?? {}) as Partial<CompanionSettings>
  return {
    enabled: value.enabled === true,
    port:
      typeof value.port === 'number' && value.port >= 1024 && value.port <= 65535
        ? Math.round(value.port)
        : DEFAULT_SETTINGS.companion.port
  }
}

function normalizeTerminal(raw: unknown): AppSettings['terminal'] {
  const value = (raw ?? {}) as Partial<AppSettings['terminal']>
  return {
    enabled: value.enabled !== false,
    confirmMode:
      value.confirmMode === 'all'
        ? 'all'
        : value.confirmMode === 'yolo'
          ? 'yolo'
          : 'dangerous',
    timeoutSeconds:
      typeof value.timeoutSeconds === 'number' &&
      value.timeoutSeconds >= 5 &&
      value.timeoutSeconds <= 300
        ? Math.round(value.timeoutSeconds)
        : DEFAULT_SETTINGS.terminal.timeoutSeconds
  }
}

function normalizeComputer(raw: unknown): ComputerSettings {
  const value = (raw ?? {}) as Partial<ComputerSettings>
  return {
    enabled: value.enabled !== false,
    confirmMode:
      value.confirmMode === 'all'
        ? 'all'
        : value.confirmMode === 'yolo'
          ? 'yolo'
          : 'run'
  }
}

function normalizeUi(base: UiSettings, patch: Partial<UiSettings> | undefined): UiSettings {
  const merged = { ...base, ...(patch ?? {}) }
  return {
    fontSize: merged.fontSize === 'large' ? 'large' : 'normal',
    theme: merged.theme === 'dark' ? 'dark' : 'light',
    locale: merged.locale === 'en' ? 'en' : 'ru'
  }
}

function mergeSettings(base: AppSettings, patch: Partial<AppSettings>): AppSettings {
  const provider = normalizeProvider({
    ...base.provider,
    ...(patch.provider ?? {})
  })
  const profiles = normalizeProfiles(
    patch.providerProfiles ?? base.providerProfiles
  )
  profiles[provider.presetId] = provider

  return {
    ...base,
    ...patch,
    provider,
    providerProfiles: profiles,
    search: {
      ...base.search,
      ...(patch.search ?? {})
    },
    workspace:
      typeof patch.workspace === 'string' && patch.workspace.trim()
        ? patch.workspace
        : base.workspace,
    mcpServers: patch.mcpServers ? normalizeMcpServers(patch.mcpServers) : base.mcpServers,
    plugins: patch.plugins ? normalizePlugins(patch.plugins) : base.plugins,
    voice: normalizeVoice({ ...base.voice, ...(patch.voice ?? {}) }),
    knowledge: normalizeKnowledge({ ...base.knowledge, ...(patch.knowledge ?? {}) }),
    companion: normalizeCompanion({ ...base.companion, ...(patch.companion ?? {}) }),
    chat: normalizeChat({ ...base.chat, ...(patch.chat ?? {}) }),
    terminal: normalizeTerminal({ ...base.terminal, ...(patch.terminal ?? {}) }),
    computer: normalizeComputer({ ...base.computer, ...(patch.computer ?? {}) }),
    sync: normalizeSync({ ...base.sync, ...(patch.sync ?? {}) }),
    ui: normalizeUi(base.ui, patch.ui),
    onboardingDone:
      typeof patch.onboardingDone === 'boolean' ? patch.onboardingDone : base.onboardingDone
  }
}

export function getSettings(force = false): AppSettings {
  if (cached && !force) return cached

  let stored: Partial<AppSettings> = {}
  try {
    const raw = fs.readFileSync(settingsFile(), 'utf8')
    stored = JSON.parse(raw) as Partial<AppSettings>
  } catch {
    stored = {}
  }

  const settings = mergeSettings(DEFAULT_SETTINGS, stored)
  settings.search = {
    ...settings.search,
    tavilyKey: decryptSecret(settings.search.tavilyKey),
    braveKey: decryptSecret(settings.search.braveKey)
  }
  settings.voice = {
    ...settings.voice,
    apiKey: decryptSecret(settings.voice.apiKey)
  }
  if (!settings.workspace) {
    settings.workspace = defaultWorkspace()
    ensureDir(settings.workspace)
  }
  cached = settings
  return settings
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const current = getSettings()
  const next = mergeSettings(current, patch)
  if (Object.keys(patch).some((key) => key !== 'sync')) {
    next.sync = { ...next.sync, localUpdatedAt: Date.now() }
  }
  if (!next.workspace) next.workspace = defaultWorkspace()
  ensureDir(next.workspace)

  const profilesToWrite: Record<string, ProviderSettings> = {}
  for (const [id, profile] of Object.entries(next.providerProfiles)) {
    profilesToWrite[id] = encryptProvider(profile)
  }
  const toWrite: AppSettings = {
    ...next,
    provider: encryptProvider(next.provider),
    providerProfiles: profilesToWrite,
    search: {
      ...next.search,
      tavilyKey: encryptSecret(next.search.tavilyKey),
      braveKey: encryptSecret(next.search.braveKey)
    },
    voice: {
      ...next.voice,
      apiKey: encryptSecret(next.voice.apiKey)
    },
    sync: {
      ...next.sync,
      passphrase: encryptSecret(next.sync.passphrase),
      password: encryptSecret(next.sync.password),
      token: encryptSecret(next.sync.token),
      mqttCode: encryptSecret(next.sync.mqttCode)
    }
  }

  const file = settingsFile()
  ensureDir(dirname(file))
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(toWrite, null, 2), 'utf8')
  fs.renameSync(tmp, file)

  cached = next
  return next
}

export function setCachedSettings(settings: AppSettings): void {
  cached = settings
}

export function switchProvider(presetId: ProviderPresetId): ProviderSettings {
  const current = getSettings()
  const profiles: Record<string, ProviderSettings> = {
    ...current.providerProfiles,
    [current.provider.presetId]: current.provider
  }
  const target = profiles[presetId] ?? defaultProviderForPreset(presetId)
  profiles[presetId] = target
  return saveSettings({ provider: target, providerProfiles: profiles }).provider
}

export function updateActiveProviderOAuth(
  tokens: OAuthTokens | undefined
): ProviderSettings {
  const current = getSettings()
  const provider: ProviderSettings = {
    ...current.provider,
    authMethod: tokens ? 'oauth' : 'apiKey',
    oauth: tokens
  }
  const profiles: Record<string, ProviderSettings> = {
    ...current.providerProfiles,
    [provider.presetId]: provider
  }
  return saveSettings({ provider, providerProfiles: profiles }).provider
}

export function updateProviderOAuth(
  presetId: ProviderPresetId,
  tokens: OAuthTokens | undefined
): ProviderSettings {
  const active = getSettings().provider
  if (active.presetId !== presetId) switchProvider(presetId)
  return updateActiveProviderOAuth(tokens)
}
