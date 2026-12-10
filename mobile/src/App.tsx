import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ChevronLeft,
  Link2,
  Loader2,
  MessageSquarePlus,
  Plug,
  Settings,
  Square,
  Trash2,
  Wifi
} from 'lucide-react'
import {
  type ChatMessage,
  type Config,
  type Conversation,
  type ConversationMeta,
  PRESETS,
  createCompanionConversation,
  deleteCompanionConversation,
  getCompanionConversation,
  guessContextWindow,
  listCompanionConversations,
  loadConfig,
  loadLocalConversations,
  pairCompanion,
  presetById,
  saveConfig,
  saveLocalConversations,
  sendStandaloneStream,
  streamCompanionChat
} from './api'
import { authenticate, syncCloud } from './sync'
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

export default function App(): React.JSX.Element {
  const [config, setConfig] = useState<Config>(() => loadConfig('en'))
  const t = T[config.locale]
  const [screen, setScreen] = useState<Screen>('chat')
  const [localChats, setLocalChats] = useState<Conversation[]>(() => loadLocalConversations())
  const [companionChats, setCompanionChats] = useState<ConversationMeta[]>([])
  const [current, setCurrent] = useState<Conversation | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [context, setContext] = useState<{ used: number; limit: number } | null>(null)
  const [pairingCode, setPairingCode] = useState('')
  const [pairingBusy, setPairingBusy] = useState(false)
  const [pairingError, setPairingError] = useState('')
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')
  const [syncError, setSyncError] = useState('')
  const [settingsSaved, setSettingsSaved] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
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

  const refreshCompanionChats = useCallback(
    async (target: Config = config) => {
      if (target.mode !== 'companion' || !target.token) return
      try {
        const list = await listCompanionConversations(target)
        setCompanionChats(list)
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
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [current?.messages, status])

  const messages = current?.messages ?? []
  const chats = useMemo(() => {
    if (config.mode === 'companion') return companionChats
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
    if (config.mode === 'companion') {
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
    if (config.mode === 'companion') {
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
    if (config.mode === 'companion') {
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

  const send = async (): Promise<void> => {
    const value = text.trim()
    if (!value || sending) return
    const base = current ?? newConversation()
    const userMessage: ChatMessage = {
      id: makeId(),
      role: 'user',
      content: value,
      createdAt: Date.now()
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
      if (config.mode === 'companion') {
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
        await sendStandaloneStream(
          config,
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
      if (config.mode === 'standalone') {
        setCurrent((previous) => {
          if (previous) persistLocal(previous)
          return previous
        })
      }
    }
  }

  const stop = (): void => {
    abortRef.current?.abort()
    if (config.mode === 'companion' && current?.id) {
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

  const authSync = async (action: 'login' | 'register'): Promise<void> => {
    setSyncBusy(true)
    setSyncError('')
    setSyncMessage('')
    try {
      const patch = await authenticate(config, action)
      updateConfig(patch)
      setSyncMessage(
        action === 'register'
          ? 'Аккаунт создан. Теперь нажмите «Синхронизировать».'
          : 'Вход выполнен. Теперь нажмите «Синхронизировать».'
      )
    } catch (issue) {
      setSyncError(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setSyncBusy(false)
    }
  }

  const runCloudSync = async (): Promise<void> => {
    setSyncBusy(true)
    setSyncError('')
    setSyncMessage('')
    try {
      const result = await syncCloud(config, localChats)
      setLocalChats(result.conversations)
      saveLocalConversations(result.conversations)
      updateConfig({
        syncToken: result.token,
        syncKdfSalt: result.kdfSalt,
        syncLastVersion: result.lastVersion
      })
      setCurrent((previous) => {
        if (!previous) return previous
        return result.conversations.find((chat) => chat.id === previous.id) ?? previous
      })
      setSyncMessage(result.message)
    } catch (issue) {
      setSyncError(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setSyncBusy(false)
    }
  }

  useEffect(() => {
    if (!config.syncToken || !config.syncKdfSalt || !config.syncPassword) return
    const timer = window.setTimeout(() => {
      void runCloudSync()
    }, 4000)
    return () => window.clearTimeout(timer)
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const preset = presetById(config.presetId)
  const contextLimit = guessContextWindow(config.model)

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="logo">A</div>
          <div>
            <div className="brand-name">Assistant</div>
            <div className="brand-sub">
              {config.mode === 'companion' ? (
                <>
                  <Wifi size={11} /> {t.companion}
                </>
              ) : (
                config.model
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

      {screen === 'chat' ? (
        <>
          <main className="messages">
            {!messages.length ? (
              <div className="empty">
                <div className="empty-logo">A</div>
                <h1>{t.emptyTitle}</h1>
                <p>{t.emptyHint}</p>
                {config.mode === 'standalone' ? (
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
                      <div className="plain">{message.content}</div>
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
            <div className="composer-row">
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
                  disabled={!text.trim()}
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
              <label>{t.mode}</label>
              <div className="segmented">
                <button
                  type="button"
                  className={config.mode === 'standalone' ? 'active' : ''}
                  onClick={() => updateConfig({ mode: 'standalone' })}
                >
                  {t.standalone}
                </button>
                <button
                  type="button"
                  className={config.mode === 'companion' ? 'active' : ''}
                  onClick={() => updateConfig({ mode: 'companion' })}
                >
                  {t.companion}
                </button>
              </div>
            </div>

            <div className="field">
              <label>Синхронизация</label>
              <input
                type="url"
                value={config.syncServerUrl}
                placeholder="https://sync.example.com"
                onChange={(event) => updateConfig({ syncServerUrl: event.target.value })}
              />
              <input
                type="email"
                value={config.syncEmail}
                placeholder="Email"
                autoComplete="username"
                onChange={(event) => updateConfig({ syncEmail: event.target.value })}
              />
              <input
                type="password"
                value={config.syncPassword}
                placeholder="Пароль"
                autoComplete="current-password"
                onChange={(event) => updateConfig({ syncPassword: event.target.value })}
              />
              <span className="hint">
                Один аккаунт на всех устройствах. Пароль также шифрует чаты; сервер не видит их содержимое.
              </span>
              {syncMessage ? <span className="hint">{syncMessage}</span> : null}
              {syncError ? <div className="error-line">{syncError}</div> : null}
              <div className="sync-buttons">
                <button
                  type="button"
                  className="ghost"
                  disabled={syncBusy}
                  onClick={() => void authSync('login')}
                >
                  Войти
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={syncBusy}
                  onClick={() => void authSync('register')}
                >
                  Создать
                </button>
                <button
                  type="button"
                  className="primary compact"
                  disabled={syncBusy}
                  onClick={() => void runCloudSync()}
                >
                  {syncBusy ? '…' : 'Синхронизировать'}
                </button>
              </div>
            </div>

            {config.mode === 'standalone' ? (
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
                        model: next.models[0] ?? config.model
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
                    {preset.models.map((model) => (
                      <option key={model} value={model} />
                    ))}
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
              </>
            ) : (
              <>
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
            )}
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
    </div>
  )
}
