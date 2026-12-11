import { useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import { PROVIDER_PRESETS } from '../../../shared/providers'
import type { AppSettings, ProviderPresetId } from '../../../shared/types'
import { useI18n } from '../i18n'

interface Props {
  settings: AppSettings
  onClose: () => void
  onPicked: (settings: AppSettings) => void
}

export function ModelSheet({ settings, onClose, onPicked }: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return PROVIDER_PRESETS.flatMap((preset) =>
      preset.models.map((model) => ({ preset, model }))
    ).filter(
      ({ preset, model }) =>
        !needle ||
        model.toLowerCase().includes(needle) ||
        preset.name.toLowerCase().includes(needle) ||
        (preset.nameEn ?? '').toLowerCase().includes(needle)
    )
  }, [query])

  const pick = async (presetId: ProviderPresetId, model: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const provider = await window.api.switchProvider(presetId)
      const saved = await window.api.saveSettings({
        provider: { ...provider, model }
      })
      onPicked(saved)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal model-sheet-desktop"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2>{t('Модель')}</h2>
          <button type="button" className="icon-button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="model-sheet-body">
          <div className="model-sheet-search">
            <Search size={16} />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('Поиск модели…')}
            />
          </div>
          <div className="model-sheet-current">
            {t('Сейчас')}: <strong>{settings.provider.model || '—'}</strong>
          </div>
          <div className="model-sheet-list">
            {rows.map(({ preset, model }) => {
              const active = settings.provider.presetId === preset.id && settings.provider.model === model
              return (
                <button
                  key={`${preset.id}:${model}`}
                  type="button"
                  className={`model-sheet-row ${active ? 'active' : ''}`}
                  disabled={busy}
                  onClick={() => void pick(preset.id, model)}
                >
                  <span className="model-sheet-name">{model}</span>
                  <span className="model-sheet-provider">
                    {locale === 'en' ? preset.nameEn ?? preset.name : preset.name}
                  </span>
                </button>
              )
            })}
            {!rows.length ? <div className="model-sheet-empty">{t('Ничего не найдено')}</div> : null}
          </div>
        </div>
      </div>
    </div>
  )
}
