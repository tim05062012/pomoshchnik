import { useEffect, useState } from 'react'
import {
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  ServerCog,
  ShieldCheck,
  X
} from 'lucide-react'
import { PROVIDER_PRESETS, getProviderPreset } from '../../../shared/providers'
import { formatTokens, resolveModelInfo } from '../../../shared/models'
import type {
  ModelInfo,
  OAuthStartResult,
  ProviderSettings,
  ProviderTestResult
} from '../../../shared/types'
import { errorText } from '../utils'
import { useI18n } from '../i18n'

interface Props {
  value: ProviderSettings
  onChange: (value: ProviderSettings) => void
  compact?: boolean
}

export function ProviderFields({ value, onChange, compact }: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [showKey, setShowKey] = useState(false)
  const [models, setModels] = useState<ModelInfo[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null)
  const [localError, setLocalError] = useState('')
  const [oauthBusy, setOauthBusy] = useState(false)
  const [oauthPending, setOauthPending] = useState<OAuthStartResult | null>(null)
  const [oauthCode, setOauthCode] = useState('')
  const [oauthError, setOauthError] = useState('')
  const [usage, setUsage] = useState<Record<
    string,
    { percent: number; status: string; resetsAt?: string }
  > | null>(null)
  const [usageBusy, setUsageBusy] = useState(false)

  const preset = getProviderPreset(value.presetId)
  const suggestedModels = models.length ? models.map((model) => model.id) : preset.models
  const authMethod: 'oauth' | 'apiKey' =
    value.authMethod === 'oauth'
      ? 'oauth'
      : preset.oauth && !value.apiKey.trim()
        ? 'oauth'
        : value.authMethod ?? (preset.oauth ? 'oauth' : 'apiKey')
  const yandexFolder =
    /^gpt:\/\/([^/]+)\//.exec(value.model)?.[1] ?? value.projectId ?? ''
  const effectiveProvider: ProviderSettings = { ...value, authMethod }
  const connected = Boolean(value.oauth?.accessToken)
  const selectedInfo =
    models.find((model) => model.id === value.model) ??
    resolveModelInfo({ model: value.model, override: value.contextWindow })

  useEffect(() => {
    const unsubscribe = window.api.onOAuthStatus(async (status) => {
      if (status.provider !== preset.oauth) return
      if (status.state === 'done') {
        const settings = await window.api.getSettings()
        onChange(settings.provider)
        setOauthPending(null)
        setOauthCode('')
        setOauthBusy(false)
        setOauthError('')
      } else if (status.state === 'error' && status.error !== 'Sign-in cancelled') {
        setOauthError(status.error ?? t('Не удалось войти'))
        setOauthBusy(false)
      }
    })
    return unsubscribe
  }, [onChange, preset.oauth, t])

  const update = (patch: Partial<ProviderSettings>): void => {
    onChange({ ...value, ...patch })
    setTestResult(null)
  }

  const selectPreset = async (id: string): Promise<void> => {
    const next = getProviderPreset(id as ProviderSettings['presetId'])
    setModels([])
    setTestResult(null)
    setOauthPending(null)
    setOauthError('')
    try {
      // Keep per-provider keys/tokens: persist the current profile first.
      await window.api.saveSettings({ provider: value })
      const switched = await window.api.switchProvider(next.id)
      onChange(switched)
    } catch {
      onChange({
        ...value,
        presetId: next.id,
        baseUrl: next.baseUrl,
        model: next.models[0] ?? value.model,
        authMethod: next.oauth ? 'oauth' : 'apiKey'
      })
    }
  }

  const loadModels = async (): Promise<void> => {
    setLoadingModels(true)
    setLocalError('')
    try {
      const list = await window.api.listModelDetails(effectiveProvider, locale)
      setModels(list)
      if (!list.length) {
        setLocalError(t('Сервер не вернул список моделей. Впишите название вручную.'))
      }
    } catch (error) {
      setLocalError(errorText(error))
    } finally {
      setLoadingModels(false)
    }
  }

  const loadUsage = async (): Promise<void> => {
    setUsageBusy(true)
    setLocalError('')
    try {
      const result = await window.api.getOpencodeUsage(effectiveProvider)
      setUsage(result)
      if (!result) setLocalError(t('Не удалось получить лимиты OpenCode Go'))
    } catch (error) {
      setLocalError(errorText(error))
    } finally {
      setUsageBusy(false)
    }
  }

  const test = async (): Promise<void> => {
    setTesting(true)
    setLocalError('')
    try {
      const result = await window.api.testProvider(effectiveProvider, locale)
      setTestResult(result)
    } catch (error) {
      setTestResult({ ok: false, message: errorText(error) })
    } finally {
      setTesting(false)
    }
  }

  const signIn = async (): Promise<void> => {
    setOauthBusy(true)
    setOauthError('')
    setOauthPending({ ok: true, mode: 'browser' })
    try {
      const result = await window.api.oauthStart(value.presetId)
      if (!result.ok) {
        setOauthError(result.error ?? t('Не удалось войти'))
        setOauthPending(null)
        return
      }
      if (result.mode === 'browser' && result.provider) {
        onChange(result.provider)
        setOauthPending(null)
      } else {
        setOauthPending(result)
      }
    } catch (error) {
      setOauthError(errorText(error))
      setOauthPending(null)
    } finally {
      setOauthBusy(false)
    }
  }

  const completeOAuth = async (): Promise<void> => {
    if (!oauthCode.trim()) return
    setOauthBusy(true)
    setOauthError('')
    try {
      const result = await window.api.oauthComplete(
        value.presetId,
        oauthCode.trim(),
        oauthPending?.state
      )
      if (result.ok && result.provider) {
        onChange(result.provider)
        setOauthPending(null)
        setOauthCode('')
      } else {
        setOauthError(result.error ?? t('Не удалось войти'))
      }
    } catch (error) {
      setOauthError(errorText(error))
    } finally {
      setOauthBusy(false)
    }
  }

  const signOut = async (): Promise<void> => {
    setOauthBusy(true)
    try {
      const saved = await window.api.saveSettings({
        provider: { ...value, authMethod: 'apiKey', oauth: undefined }
      })
      onChange(saved.provider)
    } finally {
      setOauthBusy(false)
    }
  }

  return (
    <div className="provider-fields">
      <label className="field">
        <span className="field-label">{t('Провайдер')}</span>
        <select
          value={value.presetId}
          onChange={(event) => void selectPreset(event.target.value)}
        >
          {PROVIDER_PRESETS.map((item) => (
            <option key={item.id} value={item.id}>
              {locale === 'en' ? item.nameEn ?? item.name : item.name}
            </option>
          ))}
        </select>
      </label>

      {(locale === 'en' ? preset.hintEn ?? preset.hint : preset.hint) ? (
        <div className="field-hint">
          {locale === 'en' ? preset.hintEn ?? preset.hint : preset.hint}
        </div>
      ) : null}

      {preset.oauth ? (
        <div className="field">
          <span className="field-label">{t('Способ входа')}</span>
          <div className="segmented">
            <button
              type="button"
              className={authMethod === 'oauth' ? 'active' : ''}
              onClick={() => update({ authMethod: 'oauth' })}
            >
              <LogIn size={15} /> {t('Аккаунт')}
            </button>
            <button
              type="button"
              className={authMethod === 'apiKey' ? 'active' : ''}
              onClick={() => update({ authMethod: 'apiKey' })}
            >
              {t('API-ключ')}
            </button>
          </div>
          {preset.oauthNote ? (
            <div className="field-hint">
              {locale === 'en'
                ? preset.oauthNoteEn ?? preset.oauthNote
                : preset.oauthNote}
            </div>
          ) : null}
        </div>
      ) : null}

      {authMethod === 'oauth' && preset.oauth ? (
        <div className="oauth-box">
          {connected ? (
            <>
              <div className="oauth-connected">
                <ShieldCheck size={18} />
                <div>
                  <div className="oauth-connected-title">
                    {t('Подключено')}
                    {value.oauth?.email ? ` · ${value.oauth.email}` : ''}
                  </div>
                  <div className="oauth-connected-sub">
                    {t('Вход через аккаунт провайдера')}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => void signOut()}
                  disabled={oauthBusy}
                >
                  <LogOut size={14} /> {t('Выйти')}
                </button>
              </div>
            </>
          ) : oauthPending?.mode === 'manual' ? (
            <div className="oauth-pending">
              <div className="oauth-pending-title">{t('Вставьте код авторизации')}</div>
              <div className="field-hint">
                {t('Откройте страницу, разрешите доступ и скопируйте код.')}
              </div>
              <div className="input-with-button">
                <input
                  type="text"
                  value={oauthCode}
                  placeholder={t('Код из браузера')}
                  onChange={(event) => setOauthCode(event.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  onClick={() => void completeOAuth()}
                  disabled={oauthBusy || !oauthCode.trim()}
                >
                  {oauthBusy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                  {t('Завершить')}
                </button>
              </div>
              {oauthPending.url ? (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => void window.api.openExternal(oauthPending.url!)}
                >
                  {t('Открыть страницу входа')}
                </button>
              ) : null}
            </div>
          ) : oauthPending?.mode === 'device' ? (
            <div className="oauth-pending">
              <div className="oauth-pending-title">{t('Введите код на странице входа')}</div>
              <div className="oauth-code">{oauthPending.userCode}</div>
              <div className="field-hint">
                {t('Страница откроется в браузере. Введите этот код и подтвердите вход.')}
              </div>
              {oauthPending.verificationUri ? (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => void window.api.openExternal(oauthPending.verificationUri!)}
                >
                  {t('Открыть страницу входа')}
                </button>
              ) : null}
              <div className="oauth-waiting">
                <Loader2 size={14} className="spin" /> {t('Ожидаю подтверждения…')}
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary oauth-signin"
              onClick={() => void signIn()}
              disabled={oauthBusy}
            >
              {oauthBusy ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <LogIn size={16} />
              )}
              {t('Войти через {provider}', {
                provider: locale === 'en' ? preset.nameEn ?? preset.name : preset.name
              })}
            </button>
          )}

          {oauthPending?.mode === 'browser' ? (
            <div className="oauth-waiting">
              <Loader2 size={14} className="spin" />{' '}
              {t('Завершите вход в открывшемся браузере…')}
            </div>
          ) : null}
          {oauthError ? <div className="inline-error">{oauthError}</div> : null}
          {oauthPending ? (
            <button
              type="button"
              className="link-button"
              onClick={() => {
                if (preset.oauth) void window.api.oauthCancel(preset.oauth)
                setOauthPending(null)
                setOauthCode('')
              }}
            >
              {t('Отменить вход')}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {value.presetId === 'custom' ? (
            <>
              <label className="field">
                <span className="field-label">{t('Адрес API (base URL)')}</span>
                <input
                  type="text"
                  value={value.baseUrl}
                  placeholder="https://api.example.com/v1"
                  onChange={(event) => update({ baseUrl: event.target.value })}
                />
                <span className="field-hint">
                  {t(
                    'Примеры: AI Tunnel — https://api.aitunnel.ru/v1 (ключ sk-aitunnel-…, пополнение от 500 ₽, без VPN); Provod AI — https://api.provod.ai/v1 (ключ sk_…, оплата в рублях).'
                  )}
                </span>
              </label>
              <div className="quick-presets">
                <span className="field-label">{t('Подставить пример')}</span>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() =>
                    update({
                      baseUrl: 'https://api.aitunnel.ru/v1',
                      model: value.model || 'deepseek-v4.1-flash'
                    })
                  }
                >
                  AI Tunnel
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() =>
                    update({
                      baseUrl: 'https://api.provod.ai/v1',
                      model: value.model || 'deepseek-v4.1-flash'
                    })
                  }
                >
                  Provod AI
                </button>
              </div>
            </>
          ) : null}

          <label className="field">
            <span className="field-label">
              {t('Ключ API')}
              {!preset.requiresKey ? (
                <span className="field-optional"> — {t('необязательно')}</span>
              ) : null}
            </span>
            <div className="input-with-button">
              <input
                type={showKey ? 'text' : 'password'}
                value={value.apiKey}
                placeholder={
                  preset.requiresKey ? t('Вставьте ключ…') : t('Можно оставить пустым')
                }
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => update({ apiKey: event.target.value })}
              />
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                title={showKey ? t('Скрыть ключ') : t('Показать ключ')}
                onClick={() => setShowKey((current) => !current)}
              >
                {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {preset.keyUrl || preset.topUpUrl ? (
              <div className="field-links">
                {preset.keyUrl ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void window.api.openExternal(preset.keyUrl!)}
                  >
                    {t('Где взять ключ?')}
                  </button>
                ) : null}
                {preset.topUpUrl ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void window.api.openExternal(preset.topUpUrl!)}
                  >
                    {t('Пополнить баланс / тарифы')}
                  </button>
                ) : null}
              </div>
            ) : null}
          </label>
        </>
      )}

      {preset.id === 'opencode-go' ? (
        <div className="field">
          <span className="field-label">{t('Лимиты OpenCode Go')}</span>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={
              !(value.authMethod === 'oauth' || authMethod === 'oauth'
                ? value.oauth?.accessToken
                : value.apiKey.trim()) || usageBusy
            }
            onClick={() => void loadUsage()}
          >
            {usageBusy ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <RefreshCw size={15} />
            )}
            {t('Проверить лимиты')}
          </button>
          {usage ? (
            <div className="usage-list">
              {(['rolling', 'weekly', 'monthly'] as const).map((key) => {
                const meter = usage[key]
                if (!meter) return null
                const label =
                  key === 'rolling'
                    ? t('5 часов')
                    : key === 'weekly'
                      ? t('Неделя')
                      : t('Месяц')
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
          ) : null}
        </div>
      ) : null}

      {preset.id === 'yandexgpt' ? (
        <label className="field">
          <span className="field-label">{t('Folder ID (каталог Yandex Cloud)')}</span>
          <input
            type="text"
            value={yandexFolder === '<folder_id>' ? '' : yandexFolder}
            placeholder="b1g..."
            spellCheck={false}
            onChange={(event) => {
              const folder = event.target.value.trim()
              const modelName =
                /^gpt:\/\/[^/]+\/(.+)$/.exec(value.model.trim())?.[1] ?? 'yandexgpt-5.1'
              update({
                projectId: folder,
                model: `gpt://${folder || '<folder_id>'}/${modelName}`
              })
            }}
          />
          <span className="field-hint">
            {t(
              'Folder ID из настроек каталога. Модель примет вид gpt://<folder_id>/yandexgpt-5.1.'
            )}
          </span>
        </label>
      ) : null}

      <label className="field">
        <span className="field-label">{t('Модель')}</span>
        <div className="input-with-button">
          <input
            type="text"
            value={value.model}
            list={`models-${value.presetId}`}
            placeholder={t('Название модели')}
            spellCheck={false}
            onChange={(event) => update({ model: event.target.value })}
          />
          <datalist id={`models-${value.presetId}`}>
            {suggestedModels.map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => void loadModels()}
            disabled={loadingModels || !value.baseUrl}
          >
            {loadingModels ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
            {t('Список')}
          </button>
        </div>
        {suggestedModels.length && !models.length ? (
          <div className="field-hint">
            {t('Можно выбрать из подсказки или вписать название вручную.')}
          </div>
        ) : null}
        {value.model ? (
          <div className="field-hint">
            {t('Окно контекста: {tokens} токенов ({source})', {
              tokens: formatTokens(selectedInfo.contextWindow),
              source:
                selectedInfo.source === 'manual'
                  ? t('задано вручную')
                  : selectedInfo.source === 'provider'
                    ? t('получено от провайдера')
                    : t('из встроенного списка')
            })}
          </div>
        ) : null}
      </label>

      {!compact ? (
        <details className="advanced">
          <summary>{t('Дополнительно')}</summary>
          <label className="field">
            <span className="field-label">{t('Адрес API (base URL)')}</span>
            <input
              type="text"
              value={value.baseUrl}
              spellCheck={false}
              onChange={(event) => update({ baseUrl: event.target.value })}
            />
          </label>
          <label className="field">
            <span className="field-label">
              {t('Творческость: {value}', { value: value.temperature.toFixed(2) })}
            </span>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.05}
              value={value.temperature}
              onChange={(event) => update({ temperature: Number(event.target.value) })}
            />
            <span className="field-hint">
              {t('Меньше — точнее и суше, больше — живее и свободнее.')}
            </span>
          </label>
          <label className="field">
            <span className="field-label">{t('Окно контекста (токенов)')}</span>
            <input
              type="number"
              min={1000}
              step={1000}
              value={value.contextWindow ?? ''}
              placeholder={formatTokens(
                resolveModelInfo({ model: value.model }).contextWindow
              )}
              onChange={(event) => {
                const parsed = Number(event.target.value)
                update({
                  contextWindow:
                    event.target.value && Number.isFinite(parsed) && parsed >= 1000
                      ? Math.round(parsed)
                      : undefined
                })
              }}
            />
            <span className="field-hint">
              {t(
                'Оставьте пустым — приложение определит размер автоматически и возьмёт из списка модели, если провайдер не сообщает его.'
              )}
            </span>
          </label>
        </details>
      ) : null}

      <div className="provider-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void test()}
          disabled={testing}
        >
          {testing ? <Loader2 size={16} className="spin" /> : <ServerCog size={16} />}
          {t('Проверить подключение')}
        </button>
      </div>

      {localError ? <div className="inline-error">{localError}</div> : null}
      {testResult ? (
        <div className={`test-result ${testResult.ok ? 'ok' : 'bad'}`}>
          {testResult.ok ? <Check size={16} /> : <X size={16} />}
          <span>{testResult.message}</span>
          {testResult.latencyMs ? (
            <span className="test-latency">{testResult.latencyMs} ms</span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
