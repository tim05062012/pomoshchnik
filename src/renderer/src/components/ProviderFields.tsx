import { useState } from 'react'
import { Check, Eye, EyeOff, Loader2, RefreshCw, ServerCog, X } from 'lucide-react'
import { PROVIDER_PRESETS, getProviderPreset } from '../../../shared/providers'
import type { ProviderSettings, ProviderTestResult } from '../../../shared/types'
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
  const [models, setModels] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null)
  const [localError, setLocalError] = useState('')

  const preset = getProviderPreset(value.presetId)
  const suggestedModels = models.length ? models : preset.models

  const update = (patch: Partial<ProviderSettings>): void => {
    onChange({ ...value, ...patch })
    setTestResult(null)
  }

  const selectPreset = (id: string): void => {
    const next = getProviderPreset(id as ProviderSettings['presetId'])
    onChange({
      ...value,
      presetId: next.id,
      baseUrl: next.baseUrl,
      model: next.models[0] ?? value.model
    })
    setModels([])
    setTestResult(null)
  }

  const loadModels = async (): Promise<void> => {
    setLoadingModels(true)
    setLocalError('')
    try {
      const list = await window.api.listModels(value, locale)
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

  const test = async (): Promise<void> => {
    setTesting(true)
    setLocalError('')
    try {
      const result = await window.api.testProvider(value, locale)
      setTestResult(result)
    } catch (error) {
      setTestResult({ ok: false, message: errorText(error) })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="provider-fields">
      <label className="field">
        <span className="field-label">{t('Провайдер')}</span>
        <select value={value.presetId} onChange={(event) => selectPreset(event.target.value)}>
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

      {value.presetId === 'custom' ? (
        <label className="field">
          <span className="field-label">{t('Адрес API (base URL)')}</span>
          <input
            type="text"
            value={value.baseUrl}
            placeholder="https://api.example.com/v1"
            onChange={(event) => update({ baseUrl: event.target.value })}
          />
        </label>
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
        {preset.keyUrl ? (
          <button
            type="button"
            className="link-button"
            onClick={() => void window.api.openExternal(preset.keyUrl!)}
          >
            {t('Где взять ключ?')}
          </button>
        ) : null}
      </label>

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
            <span className="test-latency">{testResult.latencyMs} мс</span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
