import { useState } from 'react'
import { Check, Eye, EyeOff, Loader2, RefreshCw, ServerCog, X } from 'lucide-react'
import { PROVIDER_PRESETS, getProviderPreset } from '../../../shared/providers'
import type { ProviderSettings, ProviderTestResult } from '../../../shared/types'
import { errorText } from '../utils'

interface Props {
  value: ProviderSettings
  onChange: (value: ProviderSettings) => void
  compact?: boolean
}

export function ProviderFields({ value, onChange, compact }: Props): React.JSX.Element {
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
      const list = await window.api.listModels(value)
      setModels(list)
      if (!list.length) setLocalError('Сервер не вернул список моделей. Впишите название вручную.')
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
      const result = await window.api.testProvider(value)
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
        <span className="field-label">Провайдер</span>
        <select value={value.presetId} onChange={(event) => selectPreset(event.target.value)}>
          {PROVIDER_PRESETS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>

      {preset.hint ? <div className="field-hint">{preset.hint}</div> : null}

      {value.presetId === 'custom' ? (
        <label className="field">
          <span className="field-label">Адрес API (base URL)</span>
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
          Ключ API
          {!preset.requiresKey ? <span className="field-optional"> — необязательно</span> : null}
        </span>
        <div className="input-with-button">
          <input
            type={showKey ? 'text' : 'password'}
            value={value.apiKey}
            placeholder={preset.requiresKey ? 'Вставьте ключ…' : 'Можно оставить пустым'}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => update({ apiKey: event.target.value })}
          />
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            title={showKey ? 'Скрыть ключ' : 'Показать ключ'}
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
            Где взять ключ?
          </button>
        ) : null}
      </label>

      <label className="field">
        <span className="field-label">Модель</span>
        <div className="input-with-button">
          <input
            type="text"
            value={value.model}
            list={`models-${value.presetId}`}
            placeholder="Название модели"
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
            Список
          </button>
        </div>
        {suggestedModels.length && !models.length ? (
          <div className="field-hint">
            Можно выбрать из подсказки или вписать название вручную.
          </div>
        ) : null}
      </label>

      {!compact ? (
        <details className="advanced">
          <summary>Дополнительно</summary>
          <label className="field">
            <span className="field-label">Адрес API (base URL)</span>
            <input
              type="text"
              value={value.baseUrl}
              spellCheck={false}
              onChange={(event) => update({ baseUrl: event.target.value })}
            />
          </label>
          <label className="field">
            <span className="field-label">
              Творческость: {value.temperature.toFixed(2)}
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
              Меньше — точнее и суше, больше — живее и свободнее.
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
          Проверить подключение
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
