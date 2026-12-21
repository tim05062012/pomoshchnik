import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Download,
  FolderOpen,
  LayoutTemplate,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
  UploadCloud
} from 'lucide-react'
import { translate } from '../../shared/i18n'
import type {
  AgentEventEnvelope,
  AppSettings,
  AttachmentRef,
  ChatMessage,
  Conversation,
  ConversationMeta,
  McpServerStatus,
  ModelInfo,
  PluginStatus,
  SendMessagePayload,
  SyncChoiceState,
  ToolCallView,
  ToolConfirmRequest,
  UiSettings,
  UpdateStatus
} from '../../shared/types'
import { Composer } from './components/Composer'
import { EmptyState } from './components/EmptyState'
import { FilesModal } from './components/FilesModal'
import { I18nProvider } from './i18n'
import { Logo } from './components/Logo'
import { MeetingRecorder } from './components/MeetingRecorder'
import { MessageBubble } from './components/MessageBubble'
import { ModelSheet } from './components/ModelSheet'
import { ChatMetaDialog } from './components/ChatMetaDialog'
import { ToolConfirmDialog } from './components/ToolConfirmDialog'
import { Onboarding } from './components/Onboarding'
import { SettingsModal } from './components/SettingsModal'
import { Sidebar } from './components/Sidebar'
import { TemplatesModal } from './components/TemplatesModal'
import { Toast, type ToastKind } from './components/Toast'
import { UpdateBanner } from './components/UpdateBanner'
import { errorText } from './utils'

interface StreamState {
  text: string
  reasoning: string
  toolCalls: ToolCallView[]
  status: string
  startedAt: number
  context?: { used: number; limit: number }
}

function applyUi(ui: UiSettings): void {
  document.documentElement.dataset.theme = ui.theme
  document.documentElement.dataset.font = ui.fontSize
  document.documentElement.lang = ui.locale
}

export default function App(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [conversations, setConversations] = useState<ConversationMeta[]>([])
  const [searchResults, setSearchResults] = useState<ConversationMeta[] | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streams, setStreams] = useState<Record<string, StreamState>>({})
  const [attachments, setAttachments] = useState<AttachmentRef[]>([])
  const [draft, setDraft] = useState('')
  const [researchMode, setResearchMode] = useState(false)
  const [mcpStatuses, setMcpStatuses] = useState<McpServerStatus[]>([])
  const [pluginStatuses, setPluginStatuses] = useState<PluginStatus[]>([])
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null)
  const [dismissedUpdate, setDismissedUpdate] = useState<string | null>(null)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [syncChoice, setSyncChoice] = useState<SyncChoiceState | null>(null)
  const [showModels, setShowModels] = useState(false)
  const [metaTarget, setMetaTarget] = useState<ConversationMeta | null>(null)
  const [toolConfirm, setToolConfirm] = useState<ToolConfirmRequest | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [showFiles, setShowFiles] = useState(false)
  const [showMeeting, setShowMeeting] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [toast, setToast] = useState<{ message: string; kind: ToastKind } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(true)
  const [sessionError, setSessionError] = useState('')

  const currentIdRef = useRef<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  const locale = settings?.ui.locale ?? 'ru'
  const t = useCallback(
    (text: string, vars?: Record<string, string | number>) => translate(locale, text, vars),
    [locale]
  )

  useEffect(() => {
    currentIdRef.current = currentId
  }, [currentId])

  useEffect(() => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices()
      const warmUp = (): void => {
        window.speechSynthesis.getVoices()
      }
      window.speechSynthesis.addEventListener?.('voiceschanged', warmUp)
      return () => window.speechSynthesis.removeEventListener?.('voiceschanged', warmUp)
    }
    return undefined
  }, [])

  useEffect(() => {
    void window.api.getSyncChoice().then(setSyncChoice).catch(() => undefined)
    return window.api.onSyncChoice((state) => setSyncChoice(state))
  }, [])

  useEffect(() => {
    return window.api.onToolConfirm((request) => setToolConfirm(request))
  }, [])

  const notify = useCallback((message: string, kind: ToastKind = 'info') => {
    setToast({ message, kind })
  }, [])

  const refreshList = useCallback(async () => {
    try {
      setConversations(await window.api.listConversations())
    } catch {
      // ignore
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
              status: '',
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
        case 'context':
          setStreams((prev) =>
            prev[conversationId]
              ? {
                  ...prev,
                  [conversationId]: {
                    ...prev[conversationId],
                    context: { used: event.usedTokens, limit: event.limitTokens }
                  }
                }
              : prev
          )
          break
        case 'blocked':
          notify(event.message, 'error')
          void refreshList()
          if (currentIdRef.current === conversationId) {
            void loadConversation(conversationId)
          }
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
            return [event.conversation, ...rest].sort((a, b) => {
              if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
              return b.updatedAt - a.updatedAt
            })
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
          notify(t('Остановлено'), 'info')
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
    [loadConversation, notify, refreshList, t]
  )

  useEffect(() => {
    let alive = true

    const load = async (): Promise<void> => {
      try {
        const [appSettings, list, statuses, plugins, updates, info] = await Promise.all([
          window.api.getSettings(),
          window.api.listConversations(),
          window.api.getMcpStatus(),
          window.api.getPluginStatus(),
          window.api.getUpdateStatus(),
          window.api.getModelInfo()
        ])
        if (!alive) return
        setSettings(appSettings)
        applyUi(appSettings.ui)
        setConversations(list)
        setMcpStatuses(statuses)
        setPluginStatuses(plugins)
        setUpdateStatus(updates)
        setModelInfo(info)
        const canLoadModels = appSettings.provider.authMethod === 'oauth'
          ? Boolean(appSettings.provider.oauth?.accessToken)
          : Boolean(appSettings.provider.apiKey)
        if (canLoadModels) {
          void window.api
            .listModelDetails(appSettings.provider, appSettings.ui.locale)
            .then(() => window.api.getModelInfo())
            .then((detected) => {
              if (alive) setModelInfo(detected)
            })
            .catch(() => undefined)
        }
        setShowOnboarding(!appSettings.onboardingDone)
        const hasAnyCredentials = Boolean(
          appSettings.provider.apiKey || appSettings.provider.oauth?.accessToken
        )
        if (appSettings.onboardingDone && !hasAnyCredentials) {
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
    const offPlugins = window.api.onPluginsStatus(setPluginStatuses)
    const offUpdate = window.api.onUpdateStatus((status) => {
      setUpdateStatus(status)
      setDismissedUpdate(null)
    })

    return () => {
      alive = false
      offAgent()
      offMcp()
      offPlugins()
      offUpdate()
    }
  }, [handleAgentEvent])

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null)
      return
    }
    const timer = window.setTimeout(() => {
      window.api
        .searchConversations(searchQuery)
        .then(setSearchResults)
        .catch(() => setSearchResults([]))
    }, 220)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    if (stickToBottom.current) {
      bottomRef.current?.scrollIntoView({ block: 'end' })
    }
  }, [messages, streams, currentId])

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
      if (result.errors.length) notify(result.errors.join(' '), 'error')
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

  const pasteImage = async (file: File): Promise<void> => {
    try {
      const conversationId = await ensureConversation()
      const buffer = await file.arrayBuffer()
      const result = await window.api.addFileBuffer(
        conversationId,
        buffer,
        file.name || 'Pasted image.png',
        file.type
      )
      if (result.added) setAttachments((prev) => [...prev, result.added!].slice(0, 10))
      else if (result.error) notify(result.error, 'error')
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }

  const takeScreenshot = async (): Promise<void> => {
    try {
      const conversationId = await ensureConversation()
      const result = await window.api.captureScreen(conversationId)
      if (result.added) setAttachments((prev) => [...prev, result.added!].slice(0, 10))
      else if (result.error) notify(result.error, 'error')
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
        attachments: pendingAttachments.length ? pendingAttachments : undefined,
        research: researchMode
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
          status: '',
          startedAt: Date.now()
        }
      }))

      const payload: SendMessagePayload = {
        conversationId,
        text,
        attachments: pendingAttachments,
        research: researchMode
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
        notify(result.error ?? t('Не удалось отправить сообщение'), 'error')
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

  const regenerate = async (): Promise<void> => {
    const id = currentIdRef.current
    if (!id || streams[id]) return
    setStreams((prev) => ({
      ...prev,
      [id]: { text: '', reasoning: '', toolCalls: [], status: '', startedAt: Date.now() }
    }))
    const result = await window.api.regenerate(id)
    if (!result.ok) {
      setStreams((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      notify(result.error ?? t('Не удалось отправить сообщение'), 'error')
    }
  }

  const editLastMessage = async (message: ChatMessage): Promise<void> => {
    const id = currentIdRef.current
    if (!id) return
    const result = await window.api.rewindConversation(id, message.id)
    if (!result.ok || !result.conversation) {
      notify(result.error ?? t('Не удалось отправить сообщение'), 'error')
      return
    }
    setMessages(result.conversation.messages)
    setDraft(message.content)
    setAttachments(message.attachments ?? [])
    setResearchMode(Boolean(message.research))
    stickToBottom.current = true
    window.setTimeout(
      () => document.querySelector<HTMLTextAreaElement>('.composer-input')?.focus(),
      0
    )
  }

  const exportChat = async (format: 'docx' | 'pdf'): Promise<void> => {
    const id = currentIdRef.current
    setExportOpen(false)
    if (!id) {
      notify(t('Сначала выберите беседу'), 'info')
      return
    }
    const result = await window.api.exportConversation(id, format)
    if (result.ok && result.file) {
      notify(t('Чат экспортирован: «{name}»', { name: result.file.name }), 'success')
    } else {
      notify(
        t('Не удалось экспортировать чат: {error}', {
          error: result.error ?? t('Неизвестная ошибка')
        }),
        'error'
      )
    }
  }

  const installUpdateNow = async (): Promise<void> => {
    const started = await window.api.installUpdate()
    if (!started) notify(t('Не удалось запустить установку обновления'), 'error')
  }

  const pinConversation = async (id: string, pinned: boolean): Promise<void> => {
    const meta = await window.api.pinConversation(id, pinned)
    if (!meta) return
    setConversations((prev) =>
      prev
        .map((item) => (item.id === id ? meta : item))
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
          return b.updatedAt - a.updatedAt
        })
    )
    if (searchResults) {
      setSearchResults((prev) =>
        prev?.map((item) => (item.id === id ? meta : item)) ?? null
      )
    }
  }

  const deleteConversation = async (id: string): Promise<void> => {
    const meta = conversations.find((item) => item.id === id)
    const title = meta?.title ?? t('эту беседу')
    if (!window.confirm(t('Удалить «{title}»? Это действие нельзя отменить.', { title }))) {
      return
    }
    void window.api.abort(id)
    try {
      await window.api.deleteConversation(id)
      setConversations((prev) => prev.filter((item) => item.id !== id))
      setSearchResults((prev) => prev?.filter((item) => item.id !== id) ?? null)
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

  const refreshSettings = async (): Promise<void> => {
    try {
      const [fresh, info] = await Promise.all([
        window.api.getSettings(),
        window.api.getModelInfo()
      ])
      setSettings(fresh)
      setModelInfo(info)
      applyUi(fresh.ui)
    } catch {
      // ignore
    }
  }

  const handleSettingsSaved = (saved: AppSettings): void => {
    setSettings(saved)
    applyUi(saved.ui)
    setShowOnboarding(false)
    void window.api.getModelInfo().then(setModelInfo).catch(() => undefined)
  }

  const handleOnboardingDone = (saved: AppSettings): void => {
    setSettings(saved)
    applyUi(saved.ui)
    setShowOnboarding(false)
    if (!saved.provider.apiKey && !saved.provider.oauth?.accessToken) {
      window.setTimeout(() => setShowSettings(true), 150)
    }
  }

  const currentStream = currentId ? streams[currentId] : undefined
  const streaming = Boolean(currentStream)
  const currentMeta = (searchResults ?? conversations).find((item) => item.id === currentId)
  const blockedUntil =
    currentMeta?.blockedUntil && currentMeta.blockedUntil > Date.now()
      ? currentMeta.blockedUntil
      : null
  const mcpConnected = mcpStatuses.filter((status) => status.connected).length
  const visibleConversations = searchQuery ? searchResults ?? [] : conversations

  if (loading) {
    return (
      <div className="splash">
        <Logo size={64} />
        <div className="splash-title">{t('Помощник')}</div>
        <div className="splash-sub">{t('Загружаю настройки…')}</div>
      </div>
    )
  }

  if (sessionError) {
    return (
      <div className="splash">
        <Logo size={56} />
        <div className="splash-title">{t('Не удалось запуститься')}</div>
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
        reasoning: currentStream.reasoning || undefined,
        toolCalls: currentStream.toolCalls.length ? currentStream.toolCalls : undefined,
        research: researchMode
      }
    : null

  const lastAssistantIndex = messages.map((m) => m.role).lastIndexOf('assistant')
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user')
  const updateBannerVisible =
    ['available', 'downloading', 'downloaded'].includes(updateStatus.state) &&
    dismissedUpdate !== (updateStatus.version ?? updateStatus.state)

  return (
    <I18nProvider locale={locale}>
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
          conversations={visibleConversations}
          currentId={currentId}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onSelect={selectConversation}
          onNew={newChat}
          onDelete={(id) => void deleteConversation(id)}
          onPin={(id, pinned) => void pinConversation(id, pinned)}
          onMeta={(conversation) => setMetaTarget(conversation)}
          onSettings={() => setShowSettings(true)}
          onTemplates={() => setShowTemplates(true)}
          onFiles={() => setShowFiles(true)}
          onMeeting={() => setShowMeeting(true)}
          mcpConnected={mcpConnected}
        />

        <main className="main">
          <header className="topbar">
            <div className="topbar-title">
              <span className="topbar-kicker">
                <Sparkles size={14} /> {t('ИИ-помощник')}
              </span>
              <h2>{currentMeta?.title ?? t('Новый чат')}</h2>
            </div>
            <div className="topbar-actions">
              <button type="button" className="model-chip" onClick={() => setShowModels(true)}>
                <Sparkles size={15} />
                <span>{settings?.provider.model || t('Модель не выбрана')}</span>
              </button>
              <div className="export-wrap">
                <button
                  type="button"
                  className="btn btn-icon btn-ghost"
                  title={t('Экспортировать чат')}
                  onClick={() => setExportOpen((value) => !value)}
                >
                  <Download size={18} />
                </button>
                {exportOpen ? (
                  <div className="menu-popover">
                    <button type="button" onClick={() => void exportChat('docx')}>
                      {t('Экспорт в Word')}
                    </button>
                    <button type="button" onClick={() => void exportChat('pdf')}>
                      {t('Экспорт в PDF')}
                    </button>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                title={t('Шаблоны')}
                onClick={() => setShowTemplates(true)}
              >
                <LayoutTemplate size={18} />
              </button>
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                title={t('Файлы')}
                onClick={() => setShowFiles(true)}
              >
                <FolderOpen size={18} />
              </button>
              <button
                type="button"
                className="btn btn-icon btn-ghost topbar-settings"
                title={t('Настройки')}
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
                messages.map((message, index) => (
                  <MessageBubble
                    key={message.id}
                    message={message}
                    onNotify={notify}
                    isLast={
                      message.role === 'assistant'
                        ? index === lastAssistantIndex
                        : index === lastUserIndex
                    }
                    onRegenerate={
                      message.role === 'assistant' && index === lastAssistantIndex && !streaming
                        ? () => void regenerate()
                        : undefined
                    }
                    onEdit={
                      message.role === 'user' && index === lastUserIndex && !streaming
                        ? () => void editLastMessage(message)
                        : undefined
                    }
                  />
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
            {blockedUntil ? (
              <div className="blocked-banner">
                <Shield size={16} />
                <span>{t('Чат заблокирован навсегда из-за оскорблений')}</span>
              </div>
            ) : null}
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
              onScreenshot={takeScreenshot}
              onPasteImage={pasteImage}
              onNotify={notify}
              streaming={streaming}
              disabled={!settings || Boolean(blockedUntil)}
              research={researchMode}
              onResearchChange={setResearchMode}
              voiceLanguage={settings?.voice.language ?? 'auto'}
              context={currentStream?.context}
              contextWindow={modelInfo?.contextWindow}
            />
          </div>
        </main>

        {showOnboarding && settings ? (
          <Onboarding settings={settings} onDone={handleOnboardingDone} />
        ) : null}

        {metaTarget ? (
          <ChatMetaDialog
            conversation={metaTarget}
            onClose={() => setMetaTarget(null)}
            onSaved={(meta) => {
              setConversations((previous) =>
                previous.map((item) => (item.id === meta.id ? meta : item))
              )
              setMetaTarget(null)
            }}
          />
        ) : null}

        {showModels && settings ? (
          <ModelSheet
            settings={settings}
            onClose={() => setShowModels(false)}
            onPicked={handleSettingsSaved}
          />
        ) : null}

        {showSettings && settings ? (
          <SettingsModal
            settings={settings}
            mcpStatuses={mcpStatuses}
            pluginStatuses={pluginStatuses}
            updateStatus={updateStatus}
            onCheckUpdates={async () => {
              const next = await window.api.checkForUpdates()
              setUpdateStatus(next)
              return next
            }}
            onInstallUpdate={async () => {
              const ok = await window.api.installUpdate()
              if (!ok) notify(t('Не удалось запустить установку обновления'), 'error')
              return ok
            }}
            onClose={() => {
              setShowSettings(false)
              void refreshSettings()
            }}
            onOpenWizard={() => {
              setShowSettings(false)
              setShowOnboarding(true)
            }}
            onSaved={handleSettingsSaved}
            notify={notify}
          />
        ) : null}

        {toolConfirm ? (
          <ToolConfirmDialog
            request={toolConfirm}
            onAnswer={(allowed) => {
              void window.api.respondToolConfirm(toolConfirm.id, allowed)
              setToolConfirm(null)
            }}
          />
        ) : null}

        {syncChoice?.open ? (
          <div className="modal-backdrop">
            <div className="modal sync-choice" role="dialog" aria-modal="true">
              <div className="modal-header">
                <h2>{t('Устройства нашли друг друга')}</h2>
              </div>
              <div className="sync-choice-body">
                <p className="sync-choice-lead">
                  {t(
                    'Выберите, с какого устройства взять чаты и настройки. После выбора все устройства синхронизируются, а это окно исчезнет.'
                  )}
                </p>
                <div className="sync-choice-list">
                  {syncChoice.devices.map((device) => {
                    const isSelf = device.id === settings?.sync.mqttDeviceId
                    return (
                      <button
                        key={device.id}
                        type="button"
                        className="sync-choice-item"
                        onClick={() => {
                          setSyncChoice(null)
                          void window.api.syncChoose(device.id)
                        }}
                      >
                        <span className="sync-choice-main">
                          <strong>{device.name}</strong>
                          <span>
                            {device.platform}
                            {isSelf ? ` · ${t('Это устройство')}` : ''}
                          </span>
                        </span>
                        <span className="sync-choice-time">
                          {device.snapshotUpdatedAt
                            ? new Date(device.snapshotUpdatedAt).toLocaleString(
                                locale === 'en' ? 'en-US' : 'ru-RU'
                              )
                            : t('Нет данных')}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <div className="sync-choice-actions">
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      setSyncChoice(null)
                      void window.api.syncChoose('merge')
                    }}
                  >
                    {t('Объединить все чаты')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {showTemplates ? (
          <TemplatesModal
            onClose={() => setShowTemplates(false)}
            onPick={(prompt) => {
              setDraft(prompt)
              window.setTimeout(
                () => document.querySelector<HTMLTextAreaElement>('.composer-input')?.focus(),
                0
              )
            }}
          />
        ) : null}

        {showFiles ? (
          <FilesModal onClose={() => setShowFiles(false)} notify={notify} />
        ) : null}

        {showMeeting ? (
          <MeetingRecorder onClose={() => setShowMeeting(false)} notify={notify} />
        ) : null}

        {toast ? (
          <Toast message={toast.message} kind={toast.kind} onClose={() => setToast(null)} />
        ) : null}

        {dragging ? (
          <div className="drop-overlay">
            <div className="drop-card">
              <UploadCloud size={38} />
              <div>{t('Отпустите файлы — прикреплю их к сообщению')}</div>
            </div>
          </div>
        ) : null}
      </div>
    </I18nProvider>
  )
}
