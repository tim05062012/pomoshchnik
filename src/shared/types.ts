export type AttachmentKind = 'image' | 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'text' | 'other'

export type FileKind = 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'text' | 'image' | 'other'

export interface AttachmentRef {
  id: string
  name: string
  path: string
  size: number
  kind: AttachmentKind
  mime: string
  extractedText?: string
  /** Base64 data URL for sync (images). */
  dataUrl?: string
  /** Plain text payload for sync (text files or extracted document text). */
  text?: string
  truncated?: boolean
  error?: string
  width?: number
  height?: number
}

export interface GeneratedFile {
  path: string
  name: string
  kind: FileKind
  size?: number
}

export interface ToolCallView {
  id: string
  name: string
  label: string
  args?: unknown
  status: 'running' | 'done' | 'error'
  summary?: string
  details?: string
  files?: GeneratedFile[]
  startedAt: number
  finishedAt?: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  /** Model reasoning (thinking) shown in the activity trace when available. */
  reasoning?: string
  attachments?: AttachmentRef[]
  toolCalls?: ToolCallView[]
  error?: string
  aborted?: boolean
  research?: boolean
}

export interface ConversationMeta {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
  pinned: boolean
  blockedUntil?: number
  folder?: string
  tags?: string[]
  archived?: boolean
}

export interface Conversation extends ConversationMeta {
  messages: ChatMessage[]
}

export type ProviderPresetId =
  | 'openai'
  | 'openai-chatgpt'
  | 'openrouter'
  | 'openrouter-oauth'
  | 'opencode-go'
  | 'github-copilot'
  | 'aitunnel'
  | 'provod'
  | 'yandexgpt'
  | 'gigachat-cloud'
  | 'deepseek'
  | 'gemini'
  | 'anthropic'
  | 'qwen'
  | 'qwen-oauth'
  | 'groq'
  | 'mistral'
  | 'xai'
  | 'together'
  | 'fireworks'
  | 'cerebras'
  | 'perplexity'
  | 'cohere'
  | 'moonshot'
  | 'zai'
  | 'minimax'
  | 'nebius'
  | 'deepinfra'
  | 'novita'
  | 'hyperbolic'
  | 'ollama'
  | 'lmstudio'
  | 'custom'

export type OAuthProviderId =
  | 'chatgpt'
  | 'anthropic'
  | 'qwen'
  | 'openrouter'
  | 'copilot'
  | 'opencode'

export interface OAuthTokens {
  accessToken: string
  refreshToken?: string
  expiresAt?: number
  clientId?: string
  email?: string
  accountId?: string
  /** OpenCode Console workspace / organization id for OAuth tokens. */
  orgId?: string
  scope?: string
}

export interface ProviderPreset {
  id: ProviderPresetId
  name: string
  nameEn?: string
  baseUrl: string
  models: string[]
  keyUrl?: string
  topUpUrl?: string
  hint?: string
  hintEn?: string
  requiresKey: boolean
  oauth?: OAuthProviderId
  oauthNote?: string
  oauthNoteEn?: string
  protocol?: 'openai' | 'anthropic-oauth'
}

export interface ProviderSettings {
  presetId: ProviderPresetId
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  authMethod?: 'apiKey' | 'oauth'
  oauth?: OAuthTokens
  /** Manual context window override in tokens. Empty means auto-detect. */
  contextWindow?: number
  /** Folder / project ID for providers that require it (e.g. YandexGPT). */
  projectId?: string
}

export interface ModelInfo {
  id: string
  contextWindow: number
  maxOutput?: number
  inputPrice?: number
  outputPrice?: number
  source: 'manual' | 'provider' | 'catalog' | 'default'
}

export interface SearchSettings {
  tavilyKey: string
  braveKey: string
  searxUrl: string
}

export interface McpServerSettings {
  id: string
  name: string
  enabled: boolean
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
}

export interface UiSettings {
  fontSize: 'normal' | 'large'
  theme: 'light' | 'dark'
  locale: 'ru' | 'en'
}

export interface PluginState {
  id: string
  installed: boolean
  enabled: boolean
}

export type LocalSpeechModelId = 'tiny' | 'base' | 'small'

export interface LocalSpeechStatus {
  binary: boolean
  models: Record<LocalSpeechModelId, boolean>
  directory: string
}

export interface LocalSpeechProgress {
  phase: 'binary' | 'model'
  model: LocalSpeechModelId
  received: number
  total: number
  percent: number
}

export interface VoiceSettings {
  transcriptionModel: string
  language: 'auto' | 'ru' | 'en'
  /** Local Whisper is the default; audio never leaves the device in this mode. */
  engine: 'local' | 'cloud'
  localModel: LocalSpeechModelId
  /** Optional dedicated Whisper-compatible endpoint (cloud mode only). */
  baseUrl: string
  /** Optional API key for the dedicated cloud speech endpoint. */
  apiKey: string
}

export interface KnowledgeSettings {
  enabled: boolean
  maxResults: number
  scope: 'workspace' | 'system'
}

export interface KnowledgeProgress {
  scanned: number
  indexed: number
  current?: string
  chars: number
}

export interface KnowledgeStatus {
  enabled: boolean
  building: boolean
  files: number
  chunks: number
  builtAt?: number
  root: string
  roots: string[]
  scope: 'workspace' | 'system'
  progress?: KnowledgeProgress
  error?: string
}

export interface ChatSettings {
  insultGuard: boolean
  blockMinutes: number
  /** What to do when the chat history no longer fits the model context window. */
  contextStrategy: 'trim' | 'summary'
}

export interface SyncSettings {
  enabled: boolean
  mode: 'folder' | 'cloud' | 'mqtt'
  folder: string
  passphrase: string
  serverUrl: string
  email: string
  password: string
  token: string
  kdfSalt: string
  lastVersion: number
  mqttUrl: string
  mqttCode: string
  mqttDeviceId: string
  mqttDeviceName?: string
  knownDevices?: string[]
  lastDecisionAt?: number
  /** Deleted conversation id -> deletion timestamp. */
  deletedChats?: Record<string, number>
  lastSyncAt?: number
  localUpdatedAt?: number
}

export interface SyncDevice {
  id: string
  name: string
  platform: string
  snapshotUpdatedAt: number
}

export interface SyncChoiceState {
  open: boolean
  devices: SyncDevice[]
  requestedAt: number
}

export interface SyncStatus {
  enabled: boolean
  folder: string
  syncing: boolean
  connected?: boolean
  lastSyncAt?: number
  message?: string
  error?: string
}

export interface CompanionSettings {
  enabled: boolean
  port: number
}

export interface CompanionInfo {
  enabled: boolean
  running: boolean
  port: number
  addresses: string[]
  pairingCode?: string
  pairingExpiresAt?: number
  clients: number
  error?: string
}

export interface KnowledgeHit {
  path: string
  relative: string
  name: string
  snippet: string
  score: number
}

export interface TerminalSettings {
  enabled: boolean
  confirmMode: 'dangerous' | 'all' | 'yolo'
  timeoutSeconds: number
}

export interface ComputerSettings {
  /** Windows UI Automation based PC control. */
  enabled: boolean
  /** Confirm each action, once per task, or never. */
  confirmMode: 'all' | 'run' | 'yolo'
}

export interface AppSettings {
  provider: ProviderSettings
  providerProfiles: Record<string, ProviderSettings>
  search: SearchSettings
  terminal: TerminalSettings
  computer: ComputerSettings
  workspace: string
  mcpServers: McpServerSettings[]
  plugins: PluginState[]
  voice: VoiceSettings
  knowledge: KnowledgeSettings
  companion: CompanionSettings
  chat: ChatSettings
  sync: SyncSettings
  ui: UiSettings
  onboardingDone: boolean
}

export interface McpServerStatus {
  id: string
  name: string
  connected: boolean
  toolCount: number
  tools: string[]
  error?: string
}

export interface ToolConfirmRequest {
  id: string
  command: string
  cwd: string
  reason?: string
  mode: 'dangerous' | 'all' | 'yolo'
  kind?: 'terminal' | 'computer'
}

export interface PluginStatus {
  id: string
  installed: boolean
  enabled: boolean
  connected: boolean
  toolCount: number
  tools: string[]
  error?: string
}

export type AgentEvent =
  | { type: 'start' }
  | { type: 'status'; text: string }
  | { type: 'text-delta'; text: string }
  | { type: 'reasoning-delta'; text: string }
  | { type: 'tool-start'; call: ToolCallView }
  | { type: 'tool-end'; call: ToolCallView }
  | { type: 'step'; index: number }
  | { type: 'context'; usedTokens: number; limitTokens: number }
  | { type: 'blocked'; until: number; message: string }
  | { type: 'done'; message: ChatMessage; conversation: ConversationMeta }
  | { type: 'error'; message: string }
  | { type: 'aborted'; message?: ChatMessage }

export interface SendMessagePayload {
  conversationId: string
  text: string
  attachments: AttachmentRef[]
  research?: boolean
}

export interface ProviderTestResult {
  ok: boolean
  message: string
  model?: string
  latencyMs?: number
}

export interface FileEntry {
  name: string
  path: string
  relative: string
  isDirectory: boolean
  size: number
  mtime: number
  kind: FileKind
}

export interface FilePreview {
  ok: boolean
  name: string
  path: string
  kind: FileKind
  text?: string
  imageUrl?: string
  error?: string
}

export interface TranscriptionResult {
  ok: boolean
  text?: string
  error?: string
}

export interface MeetingSummaryResult {
  ok: boolean
  summary?: string
  error?: string
}

export interface MeetingSaveResult {
  ok: boolean
  path?: string
  error?: string
}

export interface AppInfo {
  version: string
  platform: string
  userData: string
  workspace: string
  hasKey: boolean
}

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'none'
  | 'error'
  | 'unsupported'

export interface UpdateStatus {
  state: UpdateState
  version?: string
  percent?: number
  message?: string
  checkedAt?: number
}

export interface OAuthStartResult {
  mode: 'browser' | 'manual' | 'device' | 'error'
  ok: boolean
  url?: string
  state?: string
  userCode?: string
  verificationUri?: string
  expiresIn?: number
  email?: string
  error?: string
  provider?: ProviderSettings
}

export interface OAuthStatus {
  provider: OAuthProviderId
  state: 'pending' | 'done' | 'error'
  email?: string
  error?: string
}

export interface AgentEventEnvelope {
  conversationId: string
  event: AgentEvent
}

export interface SendMessageResult {
  ok: boolean
  error?: string
}
