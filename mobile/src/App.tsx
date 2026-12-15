import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  LayoutTemplate,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Pin,
  Plug,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  Wifi,
  X
} from 'lucide-react'
import {
  type ChatAttachment,
  type ChatMessage,
  type Config,
  type ImageAttachment,
  type ProviderProfile,
  type TextAttachment,
  type UsageMeter,
  type Conversation,
  type ConversationMeta,
  PRESETS,
  companionAlive,
  createCompanionConversation,
  deleteCompanionConversation,
  getCompanionConversation,
  getOpencodeUsage,
  guessContextWindow,
  listCompanionConversations,
  listProviderModels,
  loadConfig,
  loadLocalConversations,
  pairCompanion,
  presetById,
  saveConfig,
  saveLocalConversations,
  sendStandalone,
  sendStandaloneAgent,
  sendStandaloneStream,
  streamCompanionChat,
  type AgentTraceEntry,
  type AgentTraceEvent
} from './api'
import type { AgentConfirmRequest } from './agentTools'
import { parsePresentationSlides } from './agentTools'
import {
  phoneControlAvailable,
  phoneStatus,
  openPhoneAccessibilitySettings,
  phoneNotificationStatus,
  openPhoneNotificationSettings,
  type PhoneStatus,
  type NotificationAccessStatus
} from './phone'
import { DownloadsScreen } from './DownloadsScreen'
import { insultBlockMessage, isInsult } from './moderation'
import { extractFileText, isOfficeFile } from './files'
import {
  startVoiceRecording,
  stopVoiceRecording,
  transcribeVoice,
  voiceSupported,
  startLocalSpeech,
  type LocalSpeechSession
} from './voice'
import { onSpeechDone, speakText, stopSpeaking, ttsSupported } from './tts'
import { getPendingShare, type SharedPayload } from './share'
import {
  addKnowledgeFiles,
  clearKnowledge,
  knowledgeCount,
  searchKnowledge
} from './knowledge'
import { appLockSupported, isAppLockAvailable, unlockApp } from './applock'
import { searchWeb } from './websearch'
import { estimateUsage } from './usage'
import {
  backgroundSyncSupported,
  startBackgroundSync,
  stopBackgroundSync
} from './backgroundSync'
import {
  buildDocx,
  buildPresentation,
  buildXlsx,
  createPdf,
  saveBytes,
  shareBytes
} from './documents'
import {
  MqttSync,
  buildAccountCode,
  buildDeviceId,
  type MqttStatus,
  type SyncChoiceState
} from './mqttSync'
import {
  checkForUpdate,
  currentVersion,
  downloadAndInstall,
  isAndroid,
  deviceName,
  isNewer,
  openExternal,
  type UpdateInfo
} from './updater'
import {
  beginQwenSignIn,
  pollQwenSignIn,
  refreshQwen,
  type QwenDevice
} from './oauth'
import { renderMarkdown } from './markdown'
import { TraceView } from './TraceView'

type Screen = 'chat' | 'settings' | 'chats' | 'files'

const T = {
  ru: {
    newChat: 'Новый чат',
    chats: 'Чаты',
    settings: 'Настройки',
    placeholder: 'Напишите сообщение…',
    send: 'Отправить',
    stop: 'Остановить',
    thinking: 'Думаю…',
    searchFiles: 'Ищу в файлах…',
    webSearch: 'Ищу в интернете…',
    mode: 'Режим',
    standalone: 'Автономно',
    companion: 'Через компьютер',
    provider: 'Провайдер',
    model: 'Модель',
    apiKey: 'API-ключ',
    baseUrl: 'Адрес API',
    serverUrl: 'Адрес компьютера',
    pairingCode: 'Код сопряжения',
    connect: 'Подключиться',
    disconnect: 'Отключиться',
    connected: 'Подключено',
    connectHint:
      'Включите сервер для телефона в настройках Assistant на компьютере и введите адрес и код.',
    standaloneHint: 'Ключ хранится только на телефоне и отправляется выбранному провайдеру.',
    context: 'контекст',
    emptyTitle: 'Чем помочь?',
    emptyHint: 'Спросите что угодно — или подключитесь к компьютеру, чтобы работать с файлами.',
    delete: 'Удалить',
    close: 'Закрыть',
    saved: 'Сохранено',
    noChats: 'Пока нет чатов',
    error: 'Ошибка',
    language: 'Язык',
    russian: 'Русский',
    english: 'English'
  },
  en: {
    newChat: 'New chat',
    chats: 'Chats',
    settings: 'Settings',
    placeholder: 'Type a message…',
    send: 'Send',
    stop: 'Stop',
    thinking: 'Thinking…',
    searchFiles: 'Searching your files…',
    webSearch: 'Searching the web…',
    mode: 'Mode',
    standalone: 'Standalone',
    companion: 'Via computer',
    provider: 'Provider',
    model: 'Model',
    apiKey: 'API key',
    baseUrl: 'API base URL',
    serverUrl: 'Computer address',
    pairingCode: 'Pairing code',
    connect: 'Connect',
    disconnect: 'Disconnect',
    connected: 'Connected',
    connectHint:
      'Enable the phone server in Assistant on your computer, then enter its address and pairing code.',
    standaloneHint: 'The key stays on this phone and is sent only to the selected provider.',
    context: 'context',
    emptyTitle: 'How can I help?',
    emptyHint: 'Ask anything — or connect to your computer to work with files.',
    delete: 'Delete',
    close: 'Close',
    saved: 'Saved',
    noChats: 'No chats yet',
    error: 'Error',
    language: 'Language',
    russian: 'Русский',
    english: 'English'
  }
}

const TEMPLATES: Array<{ title: string; ru: string; en: string }> = [
  {
    title: 'План на день',
    ru: 'Составь план на день и расставь приоритеты: ',
    en: 'Make a plan for the day and prioritize: '
  },
  {
    title: 'Краткое резюме',
    ru: 'Сделай краткое резюме текста, выдели главное и решения: ',
    en: 'Summarize the text, highlight the key points and decisions: '
  },
  {
    title: 'Объясни просто',
    ru: 'Объясни простыми словами, как для новичка: ',
    en: 'Explain in simple terms, as for a beginner: '
  },
  {
    title: 'Найди ошибки',
    ru: 'Найди ошибки и слабые места, предложи исправления: ',
    en: 'Find mistakes and weak spots, suggest fixes: '
  },
  {
    title: 'Перевод',
    ru: 'Переведи на английский и объясни сложные места: ',
    en: 'Translate to English and explain the tricky parts: '
  },
  {
    title: 'Письмо',
    ru: 'Напиши письмо в деловом стиле: ',
    en: 'Write a business-style email: '
  },
  {
    title: 'Код',
    ru: 'Помоги с кодом, объясни проблему и предложи исправление: ',
    en: 'Help with code, explain the problem and suggest a fix: '
  },
  {
    title: 'Идеи',
    ru: 'Предложи 10 идей по теме: ',
    en: 'Suggest 10 ideas about: '
  }
]

function normalizeRemoteConversations(conversations: Conversation[]): Conversation[] {
  return conversations.map((conversation) => ({
    ...conversation,
    messages: conversation.messages.map((message) => {
      if (!message.attachments?.length) return message
      const attachments = (message.attachments as Array<Record<string, any>>)
        .map((attachment, index): ChatAttachment | null => {
          const id = String(attachment.id ?? `${conversation.id}-${message.id}-${index}`)
          const name = String(attachment.name ?? 'attachment')
          if (attachment.kind === 'image' && attachment.dataUrl) {
            return {
              id,
              kind: 'image',
              name,
              mediaType: String(
                attachment.mediaType ?? attachment.mime ?? 'image/jpeg'
              ),
              dataUrl: String(attachment.dataUrl)
            }
          }
          if (attachment.kind === 'text' && attachment.text) {
            return { id, kind: 'text', name, text: String(attachment.text) }
          }
          if (
            typeof attachment.dataUrl === 'string' &&
            attachment.dataUrl.startsWith('data:image')
          ) {
            return {
              id,
              kind: 'image',
              name,
              mediaType: String(attachment.mime ?? 'image/jpeg'),
              dataUrl: attachment.dataUrl
            }
          }
          if (attachment.text || attachment.extractedText) {
            return {
              id,
              kind: 'text',
              name,
              text: String(attachment.text ?? attachment.extractedText)
            }
          }
          return null
        })
        .filter((item): item is ChatAttachment => Boolean(item))
      return { ...message, attachments: attachments.length ? attachments : undefined }
    })
  }))
}

function chatToText(conversation: Conversation): string {
  const lines: string[] = [conversation.title || 'Assistant']
  for (const message of conversation.messages) {
    lines.push('')
    lines.push(message.role === 'user' ? 'Вы:' : 'Assistant:')
    if (message.content) lines.push(message.content)
    for (const attachment of message.attachments ?? []) {
      lines.push(`[${attachment.kind === 'image' ? 'изображение' : 'файл'}: ${attachment.name}]`)
    }
  }
  return lines.join('\n')
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function newConversation(): Conversation {
  const now = Date.now()
  return {
    id: makeId(),
    title: '',
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
    messages: []
  }
}

function toMeta(conversation: Conversation): ConversationMeta {
  return {
    id: conversation.id,
    title: conversation.title || '—',
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    messageCount: conversation.messages.length,
    pinned: Boolean(conversation.pinned),
    blockedUntil: conversation.blockedUntil,
    folder: conversation.folder,
    tags: conversation.tags,
    archived: Boolean(conversation.archived)
  }
}

function sharedFile(name: string, mime: string, data: string): File {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return new File([bytes], name || 'shared-file', { type: mime || 'application/octet-stream' })
}

async function shrinkImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('Не удалось прочитать изображение'))
      element.src = url
    })
    const max = 1280
    const scale = Math.min(1, max / Math.max(image.width, image.height))
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas недоступен')
    context.drawImage(image, 0, 0, width, height)
    return canvas.toDataURL('image/jpeg', 0.72)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function App(): React.JSX.Element {
  const [config, setConfig] = useState<Config>(() => loadConfig('en'))
  const t = T[config.locale]
  const [screen, setScreen] = useState<Screen>('chat')
  const [localChats, setLocalChats] = useState<Conversation[]>(() => loadLocalConversations())
  const [companionChats, setCompanionChats] = useState<ConversationMeta[]>([])
  const [current, setCurrent] = useState<Conversation | null>(null)
  const [text, setText] = useState('')
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([])
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [context, setContext] = useState<{ used: number; limit: number } | null>(null)
  const [pairingCode, setPairingCode] = useState('')
  const [pairingBusy, setPairingBusy] = useState(false)
  const [pairingError, setPairingError] = useState('')
  const [syncMessage, setSyncMessage] = useState('')
  const [syncError, setSyncError] = useState('')
  const [mqttStatus, setMqttStatus] = useState<MqttStatus | null>(null)
  const [syncChoice, setSyncChoice] = useState<SyncChoiceState | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportAction, setExportAction] = useState<'share' | 'save'>('share')
  const [chatQuery, setChatQuery] = useState('')
  const [renaming, setRenaming] = useState<{
    id: string
    title: string
    folder: string
    tags: string
    archived: boolean
  } | null>(null)
  const [chatView, setChatView] = useState<'all' | 'archive'>('all')
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [updateProgress, setUpdateProgress] = useState<number | null>(null)
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateMessage, setUpdateMessage] = useState('')
  const [appVersion, setAppVersion] = useState('—')
  const [phoneStatusInfo, setPhoneStatusInfo] = useState<PhoneStatus | null>(null)
  const [notificationStatusInfo, setNotificationStatusInfo] =
    useState<NotificationAccessStatus | null>(null)
  const localVoiceRef = useRef<LocalSpeechSession | null>(null)
  const [confirmRequest, setConfirmRequest] = useState<AgentConfirmRequest | null>(null)
  const confirmResolverRef = useRef<((allowed: boolean) => void) | null>(null)

  const askConfirm = useCallback((request: AgentConfirmRequest): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current?.(false)
      confirmResolverRef.current = resolve
      setConfirmRequest(request)
    })
  }, [])

  const answerConfirm = (allowed: boolean): void => {
    const resolve = confirmResolverRef.current
    confirmResolverRef.current = null
    setConfirmRequest(null)
    resolve?.(allowed)
  }

  const refreshPhoneStatus = useCallback(async (): Promise<void> => {
    try {
      const [phone, notifications] = await Promise.all([
        phoneStatus().catch(() => null),
        phoneNotificationStatus().catch(() => null)
      ])
      setPhoneStatusInfo(phone)
      setNotificationStatusInfo(notifications)
    } catch {
      setPhoneStatusInfo(null)
      setNotificationStatusInfo(null)
    }
  }, [])

  useEffect(() => {
    if (screen === 'settings') void refreshPhoneStatus()
    const onVisible = (): void => {
      if (document.visibilityState === 'visible' && screen === 'settings') {
        void refreshPhoneStatus()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [screen, refreshPhoneStatus])
  const [serverOnline, setServerOnline] = useState(false)
  const [modelSheet, setModelSheet] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [goUsage, setGoUsage] = useState<Record<string, UsageMeter> | null>(null)
  const [goUsageBusy, setGoUsageBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const [voiceBusy, setVoiceBusy] = useState(false)
  const [knowledgeChunks, setKnowledgeChunks] = useState(0)
  const [knowledgeBusy, setKnowledgeBusy] = useState(false)
  const [locked, setLocked] = useState(() => appLockSupported() && config.appLock)
  const [meetingOpen, setMeetingOpen] = useState(false)
  const [meetingRecording, setMeetingRecording] = useState(false)
  const [meetingSeconds, setMeetingSeconds] = useState(0)
  const [meetingBusy, setMeetingBusy] = useState(false)
  const [meetingStatus, setMeetingStatus] = useState('')
  const [meetingNotes, setMeetingNotes] = useState('')
  const [docPrompt, setDocPrompt] = useState('')
  const [docFormat, setDocFormat] = useState<'docx' | 'xlsx' | 'pdf' | 'pptx'>('docx')
  const [docBusy, setDocBusy] = useState(false)
  const knowledgeInputRef = useRef<HTMLInputElement>(null)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [qwenDevice, setQwenDevice] = useState<QwenDevice | null>(null)
  const [qwenBusy, setQwenBusy] = useState(false)
  const [qwenMessage, setQwenMessage] = useState('')
  const qwenAbortRef = useRef<AbortController | null>(null)
  const [modelQuery, setModelQuery] = useState('')
  const [pickerPreset, setPickerPreset] = useState(config.presetId)
  const [customModel, setCustomModel] = useState('')
  const [remoteModels, setRemoteModels] = useState<Record<string, string[]>>({})
  const [recentModels, setRecentModels] = useState<Array<{ presetId: string; model: string }>>(
    () => {
      try {
        const raw = JSON.parse(localStorage.getItem('assistant.recentModels') ?? '[]')
        return Array.isArray(raw)
          ? raw.filter(
              (item) => item && typeof item.presetId === 'string' && typeof item.model === 'string'
            )
          : []
      } catch {
        return []
      }
    }
  )
  const mqttRef = useRef<MqttSync | null>(null)
  const configRef = useRef(config)
  const localChatsRef = useRef<Conversation[]>([])
  const modelFetchRef = useRef<Set<string>>(new Set())
  const [settingsSaved, setSettingsSaved] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const traceRef = useRef<AgentTraceEntry[]>([])
  const [moreOpen, setMoreOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const updateConfig = useCallback(
    (patch: Partial<Config>) => {
      setConfig((previous) => {
        const next = { ...previous, ...patch }
        saveConfig(next)
        return next
      })
      setSettingsSaved(true)
      window.setTimeout(() => setSettingsSaved(false), 1500)
    },
    []
  )

  const activatePreset = useCallback(
    (presetId: string, preferredModel?: string): void => {
      const target = presetById(presetId)
      const profiles: Record<string, ProviderProfile> = {
        ...(config.profiles ?? {}),
        [config.presetId]: {
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          model: config.model,
          oauthRefreshToken: config.oauthRefreshToken,
          oauthExpiresAt: config.oauthExpiresAt
        }
      }
      const saved = profiles[presetId]
      updateConfig({
        profiles,
        presetId: target.id,
        baseUrl: saved?.baseUrl || target.baseUrl,
        apiKey: saved?.apiKey ?? '',
        model: preferredModel ?? saved?.model ?? target.models[0] ?? config.model,
        oauthRefreshToken: saved?.oauthRefreshToken,
        oauthExpiresAt: saved?.oauthExpiresAt
      })
    },
    [config, updateConfig]
  )

  const openModelSheet = useCallback((): void => {
    setPickerPreset(config.presetId)
    setModelQuery('')
    setCustomModel('')
    setModelSheet(true)
  }, [config.presetId])

  const applyModel = useCallback(
    (presetId: string, model: string): void => {
      const target = presetById(presetId)
      activatePreset(target.id, model)
      setRecentModels((previous) => {
        const next = [{ presetId: target.id, model }, ...previous.filter(
          (item) => !(item.presetId === target.id && item.model === model)
        )].slice(0, 6)
        localStorage.setItem('assistant.recentModels', JSON.stringify(next))
        return next
      })
      setModelSheet(false)
      setModelQuery('')
      setCustomModel('')
    },
    [activatePreset]
  )

  const startQwenSignIn = useCallback(async (): Promise<void> => {
    if (qwenBusy) return
    setQwenBusy(true)
    setQwenMessage('')
    qwenAbortRef.current?.abort()
    const controller = new AbortController()
    qwenAbortRef.current = controller
    try {
      const device = await beginQwenSignIn()
      setQwenDevice(device)
      setQwenMessage(`Код ${device.userCode} — подтвердите вход в Qwen`)
      await openExternal(device.verificationUri)
      const tokens = await pollQwenSignIn(device, controller.signal)
      const target = presetById('qwen-oauth')
      updateConfig({
        presetId: target.id,
        baseUrl: target.baseUrl,
        model: target.models[0] ?? 'qwen3-coder-plus',
        apiKey: tokens.accessToken,
        oauthRefreshToken: tokens.refreshToken,
        oauthExpiresAt: tokens.expiresAt
      })
      setQwenDevice(null)
      setQwenMessage('Qwen подключён')
    } catch (issue) {
      if (!(issue instanceof Error) || issue.name !== 'AbortError') {
        setQwenMessage(issue instanceof Error ? issue.message : String(issue))
      }
    } finally {
      setQwenBusy(false)
    }
  }, [qwenBusy, updateConfig])

  const refreshGoUsage = useCallback(async (): Promise<void> => {
    if (!config.apiKey.trim()) return
    setGoUsageBusy(true)
    try {
      const usage = await getOpencodeUsage(config)
      setGoUsage(usage)
      if (!usage) setError('Не удалось получить лимиты OpenCode Go')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setGoUsageBusy(false)
    }
  }, [config])

  const cancelQwenSignIn = useCallback((): void => {
    qwenAbortRef.current?.abort()
    setQwenBusy(false)
    setQwenDevice(null)
    setQwenMessage('Вход отменён')
  }, [])

  useEffect(() => () => qwenAbortRef.current?.abort(), [])

  useEffect(() => {
    let remove: (() => void) | undefined
    void onSpeechDone(() => setSpeakingId(null))
      .then((off) => {
        remove = off
      })
      .catch(() => undefined)
    return () => remove?.()
  }, [])

  const wasSendingRef = useRef(false)
  useEffect(() => {
    if (wasSendingRef.current && !sending && config.ttsEnabled) {
      const last = current?.messages[current.messages.length - 1]
      if (last?.role === 'assistant' && last.content && !last.error) {
        void speakMessage(last.content, last.id)
      }
    }
    wasSendingRef.current = sending
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sending])

  const refreshCompanionChats = useCallback(
    async (target: Config = config) => {
      if (target.mode !== 'companion' || !target.token) return
      try {
        const list = await listCompanionConversations(target)
        setCompanionChats(list)
        setCurrent((previous) => {
          if (!previous) return previous
          const meta = list.find((item) => item.id === previous.id)
          return meta ? { ...previous, blockedUntil: meta.blockedUntil } : previous
        })
        return list
      } catch (issue) {
        setError(issue instanceof Error ? issue.message : String(issue))
        return []
      }
    },
    [config]
  )

  useEffect(() => {
    if (config.mode === 'companion' && config.token) {
      void refreshCompanionChats().then(async (list) => {
        if (list?.length) {
          try {
            const conversation = await getCompanionConversation(config, list[0].id)
            setCurrent(
              (previous) =>
                previous ?? { ...conversation, messages: conversation.messages ?? [] }
            )
          } catch (issue) {
            setError(issue instanceof Error ? issue.message : String(issue))
          }
          return
        }
        try {
          const meta = await createCompanionConversation(config)
          setCompanionChats([meta])
          setCurrent((previous) => previous ?? { ...meta, messages: [] })
        } catch (issue) {
          setError(issue instanceof Error ? issue.message : String(issue))
        }
      })
      return
    }
    const latest = [...localChats].sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (latest) setCurrent(latest)
    else setCurrent(newConversation())
    // Only on first mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    saveConfig(config)
  }, [config])

  useEffect(() => {
    if (!config.mqttDeviceId) {
      updateConfig({ mqttDeviceId: buildDeviceId() })
    }
  }, [config.mqttDeviceId, updateConfig])

  useEffect(() => {
    if (config.mqttDeviceName) return
    let alive = true
    void deviceName().then((name) => {
      if (alive) updateConfig({ mqttDeviceName: name })
    })
    return () => {
      alive = false
    }
  }, [config.mqttDeviceName, updateConfig])

  useEffect(() => {
    if (config.mode !== 'companion' || !config.token) {
      setServerOnline(false)
      return
    }
    let alive = true
    const ping = async (): Promise<void> => {
      const online = await companionAlive(config)
      if (alive) setServerOnline(online)
    }
    void ping()
    const timer = window.setInterval(() => void ping(), 20_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.mode, config.token, config.serverUrl])

  const useCompanion = config.mode === 'companion' && serverOnline

  useEffect(() => {
    if (!modelSheet) return
    if (modelFetchRef.current.has(pickerPreset)) return
    const target = presetById(pickerPreset)
    if (!target.baseUrl) return
    modelFetchRef.current.add(pickerPreset)
    let alive = true
    void listProviderModels({
      ...config,
      presetId: target.id,
      baseUrl: target.baseUrl
    })
      .then((list) => {
        if (alive && list.length) {
          setRemoteModels((previous) => ({ ...previous, [target.id]: list }))
        }
      })
      .catch(() => {
        // no live list — the built-in catalog is used
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelSheet, pickerPreset])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [current?.messages, status])

  const messages = current?.messages ?? []
  const lastChatMessage = messages[messages.length - 1]
  const hasActiveTrace = Boolean(
    sending && lastChatMessage?.role === 'assistant' && lastChatMessage.trace?.length
  )
  const blockedUntil =
    current?.blockedUntil && current.blockedUntil > Date.now()
      ? current.blockedUntil
      : null
  const usage = useMemo(
    () => estimateUsage(localChats, config.model),
    [localChats, config.model]
  )

  const chats = useMemo(() => {
    if (useCompanion) return companionChats
    return localChats.filter((chat) => chat.messages.length).map(toMeta)
  }, [useCompanion, companionChats, localChats])
  const searchSnippets = useMemo(() => {
    const query = chatQuery.trim().toLowerCase()
    const snippets: Record<string, string> = {}
    if (!query || useCompanion) return snippets
    for (const chat of localChats) {
      const message = chat.messages.find((item) =>
        (item.content || '').toLowerCase().includes(query)
      )
      if (!message) continue
      const index = message.content.toLowerCase().indexOf(query)
      snippets[chat.id] = `…${message.content.slice(
        Math.max(0, index - 30),
        index + 70
      )}…`
    }
    return snippets
  }, [chatQuery, localChats, useCompanion])

  const visibleChats = useMemo(() => {
    const query = chatQuery.trim().toLowerCase()
    const sort = (list: ConversationMeta[]): ConversationMeta[] =>
      [...list].sort((a, b) => {
        const pinned = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
        return pinned || b.updatedAt - a.updatedAt
      })
    const activeChats = chats.filter((chat) =>
      chatView === 'archive' ? chat.archived : !chat.archived
    )
    if (!query) return sort(activeChats)
    if (useCompanion) {
      return sort(
        activeChats.filter((chat) => (chat.title || '').toLowerCase().includes(query))
      )
    }
    const matched = localChats
      .filter((chat) => {
        if (chatView === 'archive' ? !chat.archived : chat.archived) return false
        if (!chat.messages.length) return false
        if ((chat.title || '').toLowerCase().includes(query)) return true
        return chat.messages.some((message) => {
          if ((message.content || '').toLowerCase().includes(query)) return true
          return (message.attachments ?? []).some((item) =>
            item.name.toLowerCase().includes(query)
          )
        })
      })
      .map(toMeta)
    return sort(matched)
  }, [chats, chatQuery, chatView, localChats, useCompanion])

  const persistLocal = (conversation: Conversation): void => {
    setLocalChats((previous) => {
      const next = [conversation, ...previous.filter((chat) => chat.id !== conversation.id)]
      saveLocalConversations(next)
      return next
    })
  }

  const selectChat = async (id: string): Promise<void> => {
    setScreen('chat')
    setError('')
    if (useCompanion) {
      try {
        const conversation = await getCompanionConversation(config, id)
        setCurrent({ ...conversation, messages: conversation.messages ?? [] })
      } catch (issue) {
        setError(issue instanceof Error ? issue.message : String(issue))
      }
      return
    }
    const found = localChats.find((chat) => chat.id === id)
    if (found) setCurrent(found)
  }

  const startNewChat = async (): Promise<void> => {
    setError('')
    setStatus('')
    setContext(null)
    setScreen('chat')
    if (useCompanion) {
      try {
        const meta = await createCompanionConversation(config)
        setCurrent({ ...meta, messages: [] })
        setCompanionChats((previous) => [meta, ...previous])
      } catch (issue) {
        setError(issue instanceof Error ? issue.message : String(issue))
      }
      return
    }
    setCurrent(newConversation())
  }

  const removeChat = async (id: string): Promise<void> => {
    if (!window.confirm(`${t.delete}?`)) return
    if (useCompanion) {
      try {
        await deleteCompanionConversation(config, id)
        setCompanionChats((previous) => previous.filter((chat) => chat.id !== id))
        if (current?.id === id) await startNewChat()
      } catch (issue) {
        setError(issue instanceof Error ? issue.message : String(issue))
      }
      return
    }
    updateConfig({
      deletedChats: { ...(config.deletedChats ?? {}), [id]: Date.now() }
    })
    setLocalChats((previous) => {
      const next = previous.filter((chat) => chat.id !== id)
      saveLocalConversations(next)
      return next
    })
    if (current?.id === id) setCurrent(newConversation())
    void mqttRef.current?.publish(true)
  }

  const togglePin = (id: string): void => {
    if (useCompanion) return
    setLocalChats((previous) => {
      const next = previous.map((chat) =>
        chat.id === id ? { ...chat, pinned: !chat.pinned, updatedAt: Date.now() } : chat
      )
      saveLocalConversations(next)
      return next
    })
    setCurrent((previous) =>
      previous && previous.id === id
        ? { ...previous, pinned: !previous.pinned, updatedAt: Date.now() }
        : previous
    )
    void mqttRef.current?.publish(true)
  }

  const saveChatMeta = (
    id: string,
    patch: { title?: string; folder?: string; tags?: string[]; archived?: boolean }
  ): void => {
    const title = patch.title?.trim()
    setLocalChats((previous) => {
      const next = previous.map((chat) =>
        chat.id === id
          ? {
              ...chat,
              ...(title ? { title } : {}),
              folder: patch.folder?.trim() || undefined,
              tags: patch.tags?.length ? patch.tags : undefined,
              archived: Boolean(patch.archived),
              updatedAt: Date.now()
            }
          : chat
      )
      saveLocalConversations(next)
      return next
    })
    setCurrent((previous) =>
      previous && previous.id === id
        ? {
            ...previous,
            ...(title ? { title } : {}),
            folder: patch.folder?.trim() || undefined,
            tags: patch.tags?.length ? patch.tags : undefined,
            archived: Boolean(patch.archived),
            updatedAt: Date.now()
          }
        : previous
    )
    void mqttRef.current?.publish(true)
  }

  const addFiles = useCallback(
    async (files: FileList | null): Promise<void> => {
      if (!files?.length) return
      if (useCompanion) {
        setError(
          config.locale === 'en'
            ? 'Attachments work while the phone answers directly. Disconnect from the PC or send files through it.'
            : 'Вложения работают, когда телефон отвечает сам. Отключите ПК или отправляйте файлы через него.'
        )
        return
      }
      const accepted: ChatAttachment[] = []
      for (const file of Array.from(files).slice(0, 6)) {
        try {
          if (file.type.startsWith('image/')) {
            const dataUrl = await shrinkImage(file)
            accepted.push({
              id: makeId(),
              kind: 'image',
              name: file.name,
              mediaType: 'image/jpeg',
              dataUrl
            })
          } else if (isOfficeFile(file.name)) {
            const value = await extractFileText(file)
            if (!value.trim()) {
              throw new Error(
                config.locale === 'en'
                  ? `${file.name}: no readable text found`
                  : `${file.name}: не удалось извлечь текст`
              )
            }
            accepted.push({ id: makeId(), kind: 'text', name: file.name, text: value })
          } else if (
            /\.(txt|md|markdown|csv|json|html|xml|ya?ml|log|ini|ts|tsx|js|jsx|py|java|kt|css|sql)$/i.test(
              file.name
            ) ||
            file.type.startsWith('text/')
          ) {
            const value = (await file.text()).slice(0, 40_000)
            accepted.push({ id: makeId(), kind: 'text', name: file.name, text: value })
          } else {
            setError(
              config.locale === 'en'
                ? `${file.name}: this format is not readable on the phone yet`
                : `${file.name}: этот формат на телефоне пока не читается`
            )
          }
        } catch (issue) {
          setError(issue instanceof Error ? issue.message : String(issue))
        }
      }
      if (accepted.length) {
        setPendingAttachments((previous) => [...previous, ...accepted].slice(0, 6))
        setError('')
      }
    },
    [config.locale, useCompanion]
  )

  const applyShare = useCallback(
    async (payload: SharedPayload): Promise<void> => {
      setScreen('chat')
      const sharedText = payload.text?.trim()
      if (sharedText) {
        setText((previous) => (previous ? `${previous} ${sharedText}` : sharedText))
      }
      const accepted: ChatAttachment[] = []
      for (const item of (payload.files ?? []).slice(0, 4)) {
        try {
          const file = sharedFile(item.name, item.mime, item.data)
          if (item.mime.startsWith('image/')) {
            accepted.push({
              id: makeId(),
              kind: 'image',
              name: item.name || 'image',
              mediaType: 'image/jpeg',
              dataUrl: await shrinkImage(file)
            })
          } else if (
            isOfficeFile(file.name) ||
            /\.(txt|md|markdown|csv|json|html|xml|ya?ml|log|ini)$/i.test(file.name) ||
            item.mime.startsWith('text/')
          ) {
            const value = await extractFileText(file)
            if (value.trim()) {
              accepted.push({ id: makeId(), kind: 'text', name: file.name, text: value })
            }
          }
        } catch {
          // skip unreadable shared file
        }
      }
      if (accepted.length) {
        setPendingAttachments((previous) => [...previous, ...accepted].slice(0, 6))
      }
      setStatus(
        config.locale === 'en' ? 'Added from another app' : 'Добавлено из другого приложения'
      )
      window.setTimeout(() => setStatus(''), 2500)
    },
    [config.locale]
  )

  useEffect(() => {
    const poll = (): void => {
      if (document.visibilityState !== 'visible') return
      void getPendingShare().then((payload) => {
        if (payload) void applyShare(payload)
      })
    }
    poll()
    const timer = window.setInterval(poll, 3000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [applyShare])

  const toggleVoice = async (): Promise<void> => {
    if (!voiceSupported()) {
      setError(
        config.locale === 'en'
          ? 'Voice input works in the Android app'
          : 'Голосовой ввод работает в Android-приложении'
      )
      return
    }
    if (voiceBusy) return

    if (config.voiceLocal) {
      if (!recording) {
        setVoiceBusy(true)
        try {
          const language =
            config.voiceLanguage === 'ru'
              ? 'ru-RU'
              : config.voiceLanguage === 'en'
                ? 'en-US'
                : config.locale === 'ru'
                  ? 'ru-RU'
                  : 'en-US'
          const session = await startLocalSpeech(language, {
            onPartial: (partial) => setStatus(partial),
            onFinal: (finalText) => {
              localVoiceRef.current = null
              setRecording(false)
              setVoiceBusy(false)
              setStatus('')
              const cleaned = finalText.trim()
              if (cleaned) {
                setText((previous) => (previous ? `${previous} ${cleaned}` : cleaned))
              }
            },
            onError: (message) => {
              localVoiceRef.current = null
              setRecording(false)
              setVoiceBusy(false)
              setStatus('')
              setError(message)
            }
          })
          localVoiceRef.current = session
          setRecording(true)
          setVoiceBusy(false)
          setError('')
          setStatus(config.locale === 'en' ? 'Listening…' : 'Слушаю…')
        } catch (issue) {
          setVoiceBusy(false)
          setError(issue instanceof Error ? issue.message : String(issue))
        }
        return
      }
      setRecording(false)
      setVoiceBusy(true)
      try {
        await localVoiceRef.current?.stop()
      } catch (issue) {
        setVoiceBusy(false)
        setError(issue instanceof Error ? issue.message : String(issue))
      }
      return
    }

    if (!recording) {
      try {
        await startVoiceRecording()
        setRecording(true)
        setError('')
      } catch (issue) {
        setError(issue instanceof Error ? issue.message : String(issue))
      }
      return
    }
    setRecording(false)
    setVoiceBusy(true)
    try {
      const { path } = await stopVoiceRecording()
      const apiKey = config.voiceKey.trim() || config.apiKey.trim()
      if (!apiKey) {
        throw new Error(
          config.locale === 'en'
            ? 'Add a speech-to-text API key in Settings → Behavior'
            : 'Укажите ключ распознавания речи в «Настройки → Поведение»'
        )
      }
      const transcribed = await transcribeVoice({
        url: config.voiceUrl,
        apiKey,
        model: config.voiceModel,
        language: config.voiceLanguage,
        path
      })
      if (transcribed) {
        setText((previous) => (previous ? `${previous} ${transcribed}` : transcribed))
      } else {
        setError(config.locale === 'en' ? 'No speech recognized' : 'Речь не распознана')
      }
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setVoiceBusy(false)
    }
  }

  const exportChat = async (format: 'docx' | 'xlsx' | 'pdf' | 'txt'): Promise<void> => {
    if (!current) return
    setExportOpen(false)
    try {
      const safe =
        (current.title || 'Assistant')
          .replace(/[\\/:*?"<>|]+/g, ' ')
          .trim()
          .slice(0, 60) || 'Assistant'
      const text = chatToText(current)
      if (format === 'docx') {
        const bytes = await buildDocx(current.title || 'Assistant', text)
        const run = exportAction === 'save' ? saveBytes : shareBytes
        await run(`${safe}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes)
      } else if (format === 'xlsx') {
        const rows: string[][] = [['Роль', 'Время', 'Сообщение']]
        for (const message of current.messages) {
          rows.push([
            message.role === 'user' ? 'Вы' : 'Assistant',
            new Date(message.createdAt).toLocaleString(
              config.locale === 'en' ? 'en-US' : 'ru-RU'
            ),
            message.content || ''
          ])
        }
        const bytes = await buildXlsx(current.title || 'Assistant', rows)
        const run = exportAction === 'save' ? saveBytes : shareBytes
        await run(
          `${safe}.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          bytes
        )
      } else if (format === 'pdf') {
        await createPdf(`${safe}.pdf`, current.title || 'Assistant', text, exportAction)
      } else {
        const bytes = new TextEncoder().encode(text)
        const run = exportAction === 'save' ? saveBytes : shareBytes
        await run(`${safe}.txt`, 'text/plain', bytes)
      }
      setStatus(
        exportAction === 'save'
          ? config.locale === 'en'
            ? 'Saved to Downloads'
            : 'Сохранено в Загрузки'
          : config.locale === 'en'
            ? 'Export opened'
            : 'Экспорт открыт'
      )
      window.setTimeout(() => setStatus(''), 2500)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    }
  }

  const startMeeting = async (): Promise<void> => {
    if (!voiceSupported()) {
      setError(
        config.locale === 'en'
          ? 'Meeting recording works in the Android app'
          : 'Запись встреч работает в Android-приложении'
      )
      return
    }
    try {
      await startVoiceRecording()
      setMeetingRecording(true)
      setMeetingSeconds(0)
      setMeetingNotes('')
      setMeetingStatus(config.locale === 'en' ? 'Recording…' : 'Идёт запись…')
      setError('')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    }
  }

  const stopMeeting = async (): Promise<void> => {
    if (!meetingRecording) return
    setMeetingRecording(false)
    setMeetingBusy(true)
    setMeetingStatus(config.locale === 'en' ? 'Transcribing…' : 'Расшифровываю…')
    try {
      const { path } = await stopVoiceRecording()
      const apiKey = config.voiceKey.trim() || config.apiKey.trim()
      if (!apiKey) {
        throw new Error(
          config.locale === 'en'
            ? 'Add a speech-to-text API key in Settings → Behavior'
            : 'Укажите ключ распознавания речи в «Настройки → Поведение»'
        )
      }
      const transcript = await transcribeVoice({
        url: config.voiceUrl,
        apiKey,
        model: config.voiceModel,
        language: config.voiceLanguage,
        path
      })
      if (!transcript.trim()) throw new Error('Речь не распознана')
      setMeetingStatus(config.locale === 'en' ? 'Writing notes…' : 'Составляю протокол…')
      try {
        const summary = await sendStandalone(config, [
          {
            id: makeId(),
            role: 'user',
            content:
              'Ты — секретарь встречи. Составь протокол на русском: краткое резюме, темы, решения, задачи с ответственными и сроками, если они упомянуты. Верни только Markdown.\n\nТранскрипт:\n' +
              transcript.slice(0, 50_000),
            createdAt: Date.now()
          }
        ])
        setMeetingNotes(summary)
      } catch {
        setMeetingNotes(transcript)
      }
      setMeetingStatus(config.locale === 'en' ? 'Done' : 'Готово')
    } catch (issue) {
      setMeetingStatus(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setMeetingBusy(false)
    }
  }

  const saveMeetingNotes = async (action: 'save' | 'share'): Promise<void> => {
    if (!meetingNotes.trim()) return
    try {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
      const text = `# Встреча ${new Date().toLocaleString()}\n\n${meetingNotes}\n`
      const bytes = new TextEncoder().encode(text)
      await (action === 'save' ? saveBytes : shareBytes)(
        `Meeting-${stamp}.md`,
        'text/markdown',
        bytes
      )
      setStatus(action === 'save' ? 'Сохранено в Загрузки' : 'Экспорт открыт')
      window.setTimeout(() => setStatus(''), 2000)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    }
  }

  const generateDocument = async (): Promise<void> => {
    const prompt = docPrompt.trim()
    if (!prompt || docBusy) return
    setDocBusy(true)
    try {
      const instruction =
        docFormat === 'xlsx'
          ? 'Верни только таблицу в формате TSV: первая строка — заголовки, разделитель — табуляция. Без пояснений и Markdown-разметки.'
          : docFormat === 'pptx'
            ? 'Верни только слайды: каждый слайд начинается с "## Заголовок", затем 3–6 строк "- пункт". Без пояснений.'
            : 'Верни только готовый текст документа без пояснений и без Markdown-разметки.'
      const text = await sendStandalone(config, [
        {
          id: makeId(),
          role: 'user',
          content: `${instruction}\n\nЗапрос: ${prompt}`,
          createdAt: Date.now()
        }
      ])
      const safe =
        prompt
          .replace(/[\\/:*?"<>|]+/g, ' ')
          .trim()
          .slice(0, 48) || 'Assistant document'
      if (docFormat === 'xlsx') {
        const rows = text
          .trim()
          .split(/\r?\n/)
          .map((line) => line.split('\t'))
        const bytes = await buildXlsx(safe, rows)
        await (exportAction === 'save' ? saveBytes : shareBytes)(
          `${safe}.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          bytes
        )
      } else if (docFormat === 'pptx') {
        const slides = parsePresentationSlides(text)
        if (!slides.length) throw new Error('Модель не вернула слайды')
        const bytes = await buildPresentation(safe, '', slides, 'warm')
        await (exportAction === 'save' ? saveBytes : shareBytes)(
          `${safe}.pptx`,
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          bytes
        )
      } else if (docFormat === 'pdf') {
        await createPdf(`${safe}.pdf`, safe, text, exportAction)
      } else {
        const bytes = await buildDocx(safe, text)
        await (exportAction === 'save' ? saveBytes : shareBytes)(
          `${safe}.docx`,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          bytes
        )
      }
      setExportOpen(false)
      setDocPrompt('')
      setStatus(config.locale === 'en' ? 'Document ready' : 'Документ готов')
      window.setTimeout(() => setStatus(''), 2500)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setDocBusy(false)
    }
  }

  useEffect(() => {
    if (!meetingRecording) return
    const timer = window.setInterval(() => setMeetingSeconds((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [meetingRecording])

  const speakMessage = async (text: string, id: string): Promise<void> => {
    if (!ttsSupported()) {
      setError(
        config.locale === 'en'
          ? 'Speech output works in the Android app'
          : 'Озвучка работает в Android-приложении'
      )
      return
    }
    if (speakingId === id) {
      await stopSpeaking().catch(() => undefined)
      setSpeakingId(null)
      return
    }
    try {
      await speakText(text, config.locale === 'en' ? 'en-US' : 'ru-RU', config.ttsRate)
      setSpeakingId(id)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    }
  }

  const send = async (): Promise<void> => {
    const value = text.trim()
    if (!value || sending) return
    const base = current ?? newConversation()
    if (blockedUntil) {
      setError(insultBlockMessage(config.locale))
      return
    }
    if (!useCompanion && config.insultGuard && isInsult(value)) {
      const until = Number.MAX_SAFE_INTEGER
      const blockedMessage = insultBlockMessage(config.locale)
      const offending: ChatMessage = {
        id: makeId(),
        role: 'user',
        content: value,
        createdAt: Date.now(),
        attachments: pendingAttachments.length ? pendingAttachments : undefined
      }
      const refusal: ChatMessage = {
        id: makeId(),
        role: 'assistant',
        content: blockedMessage,
        createdAt: Date.now(),
        error: blockedMessage
      }
      const blocked: Conversation = {
        ...base,
        title: base.messages.length ? base.title : value.slice(0, 60),
        updatedAt: Date.now(),
        messageCount: base.messages.length + 2,
        blockedUntil: until,
        messages: [...base.messages, offending, refusal]
      }
      setCurrent(blocked)
      setText('')
      setPendingAttachments([])
      setError('')
      persistLocal(blocked)
      return
    }
    const userMessage: ChatMessage = {
      id: makeId(),
      role: 'user',
      content: value,
      createdAt: Date.now(),
      attachments: pendingAttachments.length ? pendingAttachments : undefined
    }
    const assistantId = makeId()
    const assistant: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now()
    }
    const withMessages: Conversation = {
      ...base,
      title: base.messages.length ? base.title : value.slice(0, 60),
      updatedAt: Date.now(),
      messageCount: base.messages.length + 2,
      messages: [...base.messages, userMessage, assistant]
    }
    setCurrent(withMessages)
    setText('')
    setPendingAttachments([])
    setSending(true)
    setStatus(t.thinking)
    setError('')
    setContext(null)
    traceRef.current = []
    abortRef.current = new AbortController()

    const updateAssistant = (patch: Partial<ChatMessage>): void => {
      setCurrent((previous) => {
        if (!previous) return previous
        return {
          ...previous,
          messages: previous.messages.map((message) =>
            message.id === assistantId ? { ...message, ...patch } : message
          )
        }
      })
    }

    const setTrace = (next: AgentTraceEntry[]): void => {
      traceRef.current = next
      updateAssistant({ trace: next })
    }

    const applyTraceEvent = (event: AgentTraceEvent): void => {
      const current = traceRef.current
      switch (event.type) {
        case 'thought-start':
          setTrace([
            ...current,
            {
              id: event.id,
              kind: 'thought',
              label: config.locale === 'en' ? 'Thought' : 'Мысль',
              text: '',
              status: 'running',
              startedAt: event.startedAt
            }
          ])
          break
        case 'thought-delta': {
          const index = current.findIndex((entry) => entry.id === event.id)
          if (index < 0) return
          const next = [...current]
          next[index] = {
            ...next[index],
            text: `${next[index].text ?? ''}${event.delta}`.slice(0, 12_000)
          }
          setTrace(next)
          break
        }
        case 'thought-end': {
          setTrace(
            current.map((entry) =>
              entry.id === event.id
                ? {
                    ...entry,
                    status: 'done',
                    durationMs: event.durationMs ?? Math.max(0, Date.now() - entry.startedAt)
                  }
                : entry
            )
          )
          break
        }
        case 'tool-start':
          setTrace([
            ...current,
            {
              id: event.id,
              kind: 'tool',
              tool: event.tool,
              label: event.label,
              detail: event.detail,
              status: 'running',
              startedAt: event.startedAt
            }
          ])
          break
        case 'tool-end': {
          setTrace(
            current.map((entry) =>
              entry.id === event.id
                ? {
                    ...entry,
                    status: event.status,
                    durationMs: event.durationMs ?? Math.max(0, Date.now() - entry.startedAt),
                    output: event.output
                  }
                : entry
            )
          )
          break
        }
      }
    }

    const finalizeTrace = (): void => {
      if (!traceRef.current.some((entry) => entry.status === 'running')) return
      const now = Date.now()
      setTrace(
        traceRef.current.map((entry) =>
          entry.status === 'running'
            ? {
                ...entry,
                status: 'done',
                durationMs: entry.durationMs ?? Math.max(0, now - entry.startedAt)
              }
            : entry
        )
      )
    }

    try {
      if (useCompanion) {
        let companionThoughtId: string | null = null
        let companionThoughtStarted = 0
        const closeCompanionThought = (): void => {
          if (!companionThoughtId) return
          applyTraceEvent({
            type: 'thought-end',
            id: companionThoughtId,
            durationMs: Date.now() - companionThoughtStarted
          })
          companionThoughtId = null
        }
        const openCompanionThought = (): string => {
          if (!companionThoughtId) {
            companionThoughtId = `thought_comp_${Date.now()}`
            companionThoughtStarted = Date.now()
            applyTraceEvent({
              type: 'thought-start',
              id: companionThoughtId,
              startedAt: companionThoughtStarted
            })
          }
          return companionThoughtId
        }
        let conversation = withMessages
        const serverBacked = companionChats.some((chat) => chat.id === base.id)
        if (!serverBacked) {
          const meta = await createCompanionConversation(config)
          conversation = { ...conversation, id: meta.id }
          setCompanionChats((previous) => [meta, ...previous])
          setCurrent(conversation)
        }
        setStatus(t.thinking)
        await streamCompanionChat(
          config,
          { conversationId: conversation.id, text: value },
          (event) => {
            if (event.type === 'text-delta' && event.text) {
              setStatus('')
              setCurrent((previous) => {
                if (!previous) return previous
                return {
                  ...previous,
                  messages: previous.messages.map((message) =>
                    message.id === assistantId
                      ? { ...message, content: message.content + event.text }
                      : message
                  )
                }
              })
            } else if (event.type === 'reasoning-delta' && event.text) {
              const id = openCompanionThought()
              applyTraceEvent({ type: 'thought-delta', id, delta: String(event.text) })
            } else if (event.type === 'status' && event.text) {
              setStatus(event.text)
            } else if (event.type === 'context') {
              setContext({
                used: Number(event.usedTokens ?? 0),
                limit: Number(event.limitTokens ?? 0)
              })
            } else if (event.type === 'tool-start' && event.call) {
              closeCompanionThought()
              setStatus(String(event.call.label ?? event.call.name ?? ''))
              applyTraceEvent({
                type: 'tool-start',
                id: String(event.call.id ?? `tool_${Date.now()}`),
                tool: String(event.call.name ?? 'tool'),
                label: String(event.call.name ?? 'Tool'),
                detail: String(event.call.label ?? ''),
                startedAt: Number(event.call.startedAt ?? Date.now())
              })
            } else if (event.type === 'tool-end' && event.call) {
              applyTraceEvent({
                type: 'tool-end',
                id: String(event.call.id ?? ''),
                status: event.call.status === 'error' ? 'error' : 'done',
                durationMs:
                  typeof event.call.finishedAt === 'number' &&
                  typeof event.call.startedAt === 'number'
                    ? Math.max(0, event.call.finishedAt - event.call.startedAt)
                    : undefined,
                output: String(event.call.summary ?? '')
              })
            } else if (event.type === 'done') {
              closeCompanionThought()
              finalizeTrace()
              setStatus('')
              const final = event.message
              if (final && typeof final.content === 'string') {
                setCurrent((previous) => {
                  if (!previous) return previous
                  return {
                    ...previous,
                    title: final.content ? previous.title : previous.title,
                    messages: previous.messages.map((message) =>
                      message.id === assistantId
                        ? {
                            ...message,
                            content: final.content,
                            error: final.error
                          }
                        : message
                    )
                  }
                })
              }
            } else if (event.type === 'blocked' && event.until) {
              closeCompanionThought()
              finalizeTrace()
              setCurrent((previous) =>
                previous ? { ...previous, blockedUntil: event.until } : previous
              )
            } else if (event.type === 'aborted') {
              closeCompanionThought()
              finalizeTrace()
              setStatus('')
            } else if (event.type === 'error' && event.message) {
              closeCompanionThought()
              finalizeTrace()
              setError(String(event.message))
              setStatus('')
            }
          },
          abortRef.current.signal
        )
        void refreshCompanionChats()
      } else {
        let answer = ''
        setStatus(t.thinking)
        let sendConfig = config
        if (
          config.presetId === 'qwen-oauth' &&
          config.oauthRefreshToken &&
          (config.oauthExpiresAt ?? 0) < Date.now() + 60_000
        ) {
          try {
            const tokens = await refreshQwen(config.oauthRefreshToken)
            sendConfig = {
              ...config,
              apiKey: tokens.accessToken,
              oauthRefreshToken: tokens.refreshToken ?? config.oauthRefreshToken,
              oauthExpiresAt: tokens.expiresAt
            }
            updateConfig({
              apiKey: sendConfig.apiKey,
              oauthRefreshToken: sendConfig.oauthRefreshToken,
              oauthExpiresAt: sendConfig.oauthExpiresAt
            })
          } catch {
            // keep the current token; the provider will explain the failure
          }
        }
        const contextParts: string[] = []
        if (sendConfig.knowledgeEnabled) {
          const local = await searchKnowledge(value, 4)
          if (local) contextParts.push(local)
        }
        if (sendConfig.searchEnabled) {
          setStatus(t.webSearch)
          const web = await searchWeb(value)
          if (web) contextParts.push(web)
          setStatus(t.thinking)
        }
        const knowledge = contextParts.join('\n\n')
        let finalAnswer = ''
        try {
          finalAnswer = await sendStandaloneAgent(
            sendConfig,
            [...base.messages, userMessage],
            knowledge,
            {
              onDelta: (delta) => {
                answer += delta
                setStatus('')
                updateAssistant({ content: answer })
              },
              onStatus: (text) => setStatus(text),
              confirm: askConfirm,
              onTrace: applyTraceEvent
            },
            abortRef.current.signal
          )
        } catch (agentIssue) {
          const agentMessage =
            agentIssue instanceof Error ? agentIssue.message : String(agentIssue)
          if (
            answer.trim() ||
            agentMessage === 'AbortError' ||
            !/tool|function|unsupported/i.test(agentMessage)
          ) {
            throw agentIssue
          }
          traceRef.current = []
          updateAssistant({ trace: undefined })
          await sendStandaloneStream(
            sendConfig,
            [...base.messages, userMessage],
            (delta) => {
              answer += delta
              setStatus('')
              updateAssistant({ content: answer })
            },
            abortRef.current.signal,
            knowledge
          )
          finalAnswer = answer
        }
        if (finalAnswer.trim() && finalAnswer !== answer) {
          answer = finalAnswer
          updateAssistant({ content: answer })
        }
        finalizeTrace()
        const savedTrace = traceRef.current.length ? traceRef.current : undefined
        const saved: Conversation = {
          ...withMessages,
          updatedAt: Date.now(),
          messages: withMessages.messages.map((message) =>
            message.id === assistantId
              ? { ...message, content: answer, trace: savedTrace }
              : message
          )
        }
        persistLocal(saved)
        void mqttRef.current?.publish(true)
      }
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : String(issue)
      finalizeTrace()
      if (message !== 'AbortError') {
        setError(message)
        updateAssistant({
          content: `⚠️ ${message}`,
          error: message
        })
      }
    } finally {
      setSending(false)
      setStatus('')
      abortRef.current = null
      if (!useCompanion) {
        setCurrent((previous) => {
          if (previous) persistLocal(previous)
          return previous
        })
      }
    }
  }

  const stop = (): void => {
    abortRef.current?.abort()
    if (useCompanion && current?.id) {
      void fetch(`${config.serverUrl.replace(/\/+$/, '')}/api/chat/abort`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ conversationId: current.id })
      }).catch(() => undefined)
    }
    setSending(false)
    setStatus('')
  }

  const connect = async (): Promise<void> => {
    setPairingBusy(true)
    setPairingError('')
    try {
      const result = await pairCompanion(config.serverUrl, pairingCode)
      const next: Config = {
        ...config,
        mode: 'companion',
        token: result.token
      }
      setConfig(next)
      saveConfig(next)
      setPairingCode('')
      setScreen('chat')
      await refreshCompanionChats(next)
    } catch (issue) {
      setPairingError(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setPairingBusy(false)
    }
  }

  const disconnect = (): void => {
    updateConfig({ token: '', mode: 'standalone' })
    setCompanionChats([])
    const latest = [...localChats].sort((a, b) => b.updatedAt - a.updatedAt)[0]
    setCurrent(latest ?? newConversation())
  }

  useEffect(() => {
    localChatsRef.current = localChats
  }, [localChats])

  useEffect(() => {
    configRef.current = config
  }, [config])

  useEffect(() => {
    void knowledgeCount().then(setKnowledgeChunks)
  }, [])

  useEffect(() => {
    if (!locked) return
    void isAppLockAvailable().then((available) => {
      if (!available) setLocked(false)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const tryUnlock = async (): Promise<void> => {
    if (await unlockApp()) setLocked(false)
  }

  const checkUpdates = async (quiet = true): Promise<void> => {
    if (!isAndroid()) return
    try {
      const info = await checkForUpdate()
      if (info && isNewer(info.latestVersion, info.currentVersion)) {
        setUpdateInfo(info)
        setUpdateMessage('')
      } else if (!quiet) {
        setUpdateMessage('У вас последняя версия')
        setUpdateInfo(null)
      }
    } catch (issue) {
      if (!quiet) {
        setUpdateMessage(issue instanceof Error ? issue.message : String(issue))
      }
    }
  }

  const installUpdate = async (): Promise<void> => {
    if (!updateInfo || updateBusy) return
    setUpdateBusy(true)
    setUpdateProgress(0)
    setUpdateMessage('')
    try {
      const result = await downloadAndInstall(updateInfo, setUpdateProgress)
      if (!result.ok) {
        setUpdateMessage(result.message ?? 'Не удалось запустить установку')
      } else {
        setUpdateMessage('Откройте установщик и подтвердите обновление')
      }
    } catch (issue) {
      setUpdateMessage(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setUpdateBusy(false)
      setUpdateProgress(null)
    }
  }

  useEffect(() => {
    void currentVersion().then(setAppVersion)
    const timers = [5000, 20_000, 60_000].map((delay) =>
      window.setTimeout(() => void checkUpdates(true), delay)
    )
    const interval = window.setInterval(() => void checkUpdates(true), 6 * 60 * 60 * 1000)
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void checkUpdates(true)
    }
    const onFocus = (): void => void checkUpdates(true)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    return () => {
      for (const timer of timers) window.clearTimeout(timer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!config.mqttDeviceId) updateConfig({ mqttDeviceId: buildDeviceId() })
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!backgroundSyncSupported()) return
    if (config.backgroundSync && config.mqttCode.trim()) {
      void startBackgroundSync().catch(() => undefined)
    } else {
      void stopBackgroundSync().catch(() => undefined)
    }
  }, [config.backgroundSync, config.mqttCode])

  useEffect(() => {
    if (!config.mqttCode.trim()) {
      mqttRef.current?.stop()
      mqttRef.current = null
      setMqttStatus(null)
      return
    }
    const sync = new MqttSync(
      () => configRef.current,
      () => localChatsRef.current,
      (conversations) => {
        const normalized = normalizeRemoteConversations(conversations)
        setLocalChats(normalized)
        saveLocalConversations(normalized)
        setCurrent((previous) =>
          previous
            ? normalized.find((chat) => chat.id === previous.id) ?? previous
            : previous
        )
      },
      (status) => setMqttStatus(status),
      (state) => setSyncChoice(state),
      (patch) => updateConfig(patch),
      (prefs) => {
        const patch: Partial<Config> = {}
        if (prefs.ui?.locale === 'ru' || prefs.ui?.locale === 'en') {
          patch.locale = prefs.ui.locale
        }
        if (typeof prefs.chat?.insultGuard === 'boolean') {
          patch.insultGuard = prefs.chat.insultGuard
        }
        if (Object.keys(patch).length) updateConfig(patch)
      }
    )
    mqttRef.current = sync
    setSyncError('')
    void sync.start().catch((issue) => {
      setSyncError(issue instanceof Error ? issue.message : String(issue))
    })
    return () => {
      sync.stop()
      if (mqttRef.current === sync) mqttRef.current = null
    }
  }, [config.mqttCode, config.mqttUrl, config.mqttDeviceId, config.locale])

  const preset = presetById(config.presetId)
  const contextLimit = guessContextWindow(config.model)
  const picker = presetById(pickerPreset)
  const modelFilter = modelQuery.trim().toLowerCase()
  const visibleModels = modelFilter
    ? PRESETS.flatMap((item) =>
        [...new Set([...(remoteModels[item.id] ?? []), ...item.models])]
          .filter(
            (model) =>
              model.toLowerCase().includes(modelFilter) ||
              item.name.toLowerCase().includes(modelFilter)
          )
          .map((model) => ({ presetId: item.id, model, provider: item.name }))
      )
    : [...new Set([...(remoteModels[pickerPreset] ?? []), ...picker.models])].map((model) => ({
        presetId: pickerPreset,
        model,
        provider: picker.name
      }))
  const pickerRecent = recentModels.filter(
    (item) =>
      !modelFilter ||
      item.model.toLowerCase().includes(modelFilter) ||
      presetById(item.presetId).name.toLowerCase().includes(modelFilter)
  )

  return (
    <div className="app">
      {locked ? (
        <div className="lock-screen">
          <div className="lock-logo">A</div>
          <strong>Assistant</strong>
          <span>
            {config.locale === 'en'
              ? 'Unlock with your device PIN or biometrics'
              : 'Разблокируйте PIN-кодом или биометрией'}
          </span>
          <button type="button" className="primary" onClick={() => void tryUnlock()}>
            {config.locale === 'en' ? 'Unlock' : 'Разблокировать'}
          </button>
        </div>
      ) : null}
      <header className="topbar">
        {screen === 'chat' ? (
          <button
            type="button"
            className="icon-button"
            onClick={() => setScreen('chats')}
            title={t.chats}
            aria-label={t.chats}
          >
            <MessageCircle size={22} />
          </button>
        ) : (
          <button
            type="button"
            className="icon-button"
            onClick={() => setScreen('chat')}
            title={config.locale === 'en' ? 'Back' : 'Назад'}
            aria-label={config.locale === 'en' ? 'Back' : 'Назад'}
          >
            <ChevronLeft size={24} />
          </button>
        )}
        <div className="topbar-title">
          <div className="topbar-heading">
            {screen === 'settings'
              ? t.settings
              : screen === 'chats'
                ? t.chats
                : screen === 'files'
                  ? config.locale === 'en'
                    ? 'Files'
                    : 'Файлы'
                  : current?.title?.trim() || 'Assistant'}
          </div>
          {screen === 'chat' ? (
            <button type="button" className="model-chip" onClick={openModelSheet}>
              {useCompanion ? (
                <>
                  <Wifi size={12} /> {t.companion}
                </>
              ) : (
                <>
                  <span>{config.model}</span>
                  <ChevronDown size={14} />
                </>
              )}
            </button>
          ) : null}
        </div>
        <div className="topbar-actions">
          {screen === 'chat' ? (
            <>
              <button
                type="button"
                className="icon-button"
                onClick={() => void startNewChat()}
                title={t.newChat}
                aria-label={t.newChat}
              >
                <MessageSquarePlus size={21} />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => setMoreOpen(true)}
                title={config.locale === 'en' ? 'More' : 'Ещё'}
                aria-label={config.locale === 'en' ? 'More' : 'Ещё'}
              >
                <MoreVertical size={22} />
              </button>
            </>
          ) : screen === 'chats' ? (
            <button
              type="button"
              className="icon-button"
              onClick={() => void startNewChat()}
              title={t.newChat}
              aria-label={t.newChat}
            >
              <MessageSquarePlus size={21} />
            </button>
          ) : screen === 'settings' ? (
            <span className={`saved ${settingsSaved ? 'visible' : ''}`}>
              <Check size={15} /> {t.saved}
            </span>
          ) : null}
        </div>
      </header>

      {updateInfo ? (
        <div className="update-banner">
          <Download size={18} />
          <div>
            <strong>Доступно обновление {updateInfo.latestVersion}</strong>
            <span>
              {updateProgress !== null
                ? `Скачивание… ${updateProgress}%`
                : updateMessage || 'Скачайте и установите новую версию.'}
            </span>
            {updateProgress !== null ? (
              <div className="update-progress">
                <span style={{ width: `${updateProgress}%` }} />
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className="primary compact"
            disabled={updateBusy}
            onClick={() => void installUpdate()}
          >
            {updateBusy ? <Loader2 size={15} className="spin" /> : 'Обновить'}
          </button>
        </div>
      ) : null}

      {blockedUntil ? (
        <div className="block-banner">
          <ShieldAlert size={18} />
          <div>
            <strong>
              {config.locale === 'en'
                ? 'Chat blocked forever'
                : 'Чат заблокирован навсегда'}
            </strong>
            <span>
              {config.locale === 'en'
                ? 'Insults are not allowed. This chat cannot be restored.'
                : 'Оскорбления запрещены. Этот чат восстановить нельзя.'}
            </span>
          </div>
        </div>
      ) : null}

      {screen === 'chat' ? (
        <>
          <main className="messages">
            {!messages.length ? (
              <div className="empty">
                <div className="empty-logo">A</div>
                <h1>{t.emptyTitle}</h1>
                <p>{t.emptyHint}</p>
                {!useCompanion ? (
                  <div className="empty-card">
                    <div>
                      <span>{t.model}</span>
                      <strong>{config.model}</strong>
                    </div>
                    <div>
                      <span>{t.context}</span>
                      <strong>{Math.round(contextLimit / 1000)}k</strong>
                    </div>
                  </div>
                ) : (
                  <div className="empty-card">
                    <div>
                      <span>{t.mode}</span>
                      <strong>{t.companion}</strong>
                    </div>
                    <div>
                      <span>{t.context}</span>
                      <strong>{Math.round(contextLimit / 1000)}k</strong>
                    </div>
                  </div>
                )}
                <div className="empty-actions">
                  <button type="button" className="ghost model-switch" onClick={openModelSheet}>
                    <SlidersHorizontal size={14} />
                    {config.locale === 'en' ? 'Switch model' : 'Сменить модель'}
                  </button>
                  <button
                    type="button"
                    className="ghost model-switch"
                    onClick={() => setTemplatesOpen(true)}
                  >
                    <LayoutTemplate size={14} />
                    {config.locale === 'en' ? 'Templates' : 'Шаблоны'}
                  </button>
                </div>
              </div>
            ) : (
              messages.map((message, messageIndex) => (
                <div key={message.id} className={`bubble-row ${message.role}`}>
                  {message.role === 'assistant' ? (
                    <div className="assistant-avatar" aria-hidden="true">
                      A
                    </div>
                  ) : null}
                  <div className={`bubble ${message.role} ${message.error ? 'error' : ''}`}>
                    {message.role === 'assistant' ? (
                      <>
                        {message.trace?.length ? (
                          <TraceView
                            trace={message.trace}
                            active={sending && messageIndex === messages.length - 1}
                            status={status}
                            locale={config.locale}
                          />
                        ) : null}
                        {message.content ? (
                          <>
                            <div
                              className="markdown"
                              dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }}
                            />
                            {!message.error ? (
                              <button
                                type="button"
                                className="speak-button"
                                onClick={() => void speakMessage(message.content, message.id)}
                                title={config.locale === 'en' ? 'Read aloud' : 'Озвучить'}
                              >
                                {speakingId === message.id ? (
                                  <Square size={12} fill="currentColor" />
                                ) : (
                                  <Volume2 size={14} />
                                )}
                              </button>
                            ) : null}
                          </>
                        ) : message.trace?.length ? null : (
                          <div className="typing">
                            <span />
                            <span />
                            <span />
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {(message.attachments ?? []).some(
                          (item): item is ImageAttachment => item.kind === 'image'
                        ) ? (
                          <div className="bubble-images">
                            {(message.attachments ?? [])
                              .filter((item): item is ImageAttachment => item.kind === 'image')
                              .map((image) => (
                                <img key={image.id} src={image.dataUrl} alt={image.name} />
                              ))}
                          </div>
                        ) : null}
                        {(message.attachments ?? []).some(
                          (item): item is TextAttachment => item.kind === 'text'
                        ) ? (
                          <div className="bubble-files">
                            {(message.attachments ?? [])
                              .filter((item): item is TextAttachment => item.kind === 'text')
                              .map((file) => (
                                <span key={file.id}>
                                  <Paperclip size={12} /> {file.name}
                                </span>
                              ))}
                          </div>
                        ) : null}
                        {message.content ? (
                          <div className="plain">{message.content}</div>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
            {status && !hasActiveTrace ? <div className="status-line">{status}</div> : null}
            <div ref={endRef} />
          </main>

          <footer className="composer">
            {error ? (
              <div className="error-line" onClick={() => setError('')}>
                {error}
              </div>
            ) : null}
            {context ? (
              <div className="context-line">
                {Math.round(context.used / 1000)}k / {Math.round(context.limit / 1000)}k{' '}
                {t.context}
              </div>
            ) : null}
            {pendingAttachments.length ? (
              <div className="pending-files">
                {pendingAttachments.map((item) =>
                  item.kind === 'image' ? (
                    <div className="pending-thumb" key={item.id}>
                      <img src={item.dataUrl} alt={item.name} />
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((previous) =>
                            previous.filter((entry) => entry.id !== item.id)
                          )
                        }
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ) : (
                    <span className="pending-file" key={item.id}>
                      <Paperclip size={12} /> {item.name}
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((previous) =>
                            previous.filter((entry) => entry.id !== item.id)
                          )
                        }
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )
                )}
              </div>
            ) : null}
            <div className="composer-row">
              <button
                type="button"
                className="attach"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={18} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                hidden
                multiple
                accept="image/*,.pdf,.docx,.xlsx,.pptx,.txt,.md,.markdown,.csv,.json,.html,.xml,.yml,.yaml,.log,.ini,.ts,.tsx,.js,.jsx,.py,.java,.kt,.css,.sql"
                onChange={(event) => {
                  void addFiles(event.target.files)
                  event.currentTarget.value = ''
                }}
              />
              <button
                type="button"
                className={`attach mic ${recording ? 'recording' : ''}`}
                disabled={voiceBusy}
                onClick={() => void toggleVoice()}
                title={recording ? 'Stop' : 'Voice'}
              >
                {voiceBusy ? (
                  <Loader2 size={16} className="spin" />
                ) : recording ? (
                  <Square size={15} fill="currentColor" />
                ) : (
                  <Mic size={17} />
                )}
              </button>
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                placeholder={t.placeholder}
                onChange={(event) => {
                  setText(event.target.value)
                  const element = event.target
                  element.style.height = 'auto'
                  element.style.height = `${Math.min(element.scrollHeight, 140)}px`
                }}
              />
              {sending ? (
                <button type="button" className="send stop" onClick={stop}>
                  <Square size={16} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="send"
                  onClick={() => void send()}
                  disabled={!text.trim() || Boolean(blockedUntil)}
                >
                  <ArrowUp size={20} />
                </button>
              )}
            </div>
          </footer>
        </>
      ) : null}

      {screen === 'settings' ? (
        <section className="panel">
          <div className="panel-body">
            <div className="field">
              <label>{t.language}</label>
              <div className="segmented">
                <button
                  type="button"
                  className={config.locale === 'ru' ? 'active' : ''}
                  onClick={() => updateConfig({ locale: 'ru' })}
                >
                  {t.russian}
                </button>
                <button
                  type="button"
                  className={config.locale === 'en' ? 'active' : ''}
                  onClick={() => updateConfig({ locale: 'en' })}
                >
                  {t.english}
                </button>
              </div>
            </div>

            <div className="field">
              <label>Синхронизация</label>
              <input
                type="url"
                value={config.mqttUrl}
                placeholder="wss://broker.hivemq.com:8884/mqtt"
                onChange={(event) => updateConfig({ mqttUrl: event.target.value })}
              />
              <input
                type="text"
                value={config.mqttCode}
                placeholder="Код аккаунта"
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateConfig({ mqttCode: event.target.value })}
              />
              <span className="hint">
                Один код = один аккаунт. Введите его на всех устройствах. Сообщения шифруются, брокер не видит содержимое.
              </span>
              {mqttStatus ? (
                <span className="hint">
                  {mqttStatus.connected ? '● ' : '○ '}
                  {mqttStatus.message}
                </span>
              ) : null}
              {syncMessage ? <span className="hint">{syncMessage}</span> : null}
              {syncError ? <div className="error-line">{syncError}</div> : null}
              <div className="sync-buttons">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    updateConfig({
                      mqttCode: buildAccountCode(),
                      mqttDeviceId: config.mqttDeviceId || buildDeviceId()
                    })
                    setSyncMessage('Код создан. Скопируйте его на другие устройства.')
                  }}
                >
                  Создать код
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={!config.mqttCode}
                  onClick={() => {
                    void navigator.clipboard.writeText(config.mqttCode)
                    setSyncMessage('Код скопирован')
                  }}
                >
                  Копировать
                </button>
                <button
                  type="button"
                  className="primary compact"
                  disabled={!config.mqttCode}
                  onClick={() => void mqttRef.current?.publish(true)}
                >
                  Отправить
                </button>
              </div>
            </div>

            <div className="field">
              <label>{config.locale === 'en' ? 'Phone control' : 'Управление телефоном'}</label>
              <span className="hint">
                {config.locale === 'en'
                  ? 'Reads the Android accessibility tree and lets the agent press buttons, fill fields and scroll apps you ask it to control. No screenshots.'
                  : 'Читает дерево доступности Android и позволяет агенту нажимать кнопки, заполнять поля и прокручивать приложения по вашей просьбе. Без скриншотов.'}
              </span>
              {phoneStatusInfo ? (
                <span className="hint">
                  {!phoneStatusInfo.supported
                    ? config.locale === 'en'
                      ? 'Available in the Android app.'
                      : 'Доступно в Android-приложении.'
                    : phoneStatusInfo.enabled
                      ? config.locale === 'en'
                        ? '● Accessibility access is enabled.'
                        : '● Доступ через специальные возможности включён.'
                      : config.locale === 'en'
                        ? '○ Accessibility access is off.'
                        : '○ Доступ через специальные возможности выключен.'}
                </span>
              ) : null}
              <span className="hint">
                {config.locale === 'en'
                  ? 'Android 13+: if the Accessibility toggle is greyed out, open App info → ⋮ → Allow restricted settings.'
                  : 'Android 13+: если переключатель в специальных возможностях серый, откройте «Информация о приложении → ⋮ → Разрешить ограниченные настройки».'}
              </span>
              <div className="sync-buttons">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void refreshPhoneStatus()}
                >
                  <RefreshCw size={15} /> {config.locale === 'en' ? 'Check' : 'Проверить'}
                </button>
                <button
                  type="button"
                  className="primary compact"
                  onClick={() => {
                    if (!phoneControlAvailable()) {
                      setError(
                        config.locale === 'en'
                          ? 'Phone control works in the Android app.'
                          : 'Управление телефоном работает в Android-приложении.'
                      )
                      return
                    }
                    void openPhoneAccessibilitySettings().catch((issue) => {
                      setError(issue instanceof Error ? issue.message : String(issue))
                    })
                  }}
                >
                  <SlidersHorizontal size={15} />{' '}
                  {config.locale === 'en' ? 'Android settings' : 'Настройки Android'}
                </button>
              </div>
            </div>

            <div className="field">
              <label>
                {config.locale === 'en' ? 'Notification access' : 'Доступ к уведомлениям'}
              </label>
              <span className="hint">
                {config.locale === 'en'
                  ? 'Lets the agent summarize active notifications and messages on request. You can disable it in Android settings at any time.'
                  : 'Позволяет агенту по запросу читать активные уведомления и сообщения. Отключить можно в настройках Android в любой момент.'}
              </span>
              {notificationStatusInfo ? (
                <span className="hint">
                  {notificationStatusInfo.enabled
                    ? config.locale === 'en'
                      ? '● Notification access is enabled.'
                      : '● Доступ к уведомлениям включён.'
                    : config.locale === 'en'
                      ? '○ Notification access is off.'
                      : '○ Доступ к уведомлениям выключен.'}
                </span>
              ) : null}
              <div className="sync-buttons">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void refreshPhoneStatus()}
                >
                  <RefreshCw size={15} /> {config.locale === 'en' ? 'Check' : 'Проверить'}
                </button>
                <button
                  type="button"
                  className="primary compact"
                  onClick={() => {
                    if (!phoneControlAvailable()) {
                      setError(
                        config.locale === 'en'
                          ? 'Notification access works in the Android app.'
                          : 'Доступ к уведомлениям работает в Android-приложении.'
                      )
                      return
                    }
                    void openPhoneNotificationSettings().catch((issue) => {
                      setError(issue instanceof Error ? issue.message : String(issue))
                    })
                  }}
                >
                  {config.locale === 'en' ? 'Notification settings' : 'Настройки уведомлений'}
                </button>
              </div>
            </div>

            <div className="field">
              <label>Обновления</label>
              <span className="hint">Версия {appVersion}</span>
              <div className="sync-buttons">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void checkUpdates(false)}
                >
                  <RefreshCw size={15} /> Проверить
                </button>
                <button
                  type="button"
                  className="primary compact"
                  disabled={!updateInfo || updateBusy}
                  onClick={() => void installUpdate()}
                >
                  <Download size={15} /> Обновить
                </button>
              </div>
              {updateMessage ? <span className="hint">{updateMessage}</span> : null}
              {updateProgress !== null ? (
                <div className="update-progress">
                  <span style={{ width: `${updateProgress}%` }} />
                </div>
              ) : null}
            </div>

            <div className="settings-divider" />

            <>
                <div className="field">
                  <label>{t.provider}</label>
                  <select
                    value={config.presetId}
                    onChange={(event) => activatePreset(event.target.value)}
                  >
                    {PRESETS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>{t.baseUrl}</label>
                  <input
                    type="url"
                    value={config.baseUrl}
                    placeholder="https://api.example.com/v1"
                    onChange={(event) => updateConfig({ baseUrl: event.target.value })}
                  />
                </div>
                <div className="field">
                  <label>{t.model}</label>
                  <input
                    type="text"
                    value={config.model}
                    list="models"
                    onChange={(event) => updateConfig({ model: event.target.value })}
                  />
                  <datalist id="models">
                    {[...new Set([...(remoteModels[config.presetId] ?? []), ...preset.models])].map(
                      (model) => (
                        <option key={model} value={model} />
                      )
                    )}
                  </datalist>
                  <span className="hint">
                    {Math.round(guessContextWindow(config.model) / 1000)}k {t.context}
                  </span>
                </div>
                <div className="field">
                  <label>{t.apiKey}</label>
                  <input
                    type="password"
                    value={config.apiKey}
                    placeholder="sk-…"
                    autoComplete="off"
                    onChange={(event) => updateConfig({ apiKey: event.target.value })}
                  />
                  <span className="hint">{t.standaloneHint}</span>
                </div>
                {preset.id === 'qwen-oauth' ? (
                  <div className="qwen-signin">
                    {config.apiKey ? (
                      <div className="connected-card">
                        <Check size={18} />
                        <div>
                          <strong>Qwen подключён</strong>
                          <span>{config.model}</span>
                        </div>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() =>
                            updateConfig({
                              apiKey: '',
                              oauthRefreshToken: undefined,
                              oauthExpiresAt: undefined
                            })
                          }
                        >
                          Выйти
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="primary"
                          disabled={qwenBusy}
                          onClick={() => void startQwenSignIn()}
                        >
                          {qwenBusy ? (
                            <Loader2 size={17} className="spin" />
                          ) : (
                            <Link2 size={17} />
                          )}
                          Войти через Qwen
                        </button>
                        {qwenDevice ? (
                          <div className="qwen-code">
                            <strong>{qwenDevice.userCode}</strong>
                            <span>Введите код на chat.qwen.ai</span>
                            <div className="qwen-code-actions">
                              <button
                                type="button"
                                className="ghost"
                                onClick={() => void openExternal(qwenDevice.verificationUri)}
                              >
                                Открыть
                              </button>
                              <button type="button" className="ghost" onClick={cancelQwenSignIn}>
                                Отмена
                              </button>
                            </div>
                          </div>
                        ) : null}
                        {qwenMessage ? <span className="hint">{qwenMessage}</span> : null}
                        <span className="hint">
                          Вход по коду устройства, без API-ключа — как на компьютере.
                        </span>
                      </>
                    )}
                  </div>
                ) : null}
                {preset.id === 'opencode-go' ? (
                  <div className="field">
                    <label>
                      {config.locale === 'en' ? 'OpenCode Go limits' : 'Лимиты OpenCode Go'}
                    </label>
                    <div className="sync-buttons">
                      <button
                        type="button"
                        className="ghost"
                        disabled={!config.apiKey.trim() || goUsageBusy}
                        onClick={() => void refreshGoUsage()}
                      >
                        {goUsageBusy ? (
                          <Loader2 size={15} className="spin" />
                        ) : (
                          <RefreshCw size={15} />
                        )}
                        {config.locale === 'en' ? 'Check' : 'Проверить'}
                      </button>
                    </div>
                    {goUsage ? (
                      <div className="usage-list">
                        {(['rolling', 'weekly', 'monthly'] as const).map((key) => {
                          const meter = goUsage[key]
                          if (!meter) return null
                          const label =
                            key === 'rolling'
                              ? config.locale === 'en'
                                ? '5 hours'
                                : '5 часов'
                              : key === 'weekly'
                                ? config.locale === 'en'
                                  ? 'Week'
                                  : 'Неделя'
                                : config.locale === 'en'
                                  ? 'Month'
                                  : 'Месяц'
                          return (
                            <div className="usage-row" key={key}>
                              <span>{label}</span>
                              <div className="usage-bar">
                                <span
                                  style={{
                                    width: `${Math.max(0, Math.min(100, meter.percent))}%`
                                  }}
                                />
                              </div>
                              <strong>{Math.round(meter.percent)}%</strong>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <span className="hint">
                        {config.locale === 'en'
                          ? 'Shows how much of the Go allowance is used.'
                          : 'Показывает, сколько лимита Go израсходовано.'}
                      </span>
                    )}
                  </div>
                ) : null}
                <div className="field">
              <label>{config.locale === 'en' ? 'Behavior' : 'Поведение'}</label>
              <div className="sync-buttons">
                <button
                  type="button"
                  className={config.insultGuard ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ insultGuard: true })}
                >
                  {config.locale === 'en' ? 'Insult guard on' : 'Защита включена'}
                </button>
                <button
                  type="button"
                  className={!config.insultGuard ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ insultGuard: false })}
                >
                  {config.locale === 'en' ? 'Off' : 'Выключена'}
                </button>
              </div>
              <span className="hint">
                {config.locale === 'en'
                  ? 'If the user insults the assistant, the chat is blocked immediately and forever. You can turn the guard itself off, but a blocked chat cannot be restored. Turning the guard off is not recommended.'
                  : 'Если пользователь оскорбляет помощника, чат блокируется сразу и навсегда. Можно отключить саму защиту, но заблокированный чат восстановить нельзя. Отключать защиту не рекомендуется.'}
              </span>
            </div>
            <div className="field">
              <label>{config.locale === 'en' ? 'System prompt' : 'Системный промпт'}</label>
              <textarea
                rows={3}
                value={config.systemPrompt}
                placeholder={
                  config.locale === 'en'
                    ? 'Optional: how the assistant should behave'
                    : 'Необязательно: как помощник должен себя вести'
                }
                onChange={(event) => updateConfig({ systemPrompt: event.target.value })}
              />
            </div>
            <div className="field">
              <label>{config.locale === 'en' ? 'Temperature' : 'Температура'}</label>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={config.temperature}
                onChange={(event) =>
                  updateConfig({ temperature: Number(event.target.value) || 0 })
                }
              />
              <span className="hint">{config.temperature.toFixed(1)}</span>
            </div>
            <div className="field">
              <label>{config.locale === 'en' ? 'Speech to text' : 'Распознавание речи'}</label>
              <div className="segmented">
                <button
                  type="button"
                  className={config.voiceLocal ? 'active' : ''}
                  onClick={() => updateConfig({ voiceLocal: true })}
                >
                  {config.locale === 'en' ? 'Local (Android)' : 'Локально (Android)'}
                </button>
                <button
                  type="button"
                  className={!config.voiceLocal ? 'active' : ''}
                  onClick={() => updateConfig({ voiceLocal: false })}
                >
                  {config.locale === 'en' ? 'Cloud API' : 'Облачный API'}
                </button>
              </div>
              {config.voiceLocal ? (
                <span className="hint">
                  {config.locale === 'en'
                    ? 'Uses Android speech recognition with offline preference. If it asks for network or unavailable language, install the offline language pack or switch to Cloud API.'
                    : 'Использует системное распознавание Android с приоритетом офлайн. Если просит сеть или язык недоступен — установите офлайн-пакет языка или переключите на «Облачный API».'}
                </span>
              ) : (
                <>
                  <span className="hint">
                    {config.locale === 'en'
                      ? 'Whisper-compatible API for the microphone button.'
                      : 'Whisper-совместимый API для кнопки микрофона.'}
                  </span>
                  <input
                    type="url"
                    value={config.voiceUrl}
                    placeholder="https://api.openai.com/v1"
                    onChange={(event) => updateConfig({ voiceUrl: event.target.value })}
                  />
                  <input
                    type="password"
                    value={config.voiceKey}
                    placeholder={config.locale === 'en' ? 'Speech API key' : 'Ключ API речи'}
                    autoComplete="off"
                    onChange={(event) => updateConfig({ voiceKey: event.target.value })}
                  />
                  <input
                    type="text"
                    value={config.voiceModel}
                    placeholder="whisper-1"
                    onChange={(event) => updateConfig({ voiceModel: event.target.value })}
                  />
                </>
              )}
              <select
                value={config.voiceLanguage}
                onChange={(event) => updateConfig({ voiceLanguage: event.target.value })}
              >
                <option value="auto">{config.locale === 'en' ? 'Auto language' : 'Авто'}</option>
                <option value="ru">Русский</option>
                <option value="en">English</option>
              </select>
            </div>
            <div className="field">
              <label>{config.locale === 'en' ? 'Read answers aloud' : 'Озвучивать ответы'}</label>
              <div className="sync-buttons">
                <button
                  type="button"
                  className={config.ttsEnabled ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ ttsEnabled: true })}
                >
                  {config.locale === 'en' ? 'On' : 'Включено'}
                </button>
                <button
                  type="button"
                  className={!config.ttsEnabled ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ ttsEnabled: false })}
                >
                  {config.locale === 'en' ? 'Off' : 'Выключено'}
                </button>
              </div>
              {config.ttsEnabled ? (
                <>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.1}
                    value={config.ttsRate}
                    onChange={(event) =>
                      updateConfig({ ttsRate: Number(event.target.value) || 1 })
                    }
                  />
                  <span className="hint">
                    {config.locale === 'en' ? 'Speed' : 'Скорость'}: {config.ttsRate.toFixed(1)}
                  </span>
                </>
              ) : null}
            </div>
            <div className="field">
              <label>{config.locale === 'en' ? 'Knowledge base' : 'База знаний'}</label>
              <div className="sync-buttons">
                <button
                  type="button"
                  className={config.knowledgeEnabled ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ knowledgeEnabled: true })}
                >
                  {config.locale === 'en' ? 'On' : 'Включена'}
                </button>
                <button
                  type="button"
                  className={!config.knowledgeEnabled ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ knowledgeEnabled: false })}
                >
                  {config.locale === 'en' ? 'Off' : 'Выключена'}
                </button>
              </div>
              <div className="sync-buttons">
                <button
                  type="button"
                  className="ghost"
                  disabled={knowledgeBusy}
                  onClick={() => knowledgeInputRef.current?.click()}
                >
                  {knowledgeBusy ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <Paperclip size={15} />
                  )}
                  {config.locale === 'en' ? 'Add files' : 'Добавить файлы'}
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={!knowledgeChunks}
                  onClick={() => {
                    void clearKnowledge().then(() => setKnowledgeChunks(0))
                  }}
                >
                  <Trash2 size={15} /> {config.locale === 'en' ? 'Clear' : 'Очистить'}
                </button>
              </div>
              <input
                ref={knowledgeInputRef}
                type="file"
                hidden
                multiple
                accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,.html,.xml,.yml,.yaml,.log,.ts,.tsx,.js,.jsx,.py,.java,.kt,.css,.sql"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  event.currentTarget.value = ''
                  if (!files.length) return
                  setKnowledgeBusy(true)
                  void addKnowledgeFiles(files)
                    .then((added) => {
                      setKnowledgeChunks((previous) => previous + added)
                      setStatus(
                        config.locale === 'en'
                          ? `Indexed ${added} fragments`
                          : `Проиндексировано фрагментов: ${added}`
                      )
                      window.setTimeout(() => setStatus(''), 2500)
                    })
                    .catch((issue) =>
                      setError(issue instanceof Error ? issue.message : String(issue))
                    )
                    .finally(() => setKnowledgeBusy(false))
                }}
              />
              <span className="hint">
                {config.locale === 'en'
                  ? `${knowledgeChunks} fragments indexed on this phone. Relevant excerpts are added to the answer.`
                  : `Фрагментов в индексе: ${knowledgeChunks}. Подходящие куски добавляются к ответу.`}
              </span>
            </div>
            <div className="field">
              <label>{config.locale === 'en' ? 'Web search' : 'Поиск в интернете'}</label>
              <div className="sync-buttons">
                <button
                  type="button"
                  className={config.searchEnabled ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ searchEnabled: true })}
                >
                  {config.locale === 'en' ? 'On' : 'Включён'}
                </button>
                <button
                  type="button"
                  className={!config.searchEnabled ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ searchEnabled: false })}
                >
                  {config.locale === 'en' ? 'Off' : 'Выключен'}
                </button>
              </div>
              <span className="hint">
                {config.locale === 'en'
                  ? 'DuckDuckGo without an API key. Results are added to the answer.'
                  : 'DuckDuckGo без API-ключа. Результаты добавляются к ответу.'}
              </span>
            </div>
            <div className="field">
              <label>{config.locale === 'en' ? 'Lock on launch' : 'Блокировка при запуске'}</label>
              <div className="sync-buttons">
                <button
                  type="button"
                  className={config.appLock ? 'primary compact' : 'ghost'}
                  onClick={() => {
                    void isAppLockAvailable().then((available) => {
                      if (!available) {
                        setError(
                          config.locale === 'en'
                            ? 'Set a PIN, pattern or biometrics on the phone first'
                            : 'Сначала установите PIN, графический ключ или биометрию на телефоне'
                        )
                        return
                      }
                      updateConfig({ appLock: true })
                    })
                  }}
                >
                  {config.locale === 'en' ? 'On' : 'Включена'}
                </button>
                <button
                  type="button"
                  className={!config.appLock ? 'primary compact' : 'ghost'}
                  onClick={() => updateConfig({ appLock: false })}
                >
                  {config.locale === 'en' ? 'Off' : 'Выключена'}
                </button>
              </div>
              <span className="hint">
                {config.locale === 'en'
                  ? 'Requires an existing device PIN, pattern or biometrics. Takes effect on the next launch.'
                  : 'Нужен установленный PIN, графический ключ или биометрия. Сработает при следующем запуске.'}
              </span>
            </div>
            {backgroundSyncSupported() ? (
              <div className="field">
                <label>
                  {config.locale === 'en'
                    ? 'Background synchronization'
                    : 'Синхронизация в фоне'}
                </label>
                <div className="sync-buttons">
                  <button
                    type="button"
                    className={config.backgroundSync ? 'primary compact' : 'ghost'}
                    onClick={() => updateConfig({ backgroundSync: true })}
                  >
                    {config.locale === 'en' ? 'On' : 'Включена'}
                  </button>
                  <button
                    type="button"
                    className={!config.backgroundSync ? 'primary compact' : 'ghost'}
                    onClick={() => updateConfig({ backgroundSync: false })}
                  >
                    {config.locale === 'en' ? 'Off' : 'Выключена'}
                  </button>
                </div>
                <span className="hint">
                  {config.locale === 'en'
                    ? 'Keeps the app process alive with a notification while MQTT sync is configured.'
                    : 'Держит процесс приложения живым с уведомлением, пока настроен MQTT.'}
                </span>
              </div>
            ) : null}
            <div className="field">
              <label>{config.locale === 'en' ? 'Usage (estimate)' : 'Расход (оценка)'}</label>
              <div className="usage-grid">
                <div>
                  <span>{config.locale === 'en' ? 'Chats' : 'Чатов'}</span>
                  <strong>{usage.chats}</strong>
                </div>
                <div>
                  <span>{config.locale === 'en' ? 'Messages' : 'Сообщений'}</span>
                  <strong>{usage.messages}</strong>
                </div>
                <div>
                  <span>{config.locale === 'en' ? 'Tokens' : 'Токены'}</span>
                  <strong>
                    {Math.round(usage.inputTokens / 1000)}k /{' '}
                    {Math.round(usage.outputTokens / 1000)}k
                  </strong>
                </div>
                <div>
                  <span>{config.locale === 'en' ? 'Approx. $' : 'Примерно $'}</span>
                  <strong>
                    {usage.cost < 0.01 ? '<0.01' : usage.cost.toFixed(2)}
                  </strong>
                </div>
              </div>
              <span className="hint">
                {config.locale === 'en'
                  ? 'Estimated with the current model. Exact tokens depend on the provider.'
                  : 'Оценка по текущей модели. Точные токены зависят от провайдера.'}
              </span>
            </div>
            <div className="settings-divider" />
                {config.token ? (
                  <div className="connected-card">
                    <Wifi size={20} />
                    <div>
                      <strong>{t.connected}</strong>
                      <span>{config.serverUrl.replace(/^https?:\/\//, '')}</span>
                    </div>
                    <button type="button" className="ghost" onClick={disconnect}>
                      {t.disconnect}
                    </button>
                  </div>
                ) : null}
                <div className="field">
                  <label>{t.serverUrl}</label>
                  <input
                    type="url"
                    value={config.serverUrl}
                    placeholder="http://192.168.1.10:47821"
                    onChange={(event) => updateConfig({ serverUrl: event.target.value })}
                  />
                </div>
                {!config.token ? (
                  <>
                    <div className="field">
                      <label>{t.pairingCode}</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={pairingCode}
                        placeholder="000000"
                        onChange={(event) => setPairingCode(event.target.value)}
                      />
                      <span className="hint">{t.connectHint}</span>
                    </div>
                    {pairingError ? <div className="error-line">{pairingError}</div> : null}
                    <button
                      type="button"
                      className="primary"
                      onClick={() => void connect()}
                      disabled={pairingBusy || !config.serverUrl.trim() || !pairingCode.trim()}
                    >
                      {pairingBusy ? <Loader2 size={17} className="spin" /> : <Link2 size={17} />}
                      {t.connect}
                    </button>
                  </>
                ) : null}
            </>
          </div>
        </section>
      ) : null}

      {screen === 'chats' ? (
        <section className="panel">
          <div className="panel-body chat-list">
            <div className="chat-filters">
              <button
                type="button"
                className={chatView === 'all' ? 'active' : ''}
                onClick={() => setChatView('all')}
              >
                {config.locale === 'en' ? 'Chats' : 'Чаты'}
              </button>
              <button
                type="button"
                className={chatView === 'archive' ? 'active' : ''}
                onClick={() => setChatView('archive')}
              >
                {config.locale === 'en' ? 'Archive' : 'Архив'}
              </button>
            </div>
            <div className="chat-search">
              <Search size={16} />
              <input
                value={chatQuery}
                onChange={(event) => setChatQuery(event.target.value)}
                placeholder={config.locale === 'en' ? 'Search chats…' : 'Поиск чатов…'}
              />
            </div>
            <button type="button" className="new-chat" onClick={() => void startNewChat()}>
              <MessageSquarePlus size={18} /> {t.newChat}
            </button>
            {visibleChats.length ? (
              visibleChats.map((chat) => (
                <div key={chat.id} className={`chat-item ${current?.id === chat.id ? 'active' : ''}`}>
                  <button type="button" onClick={() => void selectChat(chat.id)}>
                    <span>
                      {chat.pinned ? <Pin size={12} className="pin-mark" /> : null}
                      {chat.title || t.newChat}
                    </span>
                    <small>
                      {searchSnippets[chat.id]
                        ? searchSnippets[chat.id]
                        : new Date(chat.updatedAt).toLocaleDateString(
                            config.locale === 'en' ? 'en-US' : 'ru-RU'
                          )}
                    </small>
                  </button>
                  {!useCompanion ? (
                    <>
                      <button
                        type="button"
                        className="chat-delete"
                        onClick={() => togglePin(chat.id)}
                        title={config.locale === 'en' ? 'Pin' : 'Закрепить'}
                      >
                        <Pin size={15} />
                      </button>
                      <button
                        type="button"
                        className="chat-delete"
                        onClick={() =>
                          setRenaming({
                            id: chat.id,
                            title: chat.title,
                            folder: chat.folder ?? '',
                            tags: (chat.tags ?? []).join(', '),
                            archived: Boolean(chat.archived)
                          })
                        }
                        title={config.locale === 'en' ? 'Rename' : 'Переименовать'}
                      >
                        <Pencil size={15} />
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    className="chat-delete"
                    onClick={() => void removeChat(chat.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))
            ) : (
              <div className="no-chats">
                {chatQuery
                  ? config.locale === 'en'
                    ? 'Nothing found'
                    : 'Ничего не найдено'
                  : t.noChats}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {screen === 'files' ? <DownloadsScreen locale={config.locale} /> : null}

      {config.mode === 'companion' && !config.token && screen === 'chat' ? (
        <div className="connect-banner">
          <Plug size={16} />
          <button type="button" onClick={() => setScreen('settings')}>
            {t.connect}
          </button>
        </div>
      ) : null}

      <nav className="bottom-nav" aria-label={config.locale === 'en' ? 'Main navigation' : 'Навигация'}>
        <button
          type="button"
          className={screen === 'chat' ? 'active' : ''}
          onClick={() => setScreen('chat')}
        >
          <span className="bottom-nav-icon">
            <MessageCircle size={22} />
          </span>
          <span>{config.locale === 'en' ? 'Chat' : 'Чат'}</span>
        </button>
        <button
          type="button"
          className={screen === 'chats' ? 'active' : ''}
          onClick={() => setScreen('chats')}
        >
          <span className="bottom-nav-icon">
            <History size={22} />
          </span>
          <span>{t.chats}</span>
        </button>
        <button
          type="button"
          className={screen === 'files' ? 'active' : ''}
          onClick={() => setScreen('files')}
        >
          <span className="bottom-nav-icon">
            <FolderOpen size={22} />
          </span>
          <span>{config.locale === 'en' ? 'Files' : 'Файлы'}</span>
        </button>
        <button
          type="button"
          className={screen === 'settings' ? 'active' : ''}
          onClick={() => setScreen('settings')}
        >
          <span className="bottom-nav-icon">
            <Settings size={22} />
          </span>
          <span>{t.settings}</span>
        </button>
      </nav>

      {moreOpen ? (
        <div className="sheet-backdrop" role="presentation" onClick={() => setMoreOpen(false)}>
          <div
            className="model-sheet more-sheet"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-grip" />
            <button
              type="button"
              className="more-row"
              onClick={() => {
                setMoreOpen(false)
                setExportOpen(true)
              }}
            >
              <Download size={18} />
              <span>{config.locale === 'en' ? 'Export chat' : 'Экспорт чата'}</span>
            </button>
            <button
              type="button"
              className="more-row"
              onClick={() => {
                setMoreOpen(false)
                setMeetingOpen(true)
              }}
            >
              <AudioLines size={18} />
              <span>{config.locale === 'en' ? 'Meeting recording' : 'Запись встречи'}</span>
            </button>
            <button
              type="button"
              className="more-row"
              onClick={() => {
                setMoreOpen(false)
                openModelSheet()
              }}
            >
              <SlidersHorizontal size={18} />
              <span>{config.locale === 'en' ? 'Switch model' : 'Сменить модель'}</span>
            </button>
            <button
              type="button"
              className="more-row"
              onClick={() => {
                setMoreOpen(false)
                setScreen('settings')
              }}
            >
              <Settings size={18} />
              <span>{t.settings}</span>
            </button>
          </div>
        </div>
      ) : null}

      {modelSheet ? (
        <div className="sheet-backdrop" role="presentation" onClick={() => setModelSheet(false)}>
          <div
            className="model-sheet"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-grip" />
            <div className="sheet-head">
              <strong>{config.locale === 'en' ? 'Model' : 'Модель'}</strong>
              <span className="sheet-current">
                {config.model} · {Math.round(contextLimit / 1000)}k
              </span>
              <button
                type="button"
                className="icon-button"
                onClick={() => setModelSheet(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="sheet-search">
              <Search size={16} />
              <input
                value={modelQuery}
                onChange={(event) => setModelQuery(event.target.value)}
                placeholder={
                  config.locale === 'en' ? 'Search models…' : 'Поиск модели…'
                }
              />
            </div>
            <div className="provider-chips">
              {PRESETS.filter((item) => item.id !== 'custom').map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`chip ${pickerPreset === item.id ? 'active' : ''}`}
                  onClick={() => setPickerPreset(item.id)}
                >
                  {item.name}
                </button>
              ))}
            </div>
            <div className="model-scroll">
              {!modelFilter && pickerRecent.length ? (
                <>
                  <div className="sheet-label">
                    {config.locale === 'en' ? 'Recent' : 'Недавние'}
                  </div>
                  {pickerRecent.map((item) => (
                    <button
                      key={`${item.presetId}:${item.model}`}
                      type="button"
                      className="model-row"
                      onClick={() => applyModel(item.presetId, item.model)}
                    >
                      <span className="model-name">{item.model}</span>
                      <span className="model-meta">
                        {presetById(item.presetId).name} ·{' '}
                        {Math.round(guessContextWindow(item.model) / 1000)}k
                      </span>
                    </button>
                  ))}
                </>
              ) : null}
              <div className="sheet-label">
                {modelFilter
                  ? config.locale === 'en'
                    ? 'Search results'
                    : 'Результаты поиска'
                  : picker.name}
              </div>
              {visibleModels.map((item) => (
                <button
                  key={`${item.presetId}:${item.model}`}
                  type="button"
                  className={`model-row ${
                    config.presetId === item.presetId && config.model === item.model
                      ? 'active'
                      : ''
                  }`}
                  onClick={() => applyModel(item.presetId, item.model)}
                >
                  <span className="model-name">{item.model}</span>
                  <span className="model-meta">
                    {item.provider} · {Math.round(guessContextWindow(item.model) / 1000)}k
                  </span>
                  {config.presetId === item.presetId && config.model === item.model ? (
                    <Check size={16} />
                  ) : null}
                </button>
              ))}
              {!visibleModels.length ? (
                <div className="sheet-empty">
                  {config.locale === 'en'
                    ? 'No models in the catalog. Type one below.'
                    : 'В каталоге нет моделей. Впишите свою ниже.'}
                </div>
              ) : null}
              <div className="custom-model">
                <input
                  value={customModel}
                  onChange={(event) => setCustomModel(event.target.value)}
                  placeholder={
                    config.locale === 'en' ? 'Custom model id' : 'Своя модель'
                  }
                />
                <button
                  type="button"
                  className="primary compact"
                  disabled={!customModel.trim()}
                  onClick={() => applyModel(pickerPreset, customModel.trim())}
                >
                  {config.locale === 'en' ? 'Use' : 'Выбрать'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {syncChoice?.open ? (
        <div className="sheet-backdrop">
          <div className="model-sheet sync-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-grip" />
            <div className="sheet-head">
              <strong>
                {config.locale === 'en'
                  ? 'Devices found each other'
                  : 'Устройства нашли друг друга'}
              </strong>
            </div>
            <p className="sync-lead">
              {config.locale === 'en'
                ? 'Choose which device to take chats and settings from. All devices will sync and this window will close.'
                : 'Выберите, с какого устройства взять чаты и настройки. Все устройства синхронизируются, а это окно исчезнет.'}
            </p>
            <div className="sync-list">
              {syncChoice.devices.map((device) => (
                <button
                  key={device.id}
                  type="button"
                  className="sync-item"
                  onClick={() => {
                    setSyncChoice(null)
                    void mqttRef.current?.choose(device.id)
                  }}
                >
                  <span className="sync-item-main">
                    <strong>{device.name}</strong>
                    <span>
                      {device.platform}
                      {device.id === config.mqttDeviceId
                        ? config.locale === 'en'
                          ? ' · this device'
                          : ' · это устройство'
                        : ''}
                    </span>
                  </span>
                  <span className="sync-item-time">
                    {device.snapshotUpdatedAt
                      ? new Date(device.snapshotUpdatedAt).toLocaleString(
                          config.locale === 'en' ? 'en-US' : 'ru-RU'
                        )
                      : '—'}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setSyncChoice(null)
                void mqttRef.current?.choose('merge')
              }}
            >
              {config.locale === 'en' ? 'Merge all chats' : 'Объединить все чаты'}
            </button>
          </div>
        </div>
      ) : null}

      {exportOpen ? (
        <div className="sheet-backdrop" onClick={() => setExportOpen(false)}>
          <div className="model-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-grip" />
            <div className="sheet-head">
              <strong>{config.locale === 'en' ? 'Export chat' : 'Экспорт чата'}</strong>
            </div>
            <div className="sync-buttons">
              <button
                type="button"
                className={exportAction === 'share' ? 'primary compact' : 'ghost'}
                onClick={() => setExportAction('share')}
              >
                {config.locale === 'en' ? 'Share' : 'Поделиться'}
              </button>
              <button
                type="button"
                className={exportAction === 'save' ? 'primary compact' : 'ghost'}
                onClick={() => setExportAction('save')}
              >
                {config.locale === 'en' ? 'Save to Downloads' : 'Сохранить в Загрузки'}
              </button>
            </div>
            <div className="model-scroll">
              <button type="button" className="model-row" onClick={() => void exportChat('docx')}>
                <FileText size={18} />
                <span className="model-name">Word (.docx)</span>
              </button>
              <button type="button" className="model-row" onClick={() => void exportChat('xlsx')}>
                <FileSpreadsheet size={18} />
                <span className="model-name">Excel (.xlsx)</span>
              </button>
              <button type="button" className="model-row" onClick={() => void exportChat('pdf')}>
                <FileText size={18} />
                <span className="model-name">PDF</span>
              </button>
              <button type="button" className="model-row" onClick={() => void exportChat('txt')}>
                <FileText size={18} />
                <span className="model-name">Text (.txt)</span>
              </button>
            </div>
            <div className="settings-divider" />
            <label className="doc-prompt-label">
              {config.locale === 'en'
                ? 'Create a document from a prompt'
                : 'Создать документ по запросу'}
            </label>
            <textarea
              className="doc-prompt"
              rows={3}
              value={docPrompt}
              placeholder={
                config.locale === 'en'
                  ? 'For example: a one-page project plan with milestones'
                  : 'Например: план проекта на одну страницу с этапами'
              }
              onChange={(event) => setDocPrompt(event.target.value)}
            />
            <div className="sync-buttons">
              {(['docx', 'xlsx', 'pptx', 'pdf'] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  className={docFormat === format ? 'primary compact' : 'ghost'}
                  onClick={() => setDocFormat(format)}
                >
                  {format === 'docx'
                    ? 'Word'
                    : format === 'xlsx'
                      ? 'Excel'
                      : format === 'pptx'
                        ? 'PowerPoint'
                        : 'PDF'}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="primary"
              disabled={!docPrompt.trim() || docBusy}
              onClick={() => void generateDocument()}
            >
              {docBusy ? <Loader2 size={16} className="spin" /> : null}
              {config.locale === 'en' ? 'Generate document' : 'Создать документ'}
            </button>
          </div>
        </div>
      ) : null}

      {meetingOpen ? (
        <div className="sheet-backdrop" onClick={() => setMeetingOpen(false)}>
          <div className="model-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-grip" />
            <div className="sheet-head">
              <strong>{config.locale === 'en' ? 'Meeting recording' : 'Запись встречи'}</strong>
              <button
                type="button"
                className="icon-button"
                onClick={() => setMeetingOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="meeting-timer">
              {Math.floor(meetingSeconds / 60)
                .toString()
                .padStart(2, '0')}
              :{(meetingSeconds % 60).toString().padStart(2, '0')}
            </div>
            <div className="sync-buttons">
              {meetingRecording ? (
                <button type="button" className="primary" onClick={() => void stopMeeting()}>
                  {config.locale === 'en' ? 'Stop and transcribe' : 'Остановить и расшифровать'}
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  disabled={meetingBusy}
                  onClick={() => void startMeeting()}
                >
                  {meetingBusy ? <Loader2 size={16} className="spin" /> : null}
                  {config.locale === 'en' ? 'Start recording' : 'Начать запись'}
                </button>
              )}
            </div>
            {meetingStatus ? <span className="hint">{meetingStatus}</span> : null}
            {meetingNotes ? (
              <>
                <textarea
                  className="meeting-notes"
                  rows={8}
                  value={meetingNotes}
                  onChange={(event) => setMeetingNotes(event.target.value)}
                />
                <div className="sync-buttons">
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => void saveMeetingNotes('share')}
                  >
                    {config.locale === 'en' ? 'Share .md' : 'Поделиться .md'}
                  </button>
                  <button
                    type="button"
                    className="primary compact"
                    onClick={() => void saveMeetingNotes('save')}
                  >
                    {config.locale === 'en' ? 'Save' : 'Сохранить'}
                  </button>
                </div>
              </>
            ) : null}
            <span className="hint">
              {config.locale === 'en'
                ? 'Only the microphone is recorded. Audio is not kept after transcription.'
                : 'Записывается микрофон. Аудио не сохраняется после расшифровки.'}
            </span>
          </div>
        </div>
      ) : null}

      {templatesOpen ? (
        <div className="sheet-backdrop" onClick={() => setTemplatesOpen(false)}>
          <div className="model-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-grip" />
            <div className="sheet-head">
              <strong>{config.locale === 'en' ? 'Templates' : 'Шаблоны'}</strong>
            </div>
            <div className="model-scroll">
              {TEMPLATES.map((template) => (
                <button
                  key={template.title}
                  type="button"
                  className="model-row"
                  onClick={() => {
                    const value = config.locale === 'en' ? template.en : template.ru
                    setText(value)
                    setTemplatesOpen(false)
                    setScreen('chat')
                    window.setTimeout(() => textareaRef.current?.focus(), 100)
                  }}
                >
                  <span className="model-name">
                    {config.locale === 'en' ? template.en : template.ru}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {renaming ? (
        <div className="sheet-backdrop" onClick={() => setRenaming(null)}>
          <div className="model-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-grip" />
            <div className="sheet-head">
              <strong>{config.locale === 'en' ? 'Chat properties' : 'Свойства чата'}</strong>
            </div>
            <input
              className="rename-input"
              autoFocus
              value={renaming.title}
              placeholder={config.locale === 'en' ? 'Title' : 'Название'}
              onChange={(event) =>
                setRenaming((previous) =>
                  previous ? { ...previous, title: event.target.value } : previous
                )
              }
            />
            <input
              className="rename-input"
              value={renaming.folder}
              placeholder={config.locale === 'en' ? 'Folder' : 'Папка'}
              onChange={(event) =>
                setRenaming((previous) =>
                  previous ? { ...previous, folder: event.target.value } : previous
                )
              }
            />
            <input
              className="rename-input"
              value={renaming.tags}
              placeholder={config.locale === 'en' ? 'Tags, comma separated' : 'Теги через запятую'}
              onChange={(event) =>
                setRenaming((previous) =>
                  previous ? { ...previous, tags: event.target.value } : previous
                )
              }
            />
            <label className="chat-meta-check">
              <input
                type="checkbox"
                checked={renaming.archived}
                onChange={(event) =>
                  setRenaming((previous) =>
                    previous ? { ...previous, archived: event.target.checked } : previous
                  )
                }
              />
              {config.locale === 'en' ? 'Archived' : 'В архиве'}
            </label>
            <div className="sync-buttons">
              <button type="button" className="ghost" onClick={() => setRenaming(null)}>
                {config.locale === 'en' ? 'Cancel' : 'Отмена'}
              </button>
              <button
                type="button"
                className="primary compact"
                disabled={!renaming.title.trim()}
                onClick={() => {
                  saveChatMeta(renaming.id, {
                    title: renaming.title,
                    folder: renaming.folder,
                    tags: renaming.tags
                      .split(',')
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                    archived: renaming.archived
                  })
                  setRenaming(null)
                }}
              >
                {config.locale === 'en' ? 'Save' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmRequest ? (
        <div className="sheet-backdrop" role="presentation">
          <div className="model-sheet sync-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-head">
              <strong>{confirmRequest.title}</strong>
            </div>
            <p className="sync-lead">{confirmRequest.detail}</p>
            <div className="sync-buttons">
              <button type="button" className="ghost" onClick={() => answerConfirm(false)}>
                {config.locale === 'en' ? 'Deny' : 'Запретить'}
              </button>
              <button type="button" className="primary compact" onClick={() => answerConfirm(true)}>
                {config.locale === 'en' ? 'Allow' : 'Разрешить'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
