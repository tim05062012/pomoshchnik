import { useState } from 'react'
import { ArrowRight, FolderOpen, KeyRound, Loader2, ShieldCheck } from 'lucide-react'
import type { AppSettings, ProviderSettings } from '../../../shared/types'
import { getProviderPreset } from '../../../shared/providers'
import { errorText } from '../utils'
import { useI18n } from '../i18n'
import { Logo } from './Logo'
import { ProviderFields } from './ProviderFields'

interface Props {
  settings: AppSettings
  onDone: (settings: AppSettings) => void
  onLocaleChange: (locale: 'ru' | 'en') => void
}

export function Onboarding({ settings, onDone, onLocaleChange }: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [provider, setProvider] = useState<ProviderSettings>(settings.provider)
  const [workspace, setWorkspace] = useState(settings.workspace)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const preset = getProviderPreset(provider.presetId)
  const keyMissing =
    preset.requiresKey &&
    !provider.apiKey.trim() &&
    !/localhost|127\.0\.0\.1/.test(provider.baseUrl)

  const pickFolder = async (): Promise<void> => {
    const selected = await window.api.pickWorkspace()
    if (selected) setWorkspace(selected)
  }

  const finish = async (skip = false): Promise<void> => {
    setError('')
    if (!skip && keyMissing) {
      setError(t('Вставьте ключ API — без него помощник не сможет отвечать.'))
      return
    }
    if (!skip && !provider.model.trim()) {
      setError(t('Укажите название модели.'))
      return
    }
    setBusy(true)
    try {
      const saved = await window.api.saveSettings({
        provider: skip ? settings.provider : provider,
        workspace,
        ui: settings.ui,
        onboardingDone: true
      })
      onDone(saved)
    } catch (issue) {
      setError(errorText(issue))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="onboarding">
      <div className="onboarding-card">
        <div className="onboarding-header">
          <Logo size={52} />
          <div>
            <h1>{t('Давайте настроим помощника')}</h1>
            <p>{t('Один раз вставляем ключ — дальше просто общаемся.')}</p>
          </div>
          <div className="onboarding-lang">
            <button
              type="button"
              className={locale === 'ru' ? 'active' : ''}
              onClick={() => onLocaleChange('ru')}
            >
              RU
            </button>
            <button
              type="button"
              className={locale === 'en' ? 'active' : ''}
              onClick={() => onLocaleChange('en')}
            >
              EN
            </button>
          </div>
        </div>

        <div className="onboarding-section">
          <div className="section-title">
            <span className="section-number">1</span>
            <KeyRound size={18} />
            {t('Модель и ключ')}
          </div>
          <ProviderFields value={provider} onChange={setProvider} compact />
        </div>

        <div className="onboarding-section">
          <div className="section-title">
            <span className="section-number">2</span>
            <FolderOpen size={18} />
            {t('Куда сохранять файлы')}
          </div>
          <div className="folder-picker">
            <div className="folder-path" title={workspace}>
              {workspace}
            </div>
            <button type="button" className="btn btn-secondary" onClick={() => void pickFolder()}>
              {t('Изменить')}
            </button>
          </div>
          <div className="field-hint">
            {t('Здесь будут появляться презентации, таблицы и документы, которые создаст помощник.')}
          </div>
        </div>

        {error ? <div className="inline-error">{error}</div> : null}

        <div className="onboarding-footer">
          <div className="privacy-note">
            <ShieldCheck size={16} />
            {t('Ключ хранится только на этом компьютере в зашифрованном виде.')}
          </div>
          <div className="onboarding-actions">
            <button type="button" className="btn btn-ghost" onClick={() => void finish(true)}>
              {t('Настроить позже')}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-large"
              onClick={() => void finish(false)}
              disabled={busy}
            >
              {busy ? <Loader2 size={18} className="spin" /> : null}
              {t('Начать')}
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
