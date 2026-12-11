import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  Download,
  Link2,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Plug,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Trash2,
  Wifi,
  X
} from 'lucide-react'
import {
  type ChatAttachment,
  type ChatMessage,
  type Config,
  type ImageAttachment,
  type TextAttachment,
  type Conversation,
  type ConversationMeta,
  PRESETS,
  companionAlive,
  createCompanionConversation,
  deleteCompanionConversation,
  getCompanionConversation,
  guessContextWindow,
  listCompanionConversations,
  listProviderModels,
  loadConfig,
  loadLocalConversations,
  pairCompanion,
  presetById,
  saveConfig,
  saveLocalConversations,
  sendStandaloneStream,
  streamCompanionChat
} from './api'
import { insultBlockMessage, isInsult } from './moderation'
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

type Screen = 'chat' | 'settings' | 'chats'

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
    pinned: false
  }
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
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [updateProgress, setUpdateProgress] = useState<number | null>(null)
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateMessage, setUpdateMessage] = useState('')
  const [appVersion, setAppVersion] = useState('—')
  const [serverOnline, setServerOnline] = useState(false)
  const [modelSheet, setModelSheet] = useState(false)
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

  const openModelSheet = useCallback((): void => {
    setPickerPreset(config.presetId)
    setModelQuery('')
    setCustomModel('')
    setModelSheet(true)
  }, [config.presetId])

  const applyModel = useCallback(
    (presetId: string, model: string): void => {
      const target = presetById(presetId)
      updateConfig({
        presetId: target.id,
        baseUrl: target.baseUrl,
        model,
        ...(target.id === 'qwen-oauth'
          ? config.oauthRefreshToken
            ? {}
            : { apiKey: '', oauthExpiresAt: undefined }
          : { oauthRefreshToken: undefined, oauthExpiresAt: undefined })
      })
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
    [config, updateConfig]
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

  const cancelQwenSignIn = useCallback((): void => {
    qwenAbortRef.current?.abort()
    setQwenBusy(false)
    setQwenDevice(null)
    setQwenMessage('Вход отменён')
  }, [])

  useEffect(() => () => qwenAbortRef.current?.abort(), [])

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
  const blockedUntil =
    current?.blockedUntil && current.blockedUntil > Date.now()
      ? current.blockedUntil
      : null
  const chats = useMemo(() => {
    if (useCompanion) return companionChats
    return localChats
      .filter((chat) => chat.messages.length)
      .map(toMeta)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [config.mode, companionChats, localChats])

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
    setLocalChats((previous) => {
      const next = previous.filter((chat) => chat.id !== id)
      saveLocalConversations(next)
      return next
    })
    if (current?.id === id) setCurrent(newConversation())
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

    try {
      if (useCompanion) {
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
            } else if (event.type === 'status' && event.text) {
              setStatus(event.text)
            } else if (event.type === 'context') {
              setContext({
                used: Number(event.usedTokens ?? 0),
                limit: Number(event.limitTokens ?? 0)
              })
            } else if (event.type === 'tool-start' && event.call?.label) {
              setStatus(String(event.call.label))
            } else if (event.type === 'done') {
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
              setCurrent((previous) =>
                previous ? { ...previous, blockedUntil: event.until } : previous
              )
            } else if (event.type === 'aborted') {
              setStatus('')
            } else if (event.type === 'error' && event.message) {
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
        await sendStandaloneStream(
          sendConfig,
          [...base.messages, userMessage],
          (delta) => {
            answer += delta
            setStatus('')
            updateAssistant({ content: answer })
          },
          abortRef.current.signal
        )
        const saved: Conversation = {
          ...withMessages,
          updatedAt: Date.now(),
          messages: withMessages.messages.map((message) =>
            message.id === assistantId ? { ...message, content: answer } : message
          )
        }
        persistLocal(saved)
        void mqttRef.current?.publish(true)
      }
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : String(issue)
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
        setLocalChats(conversations)
        saveLocalConversations(conversations)
        setCurrent((previous) =>
          previous
            ? conversations.find((chat) => chat.id === previous.id) ?? previous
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
      <header className="topbar">
        <div className="brand">
          <div className="logo">A</div>
          <div>
            <div className="brand-name">Assistant</div>
            <div className="brand-sub">
              {useCompanion ? (
                <>
                  <Wifi size={11} /> {t.companion}
                </>
              ) : (
                <button type="button" className="model-trigger" onClick={openModelSheet}>
                  <span>{config.model}</span>
                  <ChevronDown size={13} />
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="topbar-actions">
          <button type="button" className="icon-button" onClick={() => setScreen('chats')}>
            <MessageSquarePlus size={21} />
          </button>
          <button type="button" className="icon-button" onClick={() => setScreen('settings')}>
            <Settings size={21} />
          </button>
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
                <button type="button" className="ghost model-switch" onClick={openModelSheet}>
                  <SlidersHorizontal size={14} />
                  {config.locale === 'en' ? 'Switch model' : 'Сменить модель'}
                </button>
              </div>
            ) : (
              messages.map((message) => (
                <div key={message.id} className={`bubble-row ${message.role}`}>
                  <div className={`bubble ${message.role} ${message.error ? 'error' : ''}`}>
                    {message.role === 'assistant' ? (
                      message.content ? (
                        <div
                          className="markdown"
                          dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }}
                        />
                      ) : (
                        <div className="typing">
                          <span />
                          <span />
                          <span />
                        </div>
                      )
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
            {status ? <div className="status-line">{status}</div> : null}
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
                accept="image/*,.txt,.md,.markdown,.csv,.json,.html,.xml,.yml,.yaml,.log,.ini,.ts,.tsx,.js,.jsx,.py,.java,.kt,.css,.sql"
                onChange={(event) => {
                  void addFiles(event.target.files)
                  event.currentTarget.value = ''
                }}
              />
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
          <div className="panel-header">
            <button type="button" className="icon-button" onClick={() => setScreen('chat')}>
              <ChevronLeft size={24} />
            </button>
            <h2>{t.settings}</h2>
            <span className={`saved ${settingsSaved ? 'visible' : ''}`}>
              <Check size={14} /> {t.saved}
            </span>
          </div>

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
            <div className="settings-divider" />

            <>
                <div className="field">
                  <label>{t.provider}</label>
                  <select
                    value={config.presetId}
                    onChange={(event) => {
                      const next = presetById(event.target.value)
                      updateConfig({
                        presetId: next.id,
                        baseUrl: next.baseUrl,
                        model: next.models[0] ?? config.model,
                        ...(next.id === 'qwen-oauth'
                          ? config.oauthRefreshToken
                            ? {}
                            : { apiKey: '', oauthExpiresAt: undefined }
                          : { oauthRefreshToken: undefined, oauthExpiresAt: undefined })
                      })
                    }}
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
          <div className="panel-header">
            <button type="button" className="icon-button" onClick={() => setScreen('chat')}>
              <ChevronLeft size={24} />
            </button>
            <h2>{t.chats}</h2>
            <button type="button" className="icon-button" onClick={() => void startNewChat()}>
              <MessageSquarePlus size={22} />
            </button>
          </div>
          <div className="panel-body chat-list">
            <button type="button" className="new-chat" onClick={() => void startNewChat()}>
              <MessageSquarePlus size={18} /> {t.newChat}
            </button>
            {chats.length ? (
              chats.map((chat) => (
                <div key={chat.id} className={`chat-item ${current?.id === chat.id ? 'active' : ''}`}>
                  <button type="button" onClick={() => void selectChat(chat.id)}>
                    <span>{chat.title || t.newChat}</span>
                    <small>
                      {new Date(chat.updatedAt).toLocaleDateString(
                        config.locale === 'en' ? 'en-US' : 'ru-RU'
                      )}
                    </small>
                  </button>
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
              <div className="no-chats">{t.noChats}</div>
            )}
          </div>
        </section>
      ) : null}

      {config.mode === 'companion' && !config.token && screen === 'chat' ? (
        <div className="connect-banner">
          <Plug size={16} />
          <button type="button" onClick={() => setScreen('settings')}>
            {t.connect}
          </button>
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
    </div>
  )
}
