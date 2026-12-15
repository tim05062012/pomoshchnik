import { useEffect, useState } from 'react'
import {
  Bitcoin,
  BookOpen,
  Calculator,
  CalendarDays,
  Check,
  Clock,
  Cloud,
  CloudSun,
  Coins,
  Database,
  Download,
  Ruler,
  FolderOpen,
  Globe,
  Info,
  Languages,
  KeyRound,
  Loader2,
  Mic,
  Monitor,
  Moon,
  Plug,
  Puzzle,
  RefreshCw,
  Server,
  Settings as SettingsIcon,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Type,
  X
} from 'lucide-react'
import type {
  AppInfo,
  AppSettings,
  ChatSettings,
  CompanionInfo,
  CompanionSettings,
  ComputerSettings,
  KnowledgeSettings,
  KnowledgeStatus,
  LocalSpeechModelId,
  LocalSpeechProgress,
  LocalSpeechStatus,
  SyncSettings,
  SyncStatus,
  TerminalSettings,
  McpServerSettings,
  McpServerStatus,
  PluginStatus,
  SearchSettings,
  UiSettings,
  UpdateStatus,
  VoiceSettings
} from '../../../shared/types'
import { PLUGIN_CATALOG } from '../../../shared/plugins'
import { errorText } from '../utils'
import { useI18n } from '../i18n'
import { ProviderFields } from './ProviderFields'
import { UsagePanel } from './UsagePanel'

type Tab =
  | 'model'
  | 'search'
  | 'files'
  | 'knowledge'
  | 'behavior'
  | 'sync'
  | 'mobile'
  | 'plugins'
  | 'mcp'
  | 'look'
  | 'about'

interface Props {
  settings: AppSettings
  mcpStatuses: McpServerStatus[]
  pluginStatuses: PluginStatus[]
  updateStatus: UpdateStatus
  onCheckUpdates: () => Promise<UpdateStatus>
  onInstallUpdate: () => Promise<boolean>
  onClose: () => void
  onOpenWizard: () => void
  onSaved: (settings: AppSettings) => void
  notify: (text: string, kind?: 'success' | 'error' | 'info') => void
}

const PLUGIN_ICONS = {
  weather: CloudSun,
  currency: Coins,
  wikipedia: BookOpen,
  calendar: CalendarDays,
  calculator: Calculator,
  clock: Clock,
  crypto: Bitcoin,
  ruler: Ruler,
  text: Type
} as const

export function SettingsModal({
  settings,
  mcpStatuses,
  pluginStatuses,
  updateStatus,
  onCheckUpdates,
  onInstallUpdate,
  onClose,
  onOpenWizard,
  onSaved,
  notify
}: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [tab, setTab] = useState<Tab>('model')
  const [provider, setProvider] = useState(settings.provider)
  const [search, setSearch] = useState<SearchSettings>(settings.search)
  const [workspace, setWorkspace] = useState(settings.workspace)
  const [ui, setUi] = useState<UiSettings>(settings.ui)
  const [voice, setVoice] = useState<VoiceSettings>(settings.voice)
  const [speechStatus, setSpeechStatus] = useState<LocalSpeechStatus | null>(null)
  const [speechProgress, setSpeechProgress] = useState<LocalSpeechProgress | null>(null)
  const [speechBusy, setSpeechBusy] = useState<LocalSpeechModelId | null>(null)
  const [knowledge, setKnowledge] = useState<KnowledgeSettings>(settings.knowledge)
  const [knowledgeStatus, setKnowledgeStatus] = useState<KnowledgeStatus | null>(null)
  const [knowledgeBusy, setKnowledgeBusy] = useState(false)
  const [knowledgePoll, setKnowledgePoll] = useState(0)
  const [companion, setCompanion] = useState<CompanionSettings>(settings.companion)
  const [companionInfo, setCompanionInfo] = useState<CompanionInfo | null>(null)
  const [chat, setChat] = useState<ChatSettings>(settings.chat)
  const [terminal, setTerminal] = useState<TerminalSettings>(settings.terminal)
  const [computer, setComputer] = useState<ComputerSettings>(settings.computer)
  const [sync, setSync] = useState<SyncSettings>(settings.sync)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [syncBusy, setSyncBusy] = useState(false)
  const [mcpText, setMcpText] = useState(JSON.stringify(settings.mcpServers, null, 2))
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [testingMcp, setTestingMcp] = useState(false)
  const [mcpTests, setMcpTests] = useState<McpServerStatus[]>([])
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [pluginBusy, setPluginBusy] = useState<string | null>(null)

  const tabs: Array<{ id: Tab; label: string; icon: typeof KeyRound }> = [
    { id: 'model', label: t('Модель'), icon: KeyRound },
    { id: 'search', label: t('Интернет'), icon: Globe },
    { id: 'files', label: t('Файлы'), icon: FolderOpen },
    { id: 'knowledge', label: t('Знания'), icon: Database },
    { id: 'behavior', label: t('Поведение'), icon: Shield },
    { id: 'sync', label: t('Синхронизация'), icon: Cloud },
    { id: 'mobile', label: t('Телефон'), icon: Smartphone },
    { id: 'plugins', label: t('Плагины'), icon: Puzzle },
    { id: 'mcp', label: 'MCP', icon: Plug },
    { id: 'look', label: t('Вид'), icon: Type },
    { id: 'about', label: t('О программе'), icon: Info }
  ]

  useEffect(() => {
    window.api
      .getAppInfo()
      .then(setAppInfo)
      .catch(() => setAppInfo(null))
    window.api
      .getKnowledgeStatus()
      .then(setKnowledgeStatus)
      .catch(() => setKnowledgeStatus(null))
    window.api
      .getCompanionInfo()
      .then(setCompanionInfo)
      .catch(() => setCompanionInfo(null))
    window.api
      .getSyncStatus()
      .then(setSyncStatus)
      .catch(() => setSyncStatus(null))
    window.api
      .getLocalSpeechStatus()
      .then(setSpeechStatus)
      .catch(() => setSpeechStatus(null))
  }, [])

  useEffect(() => {
    return window.api.onLocalSpeechProgress((progress) => {
      setSpeechProgress(progress)
    })
  }, [])

  const refreshSync = async (): Promise<void> => {
    const fresh = await window.api.getSettings()
    setSync(fresh.sync)
  }

  const runSync = async (): Promise<void> => {
    setSyncBusy(true)
    try {
      await window.api.saveSettings({ sync })
      const status = await window.api.syncNow()
      setSyncStatus(status)
      await refreshSync()
      if (status.error) notify(status.error, 'error')
      else notify(status.message ?? t('Синхронизация завершена'), 'success')
    } catch (issue) {
      notify(errorText(issue), 'error')
    } finally {
      setSyncBusy(false)
    }
  }

  const registerSync = async (): Promise<void> => {
    setSyncBusy(true)
    try {
      await window.api.saveSettings({ sync })
      const status = await window.api.registerSyncAccount()
      setSyncStatus(status)
      await refreshSync()
      if (status.error) notify(status.error, 'error')
      else notify(status.message ?? t('Аккаунт создан'), 'success')
    } catch (issue) {
      notify(errorText(issue), 'error')
    } finally {
      setSyncBusy(false)
    }
  }

  const loginSync = async (): Promise<void> => {
    setSyncBusy(true)
    try {
      await window.api.saveSettings({ sync })
      const status = await window.api.loginSyncAccount()
      setSyncStatus(status)
      await refreshSync()
      if (status.error) notify(status.error, 'error')
      else notify(status.message ?? t('Вход выполнен'), 'success')
    } catch (issue) {
      notify(errorText(issue), 'error')
    } finally {
      setSyncBusy(false)
    }
  }

  const pickSyncFolder = async (): Promise<void> => {
    const folder = await window.api.pickSyncFolder()
    if (folder) setSync({ ...sync, folder })
  }

  const generateMqttCode = (): void => {
    const bytes = crypto.getRandomValues(new Uint8Array(24))
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    const code = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    setSync({ ...sync, mode: 'mqtt', enabled: true, mqttCode: code })
  }

  const rotateCompanion = async (): Promise<void> => {
    try {
      setCompanionInfo(await window.api.rotateCompanionCode())
      notify(t('Новый код сопряжения создан'), 'success')
    } catch (issue) {
      notify(errorText(issue), 'error')
    }
  }

  const resetCompanion = async (): Promise<void> => {
    if (
      !window.confirm(
        t('Отключить все телефоны? Понадобится ввести новый код сопряжения.')
      )
    ) {
      return
    }
    try {
      setCompanionInfo(await window.api.resetCompanionAccess())
      notify(t('Доступ для телефонов сброшен'), 'success')
    } catch (issue) {
      notify(errorText(issue), 'error')
    }
  }

  useEffect(() => {
    if (!knowledgeStatus?.building && !knowledgeBusy) return
    const timer = window.setInterval(() => {
      window.api
        .getKnowledgeStatus()
        .then((status) => {
          setKnowledgeStatus(status)
          if (!status.building && knowledgeBusy) {
            setKnowledgeBusy(false)
            if (status.error) notify(status.error, 'error')
            else notify(t('Индекс знаний обновлён'), 'success')
          }
        })
        .catch(() => undefined)
    }, 1200)
    return () => window.clearInterval(timer)
  }, [knowledgeBusy, knowledgeStatus?.building, notify, t, knowledgePoll])

  const rebuildKnowledge = async (): Promise<void> => {
    setKnowledgeBusy(true)
    setKnowledgePoll((value) => value + 1)
    try {
      const status = await window.api.rebuildKnowledge()
      setKnowledgeStatus(status)
      if (!status.building) {
        setKnowledgeBusy(false)
        if (status.error) notify(status.error, 'error')
        else notify(t('Индекс знаний обновлён'), 'success')
      }
    } catch (issue) {
      setKnowledgeBusy(false)
      notify(errorText(issue), 'error')
    }
  }

  const pickFolder = async (): Promise<void> => {
    const selected = await window.api.pickWorkspace()
    if (selected) setWorkspace(selected)
  }

  const parseMcp = (): McpServerSettings[] | null => {
    try {
      const parsed = JSON.parse(mcpText || '[]')
      if (!Array.isArray(parsed)) throw new Error(t('Ожидается массив серверов в квадратных скобках.'))
      return parsed as McpServerSettings[]
    } catch (issue) {
      setError(`MCP: ${errorText(issue)}`)
      setTab('mcp')
      return null
    }
  }

  const testMcp = async (): Promise<void> => {
    setError('')
    const parsed = parseMcp()
    if (!parsed) return
    setTestingMcp(true)
    try {
      const enabled = parsed.filter((server) => server.enabled !== false)
      const results = await Promise.all(
        enabled.map((server) =>
          window.api.testMcp({
            ...server,
            id: server.id || `test-${Math.random().toString(36).slice(2)}`,
            name: server.name || 'MCP',
            enabled: true
          })
        )
      )
      setMcpTests(results)
    } catch (issue) {
      setError(errorText(issue))
    } finally {
      setTestingMcp(false)
    }
  }

  const checkUpdates = async (): Promise<void> => {
    setCheckingUpdates(true)
    try {
      const status = await onCheckUpdates()
      if (status.state === 'none') {
        notify(t('У вас последняя версия'), 'success')
      } else if (status.state === 'error') {
        notify(status.message ?? t('Не удалось проверить обновления'), 'error')
      } else if (status.state === 'unsupported') {
        notify(status.message ?? t('Автообновления недоступны'), 'info')
      } else if (status.state === 'downloaded') {
        notify(t('Обновление готово к установке'), 'success')
      } else if (status.state === 'available' || status.state === 'downloading') {
        notify(t('Найдено обновление — скачиваю'), 'info')
      }
    } finally {
      setCheckingUpdates(false)
    }
  }

  const setPlugin = async (id: string, installed?: boolean, enabled?: boolean): Promise<void> => {
    setPluginBusy(id)
    try {
      const statuses = await window.api.setPluginState({ id, installed, enabled })
      const status = statuses.find((item) => item.id === id)
      if (installed === false) notify(t('Плагин удалён'), 'info')
      else if (installed === true) notify(t('Плагин установлен'), 'success')
      else if (enabled === false) notify(t('Плагин выключен'), 'info')
      else if (enabled === true) notify(t('Плагин включён'), 'success')
      if (status?.error) notify(status.error, 'error')
    } catch (issue) {
      notify(errorText(issue), 'error')
    } finally {
      setPluginBusy(null)
    }
  }

  const changeLocale = async (next: 'ru' | 'en'): Promise<void> => {
    const nextUi = { ...ui, locale: next }
    setUi(nextUi)
    try {
      const saved = await window.api.saveSettings({ ui: nextUi })
      onSaved(saved)
    } catch (issue) {
      notify(errorText(issue), 'error')
    }
  }

  const downloadSpeech = async (model: LocalSpeechModelId): Promise<void> => {
    if (speechBusy) return
    setSpeechBusy(model)
    setSpeechProgress({ phase: 'binary', model, received: 0, total: 0, percent: 0 })
    try {
      const status = await window.api.downloadLocalSpeechModel(model)
      setSpeechStatus(status)
      notify(t('Модель распознавания готова'), 'success')
    } catch (issue) {
      notify(t('Не удалось скачать модель: {error}', { error: errorText(issue) }), 'error')
      window.api
        .getLocalSpeechStatus()
        .then(setSpeechStatus)
        .catch(() => undefined)
    } finally {
      setSpeechBusy(null)
      setSpeechProgress(null)
    }
  }

  const save = async (): Promise<void> => {
    setError('')
    const parsed = parseMcp()
    if (!parsed) return
    setSaving(true)
    try {
      const saved = await window.api.saveSettings({
        provider,
        search,
        workspace,
        voice,
        knowledge,
        companion,
        chat,
        terminal,
        computer,
        sync,
        ui,
        mcpServers: parsed,
        onboardingDone: settings.onboardingDone
      })
      onSaved(saved)
      notify(t('Настройки сохранены'), 'success')
      onClose()
    } catch (issue) {
      setError(errorText(issue))
    } finally {
      setSaving(false)
    }
  }

  const statusText = ((): string => {
    switch (updateStatus.state) {
      case 'checking':
        return t('Проверяю обновления…')
      case 'available':
        return t('Найдено обновление {version}, начинаю загрузку…', {
          version: updateStatus.version ?? ''
        })
      case 'downloading':
        return t('Скачивается обновление {version} — {percent}%', {
          version: updateStatus.version ?? '',
          percent: updateStatus.percent ?? 0
        })
      case 'downloaded':
        return t('Обновление {version} готово к установке', {
          version: updateStatus.version ?? ''
        })
      case 'none':
        return t('У вас последняя версия')
      case 'error':
        return t('Не удалось проверить обновления: {message}', {
          message: updateStatus.message ?? ''
        })
      case 'unsupported':
        return updateStatus.message ?? t('Автообновления недоступны')
      default:
        return t('Ещё не проверялись')
    }
  })()

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal settings-modal" role="dialog" aria-modal="true" aria-label={t('Настройки')}>
        <div className="modal-header">
          <h2>
            <SettingsIcon size={21} />
            {t('Настройки')}
          </h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-tabs">
            {tabs.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-tab ${tab === item.id ? 'active' : ''}`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={17} />
                  {item.label}
                </button>
              )
            })}
            <button
              type="button"
              className="settings-tab wizard-launch"
              onClick={onOpenWizard}
            >
              <Sparkles size={17} />
              {t('Запустить мастер настройки')}
            </button>
          </nav>

          <div className="settings-content">
            {tab === 'model' ? (
              <section>
                <h3>{t('Модель')}</h3>
                <p className="section-lead">
                  {t(
                    'Выберите провайдера, войдите в аккаунт или вставьте ключ. Настройки применяются сразу после сохранения.'
                  )}
                </p>
                <ProviderFields value={provider} onChange={setProvider} />
              </section>
            ) : null}

            {tab === 'search' ? (
              <section>
                <h3>{t('Поиск в интернете')}</h3>
                <p className="section-lead">
                  {t(
                    'Без ключей используется бесплатный DuckDuckGo. Если добавить ключ Tavily или Brave, поиск станет стабильнее и точнее.'
                  )}
                </p>
                <label className="field">
                  <span className="field-label">{t('Ключ Tavily')}</span>
                  <input
                    type="password"
                    value={search.tavilyKey}
                    placeholder="tvly-…"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => setSearch({ ...search, tavilyKey: event.target.value })}
                  />
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void window.api.openExternal('https://tavily.com')}
                  >
                    {t('Получить ключ Tavily')}
                  </button>
                </label>
                <label className="field">
                  <span className="field-label">{t('Ключ Brave Search')}</span>
                  <input
                    type="password"
                    value={search.braveKey}
                    placeholder="BSA…"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => setSearch({ ...search, braveKey: event.target.value })}
                  />
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void window.api.openExternal('https://api.search.brave.com')}
                  >
                    {t('Получить ключ Brave')}
                  </button>
                </label>
                <label className="field">
                  <span className="field-label">{t('Свой SearXNG (необязательно)')}</span>
                  <input
                    type="text"
                    value={search.searxUrl}
                    placeholder="https://searx.example.com"
                    spellCheck={false}
                    onChange={(event) => setSearch({ ...search, searxUrl: event.target.value })}
                  />
                  <span className="field-hint">
                    {t('Адрес вашего экземпляра SearXNG с включённым JSON-форматом.')}
                  </span>
                </label>

                <h3 className="section-subtitle">{t('Голосовой ввод')}</h3>
                <label className="field">
                  <span className="field-label">{t('Распознавание речи')}</span>
                  <select
                    value={voice.engine}
                    onChange={(event) =>
                      setVoice({
                        ...voice,
                        engine: event.target.value as VoiceSettings['engine']
                      })
                    }
                  >
                    <option value="local">{t('Локально (Whisper на этом компьютере)')}</option>
                    <option value="cloud">{t('Облачный STT API')}</option>
                  </select>
                  <span className="field-hint">
                    {voice.engine === 'local'
                      ? t(
                          'Аудио не покидает компьютер. Модель скачивается один раз и работает без интернета.'
                        )
                      : t('Аудио отправляется в Whisper-совместимый API.')}
                  </span>
                </label>
                {voice.engine === 'local' ? (
                  <>
                    <label className="field">
                      <span className="field-label">{t('Локальная модель')}</span>
                      <select
                        value={voice.localModel}
                        disabled={Boolean(speechBusy)}
                        onChange={(event) =>
                          setVoice({
                            ...voice,
                            localModel: event.target.value as VoiceSettings['localModel']
                          })
                        }
                      >
                        <option value="tiny">{t('Быстрая (tiny, ~32 МБ)')}</option>
                        <option value="base">{t('Сбалансированная (base, ~60 МБ)')}</option>
                        <option value="small">{t('Точная (small, ~190 МБ)')}</option>
                      </select>
                    </label>
                    <div className="field">
                      <span className="field-label">{t('Состояние модели')}</span>
                      {speechStatus?.binary && speechStatus.models[voice.localModel] ? (
                        <div className="voice-model-status ready">
                          <Check size={16} />
                          {t('Модель установлена')}
                        </div>
                      ) : speechBusy ? (
                        <>
                          <div className="voice-model-status">
                            <Loader2 size={15} className="spin" />
                            {speechProgress?.phase === 'binary'
                              ? t('Скачиваю компонент распознавания… {percent}%', {
                                  percent: speechProgress?.percent ?? 0
                                })
                              : t('Скачиваю модель… {percent}%', {
                                  percent: speechProgress?.percent ?? 0
                                })}
                          </div>
                          <div className="update-progress voice-progress">
                            <span style={{ width: `${speechProgress?.percent ?? 0}%` }} />
                          </div>
                        </>
                      ) : (
                        <div className="voice-model-status">
                          {speechStatus ? t('Модель не установлена') : t('Проверяю…')}
                        </div>
                      )}
                      {!(speechStatus?.binary && speechStatus.models[voice.localModel]) &&
                      !speechBusy ? (
                        <div className="voice-actions">
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => void downloadSpeech(voice.localModel)}
                          >
                            <Download size={15} />
                            {t('Скачать модель')}
                          </button>
                          {speechStatus?.directory ? (
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => void window.api.openPath(speechStatus.directory)}
                            >
                              <FolderOpen size={14} />
                              {t('Открыть папку моделей')}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <>
                    <label className="field">
                      <span className="field-label">{t('Модель транскрипции')}</span>
                      <input
                        type="text"
                        value={voice.transcriptionModel}
                        placeholder="whisper-1"
                        spellCheck={false}
                        onChange={(event) =>
                          setVoice({ ...voice, transcriptionModel: event.target.value })
                        }
                      />
                      <span className="field-hint">
                        {t('Модель для распознавания речи (например, whisper-1).')}
                      </span>
                    </label>
                    <label className="field">
                      <span className="field-label">{t('STT API (необязательно)')}</span>
                      <input
                        type="text"
                        value={voice.baseUrl}
                        placeholder="https://api.groq.com/openai/v1"
                        spellCheck={false}
                        onChange={(event) =>
                          setVoice({ ...voice, baseUrl: event.target.value })
                        }
                      />
                      <span className="field-hint">
                        {t(
                          'Whisper-совместимый API для распознавания речи. Если пусто, используется активный провайдер OpenAI/Groq/Mistral или их сохранённый профиль.'
                        )}
                      </span>
                    </label>
                    <label className="field">
                      <span className="field-label">{t('Ключ STT API (необязательно)')}</span>
                      <input
                        type="password"
                        value={voice.apiKey}
                        spellCheck={false}
                        autoComplete="off"
                        placeholder={t('Ключ отдельного STT API')}
                        onChange={(event) =>
                          setVoice({ ...voice, apiKey: event.target.value })
                        }
                      />
                      <span className="field-hint">
                        {t('Ключ хранится зашифрованным на этом компьютере.')}
                      </span>
                    </label>
                  </>
                )}
                <label className="field">
                  <span className="field-label">{t('Язык распознавания')}</span>
                  <select
                    value={voice.language}
                    onChange={(event) =>
                      setVoice({
                        ...voice,
                        language: event.target.value as VoiceSettings['language']
                      })
                    }
                  >
                    <option value="auto">{t('Автоматически')}</option>
                    <option value="ru">{t('Русский')}</option>
                    <option value="en">{t('Английский')}</option>
                  </select>
                </label>
              </section>
            ) : null}

            {tab === 'files' ? (
              <section>
                <h3>{t('Рабочая папка')}</h3>
                <p className="section-lead">
                  {t('Здесь помощник создаёт документы и куда складывает скачанные файлы.')}
                </p>
                <div className="folder-picker">
                  <div className="folder-path" title={workspace}>
                    {workspace}
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => void pickFolder()}>
                    {t('Изменить')}
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void window.api.openPath(workspace)}
                >
                  <FolderOpen size={16} />
                  {t('Открыть папку')}
                </button>
                <div className="info-box">
                  {t(
                    'Прикреплённые в чат файлы копируются в папку данных приложения — оригиналы остаются на месте.'
                  )}
                </div>
              </section>
            ) : null}

            {tab === 'knowledge' ? (
              <section>
                <h3>{t('Знания из рабочей папки')}</h3>
                <p className="section-lead">
                  {t(
                    'Помощник индексирует документы, заметки и таблицы в рабочей папке и сам подставляет подходящие фрагменты в ответ. Всё хранится на компьютере.'
                  )}
                </p>
                <div className="field">
                  <span className="field-label">{t('Где искать')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={knowledge.scope === 'workspace' ? 'active' : ''}
                      onClick={() => setKnowledge({ ...knowledge, scope: 'workspace' })}
                    >
                      {t('Рабочая папка')}
                    </button>
                    <button
                      type="button"
                      className={knowledge.scope === 'system' ? 'active' : ''}
                      onClick={() => setKnowledge({ ...knowledge, scope: 'system' })}
                    >
                      {t('Вся система')}
                    </button>
                  </div>
                  <span className="field-hint">
                    {knowledge.scope === 'system'
                      ? t(
                          'Индексируются все локальные диски, кроме системных папок, AppData, node_modules и служебных каталогов. Это может занять несколько минут и занять место на диске.'
                        )
                      : t(
                          'Индексируется только рабочая папка из раздела «Файлы».'
                        )}
                  </span>
                </div>
                <div className="field">
                  <span className="field-label">{t('Использовать знания из файлов')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={knowledge.enabled ? 'active' : ''}
                      onClick={() => setKnowledge({ ...knowledge, enabled: true })}
                    >
                      {t('Включено')}
                    </button>
                    <button
                      type="button"
                      className={!knowledge.enabled ? 'active' : ''}
                      onClick={() => setKnowledge({ ...knowledge, enabled: false })}
                    >
                      {t('Выключено')}
                    </button>
                  </div>
                  <span className="field-hint">
                    {t(
                      'При каждом вопросе помощник ищет подходящие фрагменты и передаёт модели только их, а не всю папку.'
                    )}
                  </span>
                </div>
                <label className="field">
                  <span className="field-label">{t('Сколько фрагментов подставлять')}</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={knowledge.maxResults}
                    onChange={(event) =>
                      setKnowledge({
                        ...knowledge,
                        maxResults: Math.max(1, Math.min(12, Number(event.target.value) || 4))
                      })
                    }
                  />
                </label>
                <div className="knowledge-status">
                  <div>
                    <span className="about-label">{t('Проиндексировано')}</span>
                    <span>
                      {knowledgeStatus
                        ? t('{files} файлов, {chunks} фрагментов', {
                            files: knowledgeStatus.files,
                            chunks: knowledgeStatus.chunks
                          })
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="about-label">{t('Обновлено')}</span>
                    <span>
                      {knowledgeStatus?.builtAt
                        ? new Date(knowledgeStatus.builtAt).toLocaleString(
                            locale === 'en' ? 'en-US' : 'ru-RU'
                          )
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="about-label">{t('Где искать')}</span>
                    <span>
                      {knowledgeStatus?.scope === 'system'
                        ? t('Вся система')
                        : t('Рабочая папка')}
                    </span>
                  </div>
                  <div>
                    <span className="about-label">{t('Корни индекса')}</span>
                    <span className="about-path">
                      {(knowledgeStatus?.roots ?? []).join(', ') || '—'}
                    </span>
                  </div>
                </div>
                {knowledgeStatus?.building ? (
                  <div className="oauth-waiting">
                    <Loader2 size={14} className="spin" /> {t('Индексирую файлы…')}{' '}
                    {knowledgeStatus.progress
                      ? t('найдено {scanned}, прочитано {indexed}', {
                          scanned: knowledgeStatus.progress.scanned,
                          indexed: knowledgeStatus.progress.indexed
                        })
                      : ''}
                  </div>
                ) : null}
                {knowledgeStatus?.building && knowledgeStatus.progress?.current ? (
                  <div className="field-hint about-path">
                    {knowledgeStatus.progress.current}
                  </div>
                ) : null}
                {knowledgeStatus?.error ? (
                  <div className="inline-error">{knowledgeStatus.error}</div>
                ) : null}
                <div className="provider-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void rebuildKnowledge()}
                    disabled={knowledgeBusy}
                  >
                    {knowledgeBusy ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <RefreshCw size={16} />
                    )}
                    {t('Обновить индекс')}
                  </button>
                </div>
                <div className="info-box">
                  {t(
                    'Индексируются PDF, Word, Excel, PowerPoint, текстовые файлы и код. Файлы больше 4 МБ и служебные папки пропускаются.'
                  )}
                </div>
              </section>
            ) : null}

            {tab === 'behavior' ? (
              <section>
                <h3>{t('Защита общения')}</h3>
                <p className="section-lead">
                  {t(
                    'Помощник сам следит за общением: сначала предупреждает, что оскорбления запрещены, а если пользователь продолжает оскорблять — блокирует чат навсегда с помощью инструмента block_chat. Блокировку нельзя отменить; защиту можно заранее выключить, но тогда инструмент блокировки недоступен.'
                  )}
                </p>
                <div className="field">
                  <span className="field-label">{t('Реагировать на оскорбления')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={chat.insultGuard ? 'active' : ''}
                      onClick={() => setChat({ ...chat, insultGuard: true })}
                    >
                      {t('Включено')}
                    </button>
                    <button
                      type="button"
                      className={!chat.insultGuard ? 'active' : ''}
                      onClick={() => setChat({ ...chat, insultGuard: false })}
                    >
                      {t('Выключено')}
                    </button>
                  </div>
                  <span className="field-hint">
                    {t(
                      'Решение принимает выбранная модель по инструкции. Отдельного алгоритма и локальных списков слов нет.'
                    )}
                  </span>
                </div>
                <div className="info-box">
                  {t(
                    'Блокировка необратима. Единственный способ — заранее выключить защиту, тогда помощник не сможет блокировать чаты.'
                  )}
                </div>
                <label className="field">
                  <span className="field-label">{t('Сжатие контекста')}</span>
                  <select
                    value={chat.contextStrategy ?? 'trim'}
                    onChange={(event) =>
                      setChat({
                        ...chat,
                        contextStrategy: event.target.value as ChatSettings['contextStrategy']
                      })
                    }
                  >
                    <option value="trim">{t('Обрезать старые сообщения (как сейчас)')}</option>
                    <option value="summary">{t('Суммаризировать старые сообщения')}</option>
                  </select>
                  <span className="field-hint">
                    {t(
                      'Что делать, когда история перестаёт помещаться в контекст: отбрасывать старые сообщения или сначала сжимать их в краткое резюме.'
                    )}
                  </span>
                </label>
                <div className="field">
                  <span className="field-label">{t('Терминал')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={terminal.enabled ? 'active' : ''}
                      onClick={() => setTerminal({ ...terminal, enabled: true })}
                    >
                      {t('Включён')}
                    </button>
                    <button
                      type="button"
                      className={!terminal.enabled ? 'active' : ''}
                      onClick={() => setTerminal({ ...terminal, enabled: false })}
                    >
                      {t('Выключен')}
                    </button>
                  </div>
                  <span className="field-hint">
                    {t('Агент сможет запускать git, npm, python и другие команды на этом компьютере.')}
                  </span>
                </div>
                {terminal.enabled ? (
                  <>
                    <label className="field">
                      <span className="field-label">{t('Подтверждение команд')}</span>
                      <select
                        value={terminal.confirmMode}
                        onChange={(event) =>
                          setTerminal({
                            ...terminal,
                            confirmMode: event.target.value as TerminalSettings['confirmMode']
                          })
                        }
                      >
                        <option value="dangerous">{t('Только опасные')}</option>
                        <option value="all">{t('Все команды')}</option>
                        <option value="yolo">{t('YOLO — без подтверждений')}</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">{t('Таймаут, секунд')}</span>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        value={terminal.timeoutSeconds}
                        onChange={(event) =>
                          setTerminal({
                            ...terminal,
                            timeoutSeconds: Math.max(
                              5,
                              Math.min(300, Number(event.target.value) || 60)
                            )
                          })
                        }
                      />
                    </label>
                    {terminal.confirmMode === 'yolo' ? (
                      <div className="info-box">
                        {t(
                          'YOLO отключает подтверждения: модель сможет выполнить любую команду без вопроса. Используйте только если понимаете риск.'
                        )}
                      </div>
                    ) : null}
                  </>
                ) : null}
                <div className="field">
                  <span className="field-label">{t('Управление компьютером')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={computer.enabled ? 'active' : ''}
                      onClick={() => setComputer({ ...computer, enabled: true })}
                    >
                      {t('Включён')}
                    </button>
                    <button
                      type="button"
                      className={!computer.enabled ? 'active' : ''}
                      onClick={() => setComputer({ ...computer, enabled: false })}
                    >
                      {t('Выключен')}
                    </button>
                  </div>
                  <span className="field-hint">
                    {t(
                      'Ассистент видит интерфейс как дерево элементов Windows (UI Automation), а не как скриншот: нажимает кнопки, вводит текст и переключает окна. Работает с текстовыми моделями.'
                    )}
                  </span>
                </div>
                {computer.enabled ? (
                  <>
                    <label className="field">
                      <span className="field-label">{t('Подтверждение действий')}</span>
                      <select
                        value={computer.confirmMode}
                        onChange={(event) =>
                          setComputer({
                            ...computer,
                            confirmMode: event.target.value as ComputerSettings['confirmMode']
                          })
                        }
                      >
                        <option value="run">{t('Один раз на задачу')}</option>
                        <option value="all">{t('Каждое действие')}</option>
                        <option value="yolo">{t('YOLO — без подтверждений')}</option>
                      </select>
                    </label>
                    {computer.confirmMode === 'yolo' ? (
                      <div className="info-box">
                        {t(
                          'YOLO отключает подтверждения: ассистент сможет нажимать кнопки и вводить текст без вопроса. Используйте только если понимаете риск.'
                        )}
                      </div>
                    ) : null}
                  </>
                ) : null}
                <UsagePanel model={settings.provider.model} />
              </section>
            ) : null}

            {tab === 'sync' ? (
              <section>
                <h3>{t('Синхронизация чатов и настроек')}</h3>
                <p className="section-lead">
                  {t(
                    'Один аккаунт для всех устройств. Можно синхронизировать через папку Google Drive/OneDrive или через собственный сервер Assistant Sync.'
                  )}
                </p>
                <div className="field">
                  <span className="field-label">{t('Способ')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={sync.mode === 'folder' ? 'active' : ''}
                      onClick={() => setSync({ ...sync, mode: 'folder' })}
                    >
                      {t('Папка')}
                    </button>
                    <button
                      type="button"
                      className={sync.mode === 'cloud' ? 'active' : ''}
                      onClick={() => setSync({ ...sync, mode: 'cloud' })}
                    >
                      {t('Облако')}
                    </button>
                    <button
                      type="button"
                      className={sync.mode === 'mqtt' ? 'active' : ''}
                      onClick={() => setSync({ ...sync, mode: 'mqtt', enabled: true })}
                    >
                      {t('MQTT')}
                    </button>
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">{t('Синхронизация')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={sync.enabled ? 'active' : ''}
                      onClick={() => setSync({ ...sync, enabled: true })}
                    >
                      {t('Включено')}
                    </button>
                    <button
                      type="button"
                      className={!sync.enabled ? 'active' : ''}
                      onClick={() => setSync({ ...sync, enabled: false })}
                    >
                      {t('Выключено')}
                    </button>
                  </div>
                </div>

                {sync.mode === 'folder' ? (
                  <>
                    <div className="field">
                      <span className="field-label">{t('Папка синхронизации')}</span>
                      <div className="folder-picker">
                        <div className="folder-path" title={sync.folder}>
                          {sync.folder || t('Папка не выбрана')}
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => void pickSyncFolder()}
                        >
                          {t('Выбрать')}
                        </button>
                      </div>
                    </div>
                    <label className="field">
                      <span className="field-label">{t('Пароль шифрования (необязательно)')}</span>
                      <input
                        type="password"
                        value={sync.passphrase}
                        autoComplete="off"
                        placeholder={t('Один и тот же на всех устройствах')}
                        onChange={(event) =>
                          setSync({ ...sync, passphrase: event.target.value })
                        }
                      />
                      <span className="field-hint">
                        {t(
                          'Если задан пароль, файл синхронизации шифруется. На всех устройствах должен быть одинаковый пароль. Без пароля файл хранится открытым текстом.'
                        )}
                      </span>
                    </label>
                  </>
                ) : sync.mode === 'mqtt' ? (
                  <>
                    <label className="field">
                      <span className="field-label">{t('MQTT-брокер')}</span>
                      <input
                        type="url"
                        value={sync.mqttUrl}
                        placeholder="wss://broker.hivemq.com:8884/mqtt"
                        onChange={(event) =>
                          setSync({ ...sync, mqttUrl: event.target.value })
                        }
                      />
                      <span className="field-hint">
                        {t(
                          'Публичный брокер не хранит ваши данные: сообщения зашифрованы, а старые очищаются. Для стабильности можно указать свой MQTT-брокер.'
                        )}
                      </span>
                    </label>
                    <label className="field">
                      <span className="field-label">{t('Код аккаунта')}</span>
                      <input
                        type="text"
                        value={sync.mqttCode}
                        spellCheck={false}
                        autoComplete="off"
                        placeholder={t('Вставьте код с другого устройства')}
                        onChange={(event) =>
                          setSync({ ...sync, mqttCode: event.target.value })
                        }
                      />
                      <div className="provider-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={generateMqttCode}
                        >
                          {t('Создать код')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          onClick={() => {
                            if (sync.mqttCode) {
                              void navigator.clipboard.writeText(sync.mqttCode)
                              notify(t('Скопировано'), 'success')
                            }
                          }}
                          disabled={!sync.mqttCode}
                        >
                          {t('Копировать')}
                        </button>
                      </div>
                      <span className="field-hint">
                        {t(
                          'Один код = один аккаунт. Введите его на всех устройствах. Код также является ключом шифрования — не публикуйте его.'
                        )}
                      </span>
                    </label>
                  </>
                ) : (
                  <>
                    <label className="field">
                      <span className="field-label">{t('Адрес сервера')}</span>
                      <input
                        type="url"
                        value={sync.serverUrl}
                        placeholder="https://sync.example.com"
                        onChange={(event) =>
                          setSync({ ...sync, serverUrl: event.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Email</span>
                      <input
                        type="email"
                        value={sync.email}
                        autoComplete="username"
                        onChange={(event) =>
                          setSync({ ...sync, email: event.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">{t('Пароль')}</span>
                      <input
                        type="password"
                        value={sync.password}
                        autoComplete="current-password"
                        onChange={(event) =>
                          setSync({ ...sync, password: event.target.value })
                        }
                      />
                      <span className="field-hint">
                        {t(
                          'Пароль также шифрует чаты на устройстве. Сервер не видит их содержимое.'
                        )}
                      </span>
                    </label>
                    <div className="provider-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void loginSync()}
                        disabled={syncBusy || !sync.serverUrl || !sync.email || !sync.password}
                      >
                        {t('Войти')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => void registerSync()}
                        disabled={syncBusy || !sync.serverUrl || !sync.email || !sync.password}
                      >
                        {t('Создать аккаунт')}
                      </button>
                    </div>
                  </>
                )}

                <div className="provider-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void runSync()}
                    disabled={
                      syncBusy ||
                      (sync.mode === 'folder'
                        ? !sync.folder
                        : sync.mode === 'cloud'
                          ? !sync.serverUrl
                          : !sync.mqttCode)
                    }
                  >
                    {syncBusy ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <RefreshCw size={16} />
                    )}
                    {t('Синхронизировать сейчас')}
                  </button>
                </div>
                {syncStatus?.lastSyncAt ? (
                  <div className="field-hint">
                    {t('Последняя синхронизация: {time}', {
                      time: new Date(syncStatus.lastSyncAt).toLocaleString(
                        locale === 'en' ? 'en-US' : 'ru-RU'
                      )
                    })}
                  </div>
                ) : null}
                {syncStatus?.error ? (
                  <div className="inline-error">{syncStatus.error}</div>
                ) : null}
                <div className="info-box">
                  {t(
                    'Синхронизируются чаты и настройки интерфейса, знаний и поведения. API-ключи, OAuth-токены, MCP-секреты и путь рабочей папки остаются на каждом устройстве отдельно.'
                  )}
                </div>
              </section>
            ) : null}

            {tab === 'mobile' ? (
              <section>
                <h3>{t('Assistant на телефоне')}</h3>
                <p className="section-lead">
                  {t(
                    'Подключите Android-телефон к этому компьютеру по Wi-Fi: чаты, модели и файлы останутся на ПК, а телефон будет только экраном. Сервер работает только в локальной сети.'
                  )}
                </p>
                <div className="field">
                  <span className="field-label">{t('Сервер для телефона')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={companion.enabled ? 'active' : ''}
                      onClick={() => setCompanion({ ...companion, enabled: true })}
                    >
                      {t('Включено')}
                    </button>
                    <button
                      type="button"
                      className={!companion.enabled ? 'active' : ''}
                      onClick={() => setCompanion({ ...companion, enabled: false })}
                    >
                      {t('Выключено')}
                    </button>
                  </div>
                  <span className="field-hint">
                    {t('Изменения применяются после нажатия «Сохранить».')}
                  </span>
                </div>
                <label className="field">
                  <span className="field-label">{t('Порт')}</span>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={companion.port}
                    onChange={(event) =>
                      setCompanion({
                        ...companion,
                        port: Math.max(1024, Math.min(65535, Number(event.target.value) || 47821))
                      })
                    }
                  />
                </label>

                {companionInfo?.running ? (
                  <div className="pairing-card">
                    <div className="pairing-row">
                      <span className="about-label">{t('Адрес')}</span>
                      <code>
                        {companionInfo.addresses.length
                          ? `http://${companionInfo.addresses[0]}:${companionInfo.port}`
                          : `http://<IP-компьютера>:${companionInfo.port}`}
                      </code>
                    </div>
                    <div className="pairing-row">
                      <span className="about-label">{t('Код сопряжения')}</span>
                      <span className="pairing-code">{companionInfo.pairingCode}</span>
                    </div>
                    {companionInfo.pairingExpiresAt ? (
                      <div className="pairing-row">
                        <span className="about-label">{t('Код действует до')}</span>
                        <span>
                          {new Date(companionInfo.pairingExpiresAt).toLocaleTimeString(
                            locale === 'en' ? 'en-US' : 'ru-RU',
                            { hour: '2-digit', minute: '2-digit' }
                          )}
                        </span>
                      </div>
                    ) : null}
                    <div className="provider-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => void rotateCompanion()}
                      >
                        <RefreshCw size={14} /> {t('Новый код')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={() => void resetCompanion()}
                      >
                        {t('Сбросить доступ')}
                      </button>
                    </div>
                  </div>
                ) : companion.enabled ? (
                  <div className="info-box">
                    {t('Сервер запустится после сохранения настроек.')}
                  </div>
                ) : null}

                <div className="info-box">
                  {t(
                    'В приложении Assistant на телефоне выберите «Подключиться к компьютеру», введите адрес и код. Телефон и ПК должны быть в одной Wi-Fi сети. Ключи API и файлы не покидают компьютер.'
                  )}
                </div>
                <div className="field-hint">
                  {t(
                    'Если Windows спросит про доступ к сети, разрешите приложению частные сети.'
                  )}
                </div>
                {companionInfo?.error ? (
                  <div className="inline-error">{companionInfo.error}</div>
                ) : null}
              </section>
            ) : null}

            {tab === 'plugins' ? (
              <section>
                <h3>{t('Плагины помощника')}</h3>
                <p className="section-lead">
                  {t(
                    'Плагины добавляются только с обновлениями приложения. Устанавливайте и включайте те, что нужны.'
                  )}
                </p>
                <div className="plugin-list">
                  {PLUGIN_CATALOG.map((plugin) => {
                    const status = pluginStatuses.find((item) => item.id === plugin.id)
                    const installed = Boolean(status?.installed)
                    const enabled = Boolean(status?.enabled)
                    const Icon = PLUGIN_ICONS[plugin.icon]
                    return (
                      <div className={`plugin-card ${installed ? 'installed' : ''}`} key={plugin.id}>
                        <div className="plugin-icon">
                          <Icon size={20} />
                        </div>
                        <div className="plugin-info">
                          <div className="plugin-name">
                            {locale === 'en' ? plugin.name.en : plugin.name.ru}
                            {installed ? (
                              <span className={`plugin-badge ${enabled ? 'on' : ''}`}>
                                {enabled ? t('Включён') : t('Выключен')}
                              </span>
                            ) : null}
                          </div>
                          <div className="plugin-description">
                            {locale === 'en' ? plugin.description.en : plugin.description.ru}
                          </div>
                          {status?.error ? (
                            <div className="plugin-error">{status.error}</div>
                          ) : null}
                          <div className="plugin-tools">
                            {plugin.tools.map((tool) => (
                              <span key={tool.name}>{tool.name}</span>
                            ))}
                          </div>
                        </div>
                        <div className="plugin-actions">
                          {installed ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-small"
                                disabled={pluginBusy === plugin.id}
                                onClick={() => void setPlugin(plugin.id, undefined, !enabled)}
                              >
                                {pluginBusy === plugin.id ? (
                                  <Loader2 size={14} className="spin" />
                                ) : null}
                                {enabled ? t('Выключить') : t('Включить')}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-small"
                                disabled={pluginBusy === plugin.id}
                                onClick={() => void setPlugin(plugin.id, false, false)}
                              >
                                {t('Удалить плагин')}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-small"
                              disabled={pluginBusy === plugin.id}
                              onClick={() => void setPlugin(plugin.id, true, true)}
                            >
                              {pluginBusy === plugin.id ? (
                                <Loader2 size={14} className="spin" />
                              ) : null}
                              {t('Установить')}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            ) : null}

            {tab === 'mcp' ? (
              <section>
                <h3>{t('Серверы MCP')}</h3>
                <p className="section-lead">
                  {t(
                    'Дополнительные инструменты по протоколу Model Context Protocol. Формат — JSON массив. Обычному пользователю это не нужно; настройка для продвинутых.'
                  )}
                </p>
                <details className="mcp-example">
                  <summary>{t('Пример конфигурации')}</summary>
                  <pre>{`[
  {
    "name": "${locale === 'en' ? 'Files' : 'Файлы'}",
    "enabled": true,
    "transport": "stdio",
    "command": "npx",
    "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\\\Users\\\\${locale === 'en' ? 'Name' : 'Имя'}\\\\Documents"]
  },
  {
    "name": "${locale === 'en' ? 'My server' : 'Мой сервер'}",
    "enabled": false,
    "transport": "http",
    "url": "https://example.com/mcp",
    "headers": { "Authorization": "Bearer …" }
  }
]`}</pre>
                </details>
                <label className="field">
                  <span className="field-label">{t('Серверы (JSON)')}</span>
                  <textarea
                    className="mcp-editor"
                    rows={14}
                    value={mcpText}
                    spellCheck={false}
                    onChange={(event) => setMcpText(event.target.value)}
                  />
                </label>
                <div className="provider-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void testMcp()}
                    disabled={testingMcp}
                  >
                    {testingMcp ? <Loader2 size={16} className="spin" /> : <Plug size={16} />}
                    {t('Проверить подключения')}
                  </button>
                </div>

                {mcpTests.length ? (
                  <div className="mcp-status-list">
                    {mcpTests.map((status) => (
                      <div key={status.id} className="mcp-status">
                        <span className={`status-dot ${status.connected ? 'online' : ''}`} />
                        <span className="mcp-name">{status.name}</span>
                        <span className="mcp-tools">
                          {status.connected
                            ? t('{count} инструментов', { count: status.toolCount })
                            : status.error || t('Не подключён')}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="field-hint">
                  {t('После сохранения серверы подключатся автоматически. Ошибки появятся ниже.')}
                </div>
                {mcpStatuses.length ? (
                  <div className="mcp-status-list">
                    {mcpStatuses.map((status) => (
                      <div key={status.id} className="mcp-status">
                        <span className={`status-dot ${status.connected ? 'online' : ''}`} />
                        <span className="mcp-name">{status.name}</span>
                        <span className="mcp-tools">
                          {status.connected
                            ? t('{count} инструментов', { count: status.toolCount })
                            : status.error || t('Не подключён')}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {tab === 'look' ? (
              <section>
                <h3>{t('Внешний вид')}</h3>
                <div className="field">
                  <span className="field-label">
                    <Languages size={15} /> {t('Язык')}
                  </span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={ui.locale === 'ru' ? 'active' : ''}
                      onClick={() => void changeLocale('ru')}
                    >
                      {t('Русский')}
                    </button>
                    <button
                      type="button"
                      className={ui.locale === 'en' ? 'active' : ''}
                      onClick={() => void changeLocale('en')}
                    >
                      {t('Английский')}
                    </button>
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">{t('Тема')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={ui.theme === 'light' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, theme: 'light' })}
                    >
                      <Sun size={16} /> {t('Светлая')}
                    </button>
                    <button
                      type="button"
                      className={ui.theme === 'dark' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, theme: 'dark' })}
                    >
                      <Moon size={16} /> {t('Тёмная')}
                    </button>
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">{t('Размер текста')}</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={ui.fontSize === 'normal' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, fontSize: 'normal' })}
                    >
                      <Monitor size={16} /> {t('Обычный')}
                    </button>
                    <button
                      type="button"
                      className={ui.fontSize === 'large' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, fontSize: 'large' })}
                    >
                      <Type size={16} /> {t('Крупный')}
                    </button>
                  </div>
                </div>
              </section>
            ) : null}

            {tab === 'about' ? (
              <section>
                <h3>{t('О программе')}</h3>
                <p className="section-lead">
                  {t(
                    '«Помощник» — настольное приложение для общения с ИИ, поиска в интернете и создания документов. Работает с вашим ключом API.'
                  )}
                </p>
                <div className="about-grid">
                  <div>
                    <span className="about-label">{t('Версия')}</span>
                    <span>{appInfo?.version ?? '—'}</span>
                  </div>
                  <div>
                    <span className="about-label">{t('Рабочая папка')}</span>
                    <span className="about-path">{appInfo?.workspace ?? workspace}</span>
                  </div>
                  <div>
                    <span className="about-label">{t('Папка данных')}</span>
                    <span className="about-path">{appInfo?.userData ?? '—'}</span>
                  </div>
                </div>
                <div className="about-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void window.api.openPath(workspace)}
                  >
                    <FolderOpen size={16} />
                    {t('Открыть рабочую папку')}
                  </button>
                  {appInfo?.userData ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void window.api.openPath(appInfo.userData)}
                    >
                      <Server size={16} />
                      {t('Папка данных')}
                    </button>
                  ) : null}
                </div>

                <div className="update-card">
                  <div className="update-card-head">
                    <RefreshCw size={16} />
                    {t('Обновления')}
                  </div>
                  <div className="update-card-status">{statusText}</div>
                  {updateStatus.state === 'downloading' ? (
                    <div className="update-progress">
                      <span style={{ width: `${Math.max(updateStatus.percent ?? 0, 3)}%` }} />
                    </div>
                  ) : null}
                  <div className="update-card-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      onClick={() => void checkUpdates()}
                      disabled={checkingUpdates || updateStatus.state === 'downloading'}
                    >
                      {checkingUpdates ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      {t('Проверить обновления')}
                    </button>
                    {updateStatus.state === 'downloaded' ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={() => void onInstallUpdate()}
                      >
                        {t('Перезапустить и обновить')}
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="info-box">
                  {t(
                    'Ключи API хранятся локально и шифруются средствами Windows. Приложение не отправляет их никуда, кроме выбранного вами провайдера.'
                  )}
                </div>
              </section>
            ) : null}

            {error ? <div className="inline-error">{error}</div> : null}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('Отмена')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? <Loader2 size={17} className="spin" /> : <Check size={17} />}
            {t('Сохранить')}
          </button>
        </div>
      </div>
    </div>
  )
}
