import { useEffect, useState } from 'react'
import {
  BookOpen,
  CalendarDays,
  Check,
  CloudSun,
  Coins,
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
  Sun,
  Type,
  X
} from 'lucide-react'
import type {
  AppInfo,
  AppSettings,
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

type Tab = 'model' | 'search' | 'files' | 'plugins' | 'mcp' | 'look' | 'about'

interface Props {
  settings: AppSettings
  mcpStatuses: McpServerStatus[]
  pluginStatuses: PluginStatus[]
  updateStatus: UpdateStatus
  onCheckUpdates: () => Promise<UpdateStatus>
  onInstallUpdate: () => Promise<boolean>
  onClose: () => void
  onSaved: (settings: AppSettings) => void
  notify: (text: string, kind?: 'success' | 'error' | 'info') => void
}

const PLUGIN_ICONS = {
  weather: CloudSun,
  currency: Coins,
  wikipedia: BookOpen,
  calendar: CalendarDays
} as const

export function SettingsModal({
  settings,
  mcpStatuses,
  pluginStatuses,
  updateStatus,
  onCheckUpdates,
  onInstallUpdate,
  onClose,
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
  }, [])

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
