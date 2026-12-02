import { useEffect, useState } from 'react'
import {
  Check,
  FolderOpen,
  Globe,
  Info,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  Plug,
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
  SearchSettings,
  UiSettings,
  UpdateStatus
} from '../../../shared/types'
import { errorText } from '../utils'
import { ProviderFields } from './ProviderFields'

type Tab = 'model' | 'search' | 'files' | 'mcp' | 'look' | 'about'

interface Props {
  settings: AppSettings
  mcpStatuses: McpServerStatus[]
  updateStatus: UpdateStatus
  onCheckUpdates: () => Promise<UpdateStatus>
  onInstallUpdate: () => Promise<boolean>
  onClose: () => void
  onSaved: (settings: AppSettings) => void
  notify: (text: string, kind?: 'success' | 'error' | 'info') => void
}

function updateStatusText(status: UpdateStatus): string {
  switch (status.state) {
    case 'checking':
      return 'Проверяю обновления…'
    case 'available':
      return `Найдено обновление ${status.version ?? ''}, начинаю загрузку…`
    case 'downloading':
      return `Скачивается обновление ${status.version ?? ''} — ${status.percent ?? 0}%`
    case 'downloaded':
      return `Обновление ${status.version ?? ''} готово к установке`
    case 'none':
      return 'У вас последняя версия'
    case 'error':
      return `Не удалось проверить обновления: ${status.message ?? 'неизвестная ошибка'}`
    case 'unsupported':
      return status.message ?? 'Автообновления недоступны'
    default:
      return 'Ещё не проверялись'
  }
}

const TABS: Array<{ id: Tab; label: string; icon: typeof KeyRound }> = [
  { id: 'model', label: 'Модель', icon: KeyRound },
  { id: 'search', label: 'Интернет', icon: Globe },
  { id: 'files', label: 'Файлы', icon: FolderOpen },
  { id: 'mcp', label: 'MCP', icon: Plug },
  { id: 'look', label: 'Вид', icon: Type },
  { id: 'about', label: 'О программе', icon: Info }
]

export function SettingsModal({
  settings,
  mcpStatuses,
  updateStatus,
  onCheckUpdates,
  onInstallUpdate,
  onClose,
  onSaved,
  notify
}: Props): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('model')
  const [provider, setProvider] = useState(settings.provider)
  const [search, setSearch] = useState<SearchSettings>(settings.search)
  const [workspace, setWorkspace] = useState(settings.workspace)
  const [ui, setUi] = useState<UiSettings>(settings.ui)
  const [mcpText, setMcpText] = useState(JSON.stringify(settings.mcpServers, null, 2))
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [testingMcp, setTestingMcp] = useState(false)
  const [mcpTests, setMcpTests] = useState<McpServerStatus[]>([])
  const [checkingUpdates, setCheckingUpdates] = useState(false)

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
      if (!Array.isArray(parsed)) throw new Error('Ожидается массив серверов в квадратных скобках.')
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
        notify('У вас последняя версия', 'success')
      } else if (status.state === 'error') {
        notify(status.message ?? 'Не удалось проверить обновления', 'error')
      } else if (status.state === 'unsupported') {
        notify(status.message ?? 'Автообновления недоступны', 'info')
      } else if (status.state === 'downloaded') {
        notify('Обновление готово к установке', 'success')
      } else if (status.state === 'available' || status.state === 'downloading') {
        notify('Найдено обновление — скачиваю', 'info')
      }
    } finally {
      setCheckingUpdates(false)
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
        ui,
        mcpServers: parsed,
        onboardingDone: settings.onboardingDone
      })
      onSaved(saved)
      notify('Настройки сохранены', 'success')
      onClose()
    } catch (issue) {
      setError(errorText(issue))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal settings-modal" role="dialog" aria-modal="true" aria-label="Настройки">
        <div className="modal-header">
          <h2>
            <SettingsIcon size={21} />
            Настройки
          </h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-tabs">
            {TABS.map((item) => {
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
                <h3>Модель</h3>
                <p className="section-lead">
                  Выберите провайдера и вставьте ключ. Настройки применяются сразу после
                  сохранения.
                </p>
                <ProviderFields value={provider} onChange={setProvider} />
              </section>
            ) : null}

            {tab === 'search' ? (
              <section>
                <h3>Поиск в интернете</h3>
                <p className="section-lead">
                  Без ключей используется бесплатный DuckDuckGo. Если добавить ключ Tavily или
                  Brave, поиск станет стабильнее и точнее.
                </p>
                <label className="field">
                  <span className="field-label">Ключ Tavily</span>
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
                    Получить ключ Tavily
                  </button>
                </label>
                <label className="field">
                  <span className="field-label">Ключ Brave Search</span>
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
                    Получить ключ Brave
                  </button>
                </label>
                <label className="field">
                  <span className="field-label">Свой SearXNG (необязательно)</span>
                  <input
                    type="text"
                    value={search.searxUrl}
                    placeholder="https://searx.example.com"
                    spellCheck={false}
                    onChange={(event) => setSearch({ ...search, searxUrl: event.target.value })}
                  />
                  <span className="field-hint">
                    Адрес вашего экземпляра SearXNG с включённым JSON-форматом.
                  </span>
                </label>
              </section>
            ) : null}

            {tab === 'files' ? (
              <section>
                <h3>Рабочая папка</h3>
                <p className="section-lead">
                  Здесь помощник создаёт документы и куда складывает скачанные файлы.
                </p>
                <div className="folder-picker">
                  <div className="folder-path" title={workspace}>
                    {workspace}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void pickFolder()}
                  >
                    Изменить
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void window.api.openPath(workspace)}
                >
                  <FolderOpen size={16} />
                  Открыть папку
                </button>
                <div className="info-box">
                  Прикреплённые в чат файлы копируются в папку данных приложения — оригиналы
                  остаются на месте.
                </div>
              </section>
            ) : null}

            {tab === 'mcp' ? (
              <section>
                <h3>MCP-серверы</h3>
                <p className="section-lead">
                  Дополнительные инструменты по протоколу Model Context Protocol. Формат — JSON
                  массив. Обычному пользователю это не нужно; настройка для продвинутых.
                </p>
                <details className="mcp-example">
                  <summary>Пример конфигурации</summary>
                  <pre>{`[
  {
    "name": "Файлы",
    "enabled": true,
    "transport": "stdio",
    "command": "npx",
    "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\\\Users\\\\Имя\\\\Documents"]
  },
  {
    "name": "Мой сервер",
    "enabled": false,
    "transport": "http",
    "url": "https://example.com/mcp",
    "headers": { "Authorization": "Bearer …" }
  }
]`}</pre>
                </details>
                <label className="field">
                  <span className="field-label">Серверы (JSON)</span>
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
                    {testingMcp ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Plug size={16} />
                    )}
                    Проверить подключения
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
                            ? `${status.toolCount} инструментов`
                            : status.error || 'Не подключён'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="field-hint">
                  После сохранения серверы подключатся автоматически. Ошибки появятся ниже.
                </div>
                {mcpStatuses.length ? (
                  <div className="mcp-status-list">
                    {mcpStatuses.map((status) => (
                      <div key={status.id} className="mcp-status">
                        <span className={`status-dot ${status.connected ? 'online' : ''}`} />
                        <span className="mcp-name">{status.name}</span>
                        <span className="mcp-tools">
                          {status.connected
                            ? `${status.toolCount} инструментов`
                            : status.error || 'Не подключён'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {tab === 'look' ? (
              <section>
                <h3>Внешний вид</h3>
                <div className="field">
                  <span className="field-label">Тема</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={ui.theme === 'light' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, theme: 'light' })}
                    >
                      <Sun size={16} /> Светлая
                    </button>
                    <button
                      type="button"
                      className={ui.theme === 'dark' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, theme: 'dark' })}
                    >
                      <Moon size={16} /> Тёмная
                    </button>
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">Размер текста</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={ui.fontSize === 'normal' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, fontSize: 'normal' })}
                    >
                      <Monitor size={16} /> Обычный
                    </button>
                    <button
                      type="button"
                      className={ui.fontSize === 'large' ? 'active' : ''}
                      onClick={() => setUi({ ...ui, fontSize: 'large' })}
                    >
                      <Type size={16} /> Крупный
                    </button>
                  </div>
                </div>
              </section>
            ) : null}

            {tab === 'about' ? (
              <section>
                <h3>О программе</h3>
                <p className="section-lead">
                  «Помощник» — настольное приложение для общения с ИИ, поиска в интернете и
                  создания документов. Работает с вашим ключом API.
                </p>
                <div className="about-grid">
                  <div>
                    <span className="about-label">Версия</span>
                    <span>{appInfo?.version ?? '—'}</span>
                  </div>
                  <div>
                    <span className="about-label">Рабочая папка</span>
                    <span className="about-path">{appInfo?.workspace ?? workspace}</span>
                  </div>
                  <div>
                    <span className="about-label">Данные приложения</span>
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
                    Открыть рабочую папку
                  </button>
                  {appInfo?.userData ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void window.api.openPath(appInfo.userData)}
                    >
                      <Server size={16} />
                      Папка данных
                    </button>
                  ) : null}
                </div>
                <div className="update-card">
                  <div className="update-card-head">
                    <RefreshCw size={16} />
                    Обновления
                  </div>
                  <div className="update-card-status">{updateStatusText(updateStatus)}</div>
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
                      Проверить обновления
                    </button>
                    {updateStatus.state === 'downloaded' ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={() => void onInstallUpdate()}
                      >
                        Перезапустить и обновить
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="info-box">
                  Ключи API хранятся локально и шифруются средствами Windows. Приложение не
                  отправляет их никуда, кроме выбранного вами провайдера.
                </div>
              </section>
            ) : null}

            {error ? <div className="inline-error">{error}</div> : null}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? <Loader2 size={17} className="spin" /> : <Check size={17} />}
            Сохранить
          </button>
        </div>
      </div>
    </div>
  )
}
