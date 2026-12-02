import { useCallback, useEffect, useRef, useState } from 'react'
import { PanelLeft, Settings as SettingsIcon, Sparkles, UploadCloud } from 'lucide-react'
import type {
  AgentEventEnvelope,
  AppSettings,
  AttachmentRef,
  ChatMessage,
  Conversation,
  ConversationMeta,
  McpServerStatus,
  SendMessagePayload,
  ToolCallView,
  UiSettings,
  UpdateStatus
} from '../../shared/types'
import { Composer } from './components/Composer'
import { EmptyState } from './components/EmptyState'
import { Logo } from './components/Logo'
import { MessageBubble } from './components/MessageBubble'
import { Onboarding } from './components/Onboarding'
import { SettingsModal } from './components/SettingsModal'
import { Sidebar } from './components/Sidebar'
import { Toast, type ToastKind } from './components/Toast'
import { UpdateBanner } from './components/UpdateBanner'
import { errorText } from './utils'

interface StreamState {
  text: string
  reasoning: string
  toolCalls: ToolCallView[]
  status: string
  startedAt: number
}

function applyUi(ui: UiSettings): void {
  document.documentElement.dataset.theme = ui.theme
  document.documentElement.dataset.font = ui.fontSize
}

export default function App(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [conversations, setConversations] = useState<ConversationMeta[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streams, setStreams] = useState<Record<string, StreamState>>({})
  const [attachments, setAttachments] = useState<AttachmentRef[]>([])
  const [draft, setDraft] = useState('')
  const [mcpStatuses, setMcpStatuses] = useState<McpServerStatus[]>([])
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [dismissedUpdate, setDismissedUpdate] = useState<string | null>(null)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [toast, setToast] = useState<{ message: string; kind: ToastKind } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(true)
  const [sessionError, setSessionError] = useState('')

  const currentIdRef = useRef<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    currentIdRef.current = currentId
  }, [currentId])

  const notify = useCallback((message: string, kind: ToastKind = 'info') => {
    setToast({ message, kind })
  }, [])

  const refreshList = useCallback(async () => {
    try {
      setConversations(await window.api.listConversations())
    } catch {
      // тихо: список обновится при следующем действии
    }
  }, [])

  const loadConversation = useCallback(async (id: string) => {
    try {
      const conversation: Conversation | null = await window.api.getConversation(id)
      if (currentIdRef.current === id) {
        setMessages(conversation?.messages ?? [])
      }
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }, [notify])

  const handleAgentEvent = useCallback(
    ({ conversationId, event }: AgentEventEnvelope) => {
      switch (event.type) {
        case 'start':
          setStreams((prev) => ({
            ...prev,
            [conversationId]: {
              text: '',
              reasoning: '',
              toolCalls: [],
              status: 'Думаю…',
              startedAt: Date.now()
            }
          }))
          break
        case 'status':
          setStreams((prev) =>
            prev[conversationId]
              ? { ...prev, [conversationId]: { ...prev[conversationId], status: event.text } }
              : prev
          )
          break
        case 'text-delta':
          setStreams((prev) =>
            prev[conversationId]
              ? {
                  ...prev,
                  [conversationId]: {
                    ...prev[conversationId],
                    text: prev[conversationId].text + event.text
                  }
                }
              : prev
          )
          break
        case 'reasoning-delta':
          setStreams((prev) =>
            prev[conversationId]
              ? {
                  ...prev,
                  [conversationId]: {
                    ...prev[conversationId],
                    reasoning: prev[conversationId].reasoning + event.text
                  }
                }
              : prev
          )
          break
        case 'tool-start':
          setStreams((prev) =>
            prev[conversationId]
              ? {
                  ...prev,
                  [conversationId]: {
                    ...prev[conversationId],
                    toolCalls: [...prev[conversationId].toolCalls, event.call]
                  }
                }
              : prev
          )
          break
        case 'tool-end':
          setStreams((prev) =>
            prev[conversationId]
              ? {
                  ...prev,
                  [conversationId]: {
                    ...prev[conversationId],
                    toolCalls: prev[conversationId].toolCalls.map((call) =>
                      call.id === event.call.id ? event.call : call
                    )
                  }
                }
              : prev
          )
          break
        case 'done':
          setStreams((prev) => {
            const next = { ...prev }
            delete next[conversationId]
            return next
          })
          setConversations((prev) => {
            const rest = prev.filter((item) => item.id !== event.conversation.id)
            return [event.conversation, ...rest].sort((a, b) => b.updatedAt - a.updatedAt)
          })
          if (currentIdRef.current === conversationId) {
            void loadConversation(conversationId)
          }
          break
        case 'aborted':
          setStreams((prev) => {
            const next = { ...prev }
            delete next[conversationId]
            return next
          })
          notify('Остановлено', 'info')
          if (currentIdRef.current === conversationId) {
            void loadConversation(conversationId)
            void refreshList()
          }
          break
        case 'error':
          notify(event.message, 'error')
          break
        default:
          break
      }

      if (event.type === 'done' || event.type === 'aborted') {
        void refreshList()
      }
    },
    [loadConversation, notify, refreshList]
  )

  useEffect(() => {
    let alive = true

    const load = async (): Promise<void> => {
      try {
        const [appSettings, list, statuses] = await Promise.all([
          window.api.getSettings(),
          window.api.listConversations(),
          window.api.getMcpStatus()
        ])
        if (!alive) return
        setSettings(appSettings)
        applyUi(appSettings.ui)
        setConversations(list)
        setMcpStatuses(statuses)
        setShowOnboarding(!appSettings.onboardingDone)
        if (appSettings.onboardingDone && !appSettings.provider.apiKey) {
          setShowSettings(true)
        }
      } catch (error) {
        if (alive) setSessionError(errorText(error))
      } finally {
        if (alive) setLoading(false)
      }
    }

    void load()
    const offAgent = window.api.onAgentEvent(handleAgentEvent)
    const offMcp = window.api.onMcpStatus(setMcpStatuses)
    const offUpdate = window.api.onUpdateStatus((status) => {
      setUpdateStatus(status)
      setDismissedUpdate(null)
    })
    void window.api.getUpdateStatus().then(setUpdateStatus)

    return () => {
      alive = false
      offAgent()
      offMcp()
      offUpdate()
    }
  }, [handleAgentEvent])

  useEffect(() => {
    if (stickToBottom.current) {
      bottomRef.current?.scrollIntoView({ block: 'end' })
    }
  }, [messages, streams, currentId])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const onScroll = (): void => {
      stickToBottom.current =
        element.scrollHeight - element.scrollTop - element.clientHeight < 140
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => element.removeEventListener('scroll', onScroll)
  }, [loading])

  const ensureConversation = async (): Promise<string> => {
    if (currentIdRef.current) return currentIdRef.current
    const meta = await window.api.createConversation()
    currentIdRef.current = meta.id
    setCurrentId(meta.id)
    setConversations((prev) => [meta, ...prev])
    return meta.id
  }

  const newChat = (): void => {
    currentIdRef.current = null
    setCurrentId(null)
    setMessages([])
    setAttachments([])
    setDraft('')
    stickToBottom.current = true
  }

  const selectConversation = (id: string): void => {
    if (id === currentIdRef.current) return
    currentIdRef.current = id
    setCurrentId(id)
    setMessages([])
    setAttachments([])
    setDraft('')
    stickToBottom.current = true
    void loadConversation(id)
  }

  const attachFiles = async (): Promise<void> => {
    try {
      const conversationId = await ensureConversation()
      const result = await window.api.pickFiles(conversationId)
      if (result.errors.length) {
        notify(result.errors.join(' '), 'error')
      }
      if (result.added.length) {
        setAttachments((prev) => [...prev, ...result.added].slice(0, 10))
      }
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }

  const addDroppedFiles = async (paths: string[]): Promise<void> => {
    if (!paths.length) return
    try {
      const conversationId = await ensureConversation()
      const result = await window.api.addFiles(conversationId, paths)
      if (result.errors.length) notify(result.errors.join(' '), 'error')
      if (result.added.length) {
        setAttachments((prev) => [...prev, ...result.added].slice(0, 10))
      }
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }

  const handleSend = async (text: string): Promise<boolean> => {
    try {
      const conversationId = await ensureConversation()
      const pendingAttachments = attachments
      const optimistic: ChatMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        content: text,
        createdAt: Date.now(),
        attachments: pendingAttachments.length ? pendingAttachments : undefined
      }
      setMessages((prev) => [...prev, optimistic])
      setAttachments([])
      setDraft('')
      stickToBottom.current = true
      setStreams((prev) => ({
        ...prev,
        [conversationId]: {
          text: '',
          reasoning: '',
          toolCalls: [],
          status: 'Читаю файлы…',
          startedAt: Date.now()
        }
      }))

      const payload: SendMessagePayload = {
        conversationId,
        text,
        attachments: pendingAttachments
      }
      const result = await window.api.sendMessage(payload)
      if (!result.ok) {
        setStreams((prev) => {
          const next = { ...prev }
          delete next[conversationId]
          return next
        })
        setMessages((prev) => prev.filter((message) => message.id !== optimistic.id))
        setAttachments(pendingAttachments)
        notify(result.error ?? 'Не удалось отправить сообщение', 'error')
        return false
      }
      return true
    } catch (error) {
      notify(errorText(error), 'error')
      return false
    }
  }

  const stop = (): void => {
    if (currentIdRef.current) void window.api.abort(currentIdRef.current)
  }

  const installUpdateNow = async (): Promise<void> => {
    const started = await window.api.installUpdate()
    if (!started) notify('Не удалось запустить установку обновления', 'error')
  }

  const updateBannerVisible =
    ['available', 'downloading', 'downloaded'].includes(updateStatus.state) &&
    dismissedUpdate !== (updateStatus.version ?? updateStatus.state)

  const deleteConversation = async (id: string): Promise<void> => {
    const meta = conversations.find((item) => item.id === id)
    const title = meta?.title ?? 'эту беседу'
    if (!window.confirm(`Удалить «${title}»? Это действие нельзя отменить.`)) return
    void window.api.abort(id)
    try {
      await window.api.deleteConversation(id)
      setConversations((prev) => prev.filter((item) => item.id !== id))
      setStreams((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      if (currentIdRef.current === id) newChat()
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }

  const handleSettingsSaved = (saved: AppSettings): void => {
    setSettings(saved)
    applyUi(saved.ui)
    setShowOnboarding(false)
  }

  const handleOnboardingDone = (saved: AppSettings): void => {
    setSettings(saved)
    applyUi(saved.ui)
    setShowOnboarding(false)
    if (!saved.provider.apiKey) {
      window.setTimeout(() => setShowSettings(true), 150)
    }
  }

  const currentStream = currentId ? streams[currentId] : undefined
  const streaming = Boolean(currentStream)
  const currentMeta = conversations.find((item) => item.id === currentId)
  const mcpConnected = mcpStatuses.filter((status) => status.connected).length

  if (loading) {
    return (
      <div className="splash">
        <Logo size={64} />
        <div className="splash-title">Помощник</div>
        <div className="splash-sub">Загружаю настройки…</div>
      </div>
    )
  }

  if (sessionError) {
    return (
      <div className="splash">
        <Logo size={56} />
        <div className="splash-title">Не удалось запуститься</div>
        <div className="splash-sub">{sessionError}</div>
      </div>
    )
  }

  const streamMessage: ChatMessage | null = currentStream
    ? {
        id: 'streaming',
        role: 'assistant',
        content: currentStream.text,
        createdAt: currentStream.startedAt,
        toolCalls: currentStream.toolCalls.length ? currentStream.toolCalls : undefined
      }
    : null

  return (
    <div
      className="app"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setDragging(false)
        }
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        const files = Array.from(event.dataTransfer.files)
        const paths = files
          .map((file) => window.api.getPathForFile(file))
          .filter((value): value is string => Boolean(value))
        void addDroppedFiles(paths)
      }}
    >
      <Sidebar
        conversations={conversations}
        currentId={currentId}
        onSelect={selectConversation}
        onNew={newChat}
        onDelete={(id) => void deleteConversation(id)}
        onSettings={() => setShowSettings(true)}
        mcpConnected={mcpConnected}
      />

      <main className="main">
        <header className="topbar">
          <div className="topbar-title">
            <span className="topbar-kicker">
              <Sparkles size={14} /> {settings?.provider.presetId === 'custom' ? 'Свой API' : 'ИИ-помощник'}
            </span>
            <h2>{currentMeta?.title ?? 'Новый чат'}</h2>
          </div>
          <div className="topbar-actions">
            <button type="button" className="model-chip" onClick={() => setShowSettings(true)}>
              <Sparkles size={15} />
              <span>{settings?.provider.model || 'Модель не выбрана'}</span>
            </button>
            <button
              type="button"
              className="btn btn-icon btn-ghost topbar-settings"
              title="Настройки"
              onClick={() => setShowSettings(true)}
            >
              <SettingsIcon size={19} />
            </button>
          </div>
        </header>

        {updateBannerVisible ? (
          <UpdateBanner
            status={updateStatus}
            onInstall={() => void installUpdateNow()}
            onDismiss={() => setDismissedUpdate(updateStatus.version ?? updateStatus.state)}
          />
        ) : null}

        <div className="chat-scroll" ref={scrollRef}>
          <div className="chat-inner">
            {messages.length === 0 && !streamMessage ? (
              <EmptyState
                onSuggestion={(text) => {
                  setDraft(text)
                  window.setTimeout(
                    () => document.querySelector<HTMLTextAreaElement>('.composer-input')?.focus(),
                    0
                  )
                }}
                onAttach={() => void attachFiles()}
              />
            ) : (
              messages.map((message) => (
                <MessageBubble key={message.id} message={message} onNotify={notify} />
              ))
            )}

            {streamMessage ? (
              <MessageBubble
                message={streamMessage}
                streaming
                status={currentStream?.status}
                onNotify={notify}
              />
            ) : null}

            <div ref={bottomRef} />
          </div>
        </div>

        <div className="composer-area">
          <Composer
            text={draft}
            onTextChange={setDraft}
            attachments={attachments}
            onAttach={attachFiles}
            onRemove={(id) =>
              setAttachments((prev) => prev.filter((attachment) => attachment.id !== id))
            }
            onSend={handleSend}
            onStop={stop}
            streaming={streaming}
            disabled={!settings}
          />
        </div>
      </main>

      {showOnboarding && settings ? (
        <Onboarding settings={settings} onDone={handleOnboardingDone} />
      ) : null}

      {showSettings && settings ? (
        <SettingsModal
          settings={settings}
          mcpStatuses={mcpStatuses}
          updateStatus={updateStatus}
          onCheckUpdates={async () => {
            const next = await window.api.checkForUpdates()
            setUpdateStatus(next)
            return next
          }}
          onInstallUpdate={async () => {
            const ok = await window.api.installUpdate()
            if (!ok) notify('Не удалось запустить установку обновления', 'error')
            return ok
          }}
          onClose={() => setShowSettings(false)}
          onSaved={handleSettingsSaved}
          notify={notify}
        />
      ) : null}

      {toast ? (
        <Toast
          message={toast.message}
          kind={toast.kind}
          onClose={() => setToast(null)}
        />
      ) : null}

      {dragging ? (
        <div className="drop-overlay">
          <div className="drop-card">
            <UploadCloud size={38} />
            <div>Отпустите файлы — прикреплю их к сообщению</div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
