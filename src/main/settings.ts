import { app, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { dirname } from 'node:path'
import { defaultWorkspace, ensureDir, settingsFile } from './paths'
import { getProviderPreset } from '../shared/providers'
import { PLUGIN_CATALOG } from '../shared/plugins'
import type {
  AppSettings,
  McpServerSettings,
  PluginState,
  ProviderSettings,
  UiSettings,
  VoiceSettings
} from '../shared/types'

const DEFAULT_PRESET = getProviderPreset('openrouter')

const DEFAULT_SETTINGS: AppSettings = {
  provider: {
    presetId: 'openrouter',
    baseUrl: DEFAULT_PRESET.baseUrl,
    apiKey: '',
    model: DEFAULT_PRESET.models[0] ?? 'openai/gpt-4.1-mini',
    temperature: 0.4
  },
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
    language: 'auto'
  },
  ui: {
    fontSize: 'normal',
    theme: 'light',
    locale: 'ru'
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

function normalizeProvider(raw: unknown): ProviderSettings {
  const p = (raw ?? {}) as Partial<ProviderSettings>
  const preset = getProviderPreset(p.presetId ?? DEFAULT_SETTINGS.provider.presetId)
  return {
    presetId: preset.id,
    baseUrl: typeof p.baseUrl === 'string' ? p.baseUrl : preset.baseUrl,
    apiKey: decryptSecret(p.apiKey),
    model: typeof p.model === 'string' && p.model ? p.model : (preset.models[0] ?? ''),
    temperature:
      typeof p.temperature === 'number' && p.temperature >= 0 && p.temperature <= 2
        ? p.temperature
        : DEFAULT_SETTINGS.provider.temperature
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
      voice.language === 'ru' || voice.language === 'en' ? voice.language : 'auto'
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
  return {
    ...base,
    ...patch,
    provider: normalizeProvider({ ...base.provider, ...(patch.provider ?? {}) }),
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
  if (typeof (stored.ui as Partial<UiSettings> | undefined)?.locale !== 'string') {
    settings.ui.locale = app.getLocale().toLowerCase().startsWith('ru') ? 'ru' : 'en'
  }
  settings.search = {
    ...settings.search,
    tavilyKey: decryptSecret(settings.search.tavilyKey),
    braveKey: decryptSecret(settings.search.braveKey)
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
  if (!next.workspace) next.workspace = defaultWorkspace()
  ensureDir(next.workspace)

  const toWrite: AppSettings = {
    ...next,
    provider: { ...next.provider, apiKey: encryptSecret(next.provider.apiKey) },
    search: {
      ...next.search,
      tavilyKey: encryptSecret(next.search.tavilyKey),
      braveKey: encryptSecret(next.search.braveKey)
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
