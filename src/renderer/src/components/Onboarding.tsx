import { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet,
  Wrench
} from 'lucide-react'
import type { AppSettings, ProviderPresetId, ProviderSettings } from '../../../shared/types'
import { defaultProviderForPreset, getProviderPreset } from '../../../shared/providers'
import {
  getProviderAdvice,
  RU_GROUPS,
  WORLD_GROUPS,
  type OnboardingRegion
} from '../../../shared/onboarding'
import { errorText } from '../utils'
import { useI18n } from '../i18n'
import { Logo } from './Logo'
import { ProviderFields } from './ProviderFields'

interface Props {
  settings: AppSettings
  onDone: (settings: AppSettings) => void
}

type Step = 'mode' | 'region' | 'choose' | 'configure'

const PRO_PROVIDERS: ProviderPresetId[] = [
  'opencode-go',
  'github-copilot',
  'aitunnel',
  'provod',
  'yandexgpt',
  'gigachat-cloud',
  'openai-chatgpt',
  'openai',
  'openrouter-oauth',
  'custom'
]

export function Onboarding({ settings, onDone }: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const L = (ru: string, en: string): string => (locale === 'en' ? en : ru)
  const [provider, setProvider] = useState<ProviderSettings>(settings.provider)
  const [step, setStep] = useState<Step>('mode')
  const [mode, setMode] = useState<'simple' | 'pro'>('simple')
  const [region, setRegion] = useState<OnboardingRegion | null>(null)
  const [switching, setSwitching] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const preset = getProviderPreset(provider.presetId)
  const advice = getProviderAdvice(provider.presetId)
  const effectiveAuth: 'oauth' | 'apiKey' =
    provider.authMethod === 'oauth'
      ? 'oauth'
      : preset.oauth && !provider.apiKey.trim()
        ? 'oauth'
        : provider.authMethod ?? (preset.oauth ? 'oauth' : 'apiKey')
  const oauthSelected = Boolean(preset.oauth && effectiveAuth === 'oauth')
  const keyMissing = oauthSelected
    ? !provider.oauth?.accessToken
    : preset.requiresKey &&
      !provider.apiKey.trim() &&
      !/localhost|127\.0\.0\.1/.test(provider.baseUrl)

  const choosePreset = async (id: ProviderPresetId): Promise<void> => {
    setError('')
    setSwitching(true)
    try {
      const switched = await window.api.switchProvider(id)
      const nextPreset = getProviderPreset(id)
      if (nextPreset.oauth && !switched.oauth?.accessToken && !switched.apiKey.trim()) {
        setProvider({ ...switched, authMethod: 'oauth' })
      } else {
        setProvider(switched)
      }
    } catch {
      setProvider(defaultProviderForPreset(id))
    } finally {
      setSwitching(false)
      setStep('configure')
    }
  }

  const finish = async (skip = false): Promise<void> => {
    setError('')
    if (!skip && keyMissing) {
      setError(
        oauthSelected
          ? t('Сначала войдите в аккаунт провайдера.')
          : t('Вставьте ключ API — без него помощник не сможет отвечать.')
      )
      return
    }
    if (!skip && !provider.model.trim()) {
      setError(t('Укажите название модели.'))
      return
    }
    setBusy(true)
    try {
      const saved = await window.api.saveSettings({
        provider: skip ? settings.provider : { ...provider, authMethod: effectiveAuth },
        workspace: settings.workspace,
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

  const back = (): void => {
    setError('')
    if (step === 'configure' && mode === 'pro') {
      setStep('mode')
    } else if (step === 'configure') {
      setStep('choose')
    } else if (step === 'choose') {
      setStep('region')
    } else if (step === 'region') {
      setStep('mode')
    }
  }

  const showFooterStart = step === 'configure'

  return (
    <div className="onboarding">
      <div className="onboarding-card">
        <div className="onboarding-header">
          <Logo size={52} />
          <div>
            <h1>
              {step === 'mode'
                ? L('Давайте настроим помощника', "Let's set up Assistant")
                : step === 'region'
                  ? L('Где вы живёте?', 'Where do you live?')
                  : step === 'choose'
                    ? L('Выберите вариант', 'Choose an option')
                    : (locale === 'en' ? preset.nameEn ?? preset.name : preset.name)}
            </h1>
            <p>
              {step === 'mode'
                ? L(
                    'Выберите простой режим или профи-настройку — потом всё можно изменить в настройках.',
                    'Pick simple setup or pro configuration — everything can be changed later in Settings.'
                  )
                : step === 'region'
                  ? L(
                      'От этого зависят доступные подписки и способы оплаты. VPN не обязателен.',
                      'This decides which subscriptions and payment methods we recommend. No VPN required.'
                    )
                  : step === 'choose'
                    ? L(
                        'Рекомендуемые варианты уже собраны — выберите подходящий.',
                        'Curated options are ready — pick the one that fits you.'
                      )
                    : L(
                        'Один раз вставляем ключ или входим в аккаунт — дальше просто общаемся.',
                        'Paste a key or sign in once — then just chat.'
                      )}
            </p>
          </div>
        </div>

        {step === 'mode' ? (
          <div className="wizard-section">
            <div className="wizard-mode-grid">
              <button
                type="button"
                className="wizard-choice recommended"
                onClick={() => {
                  setMode('simple')
                  setStep('region')
                }}
              >
                <div className="wizard-choice-icon">
                  <UserRound size={25} />
                </div>
                <div className="wizard-choice-text">
                  <strong>{L('Для не шарящих в ПК', "I'm not a tech person")}</strong>
                  <span>
                    {L(
                      'Два простых вопроса — покажем готовые варианты, подскажем, где взять ключ и как пополнить, и всё настроим.',
                      'Two simple questions — we show ready-made options, explain where to get a key and how to top up.'
                    )}
                  </span>
                </div>
                <ArrowRight size={18} />
              </button>
              <button
                type="button"
                className="wizard-choice"
                onClick={() => {
                  setMode('pro')
                  setStep('configure')
                }}
              >
                <div className="wizard-choice-icon">
                  <Wrench size={25} />
                </div>
                <div className="wizard-choice-text">
                  <strong>{L('Профи', 'Pro setup')}</strong>
                  <span>
                    {L(
                      'Все провайдеры, свои base URL, температура, окно контекста и тонкая настройка.',
                      'All providers, custom base URLs, temperature, context window and fine-tuning.'
                    )}
                  </span>
                </div>
                <ArrowRight size={18} />
              </button>
            </div>
            <div className="wizard-feature-strip">
              <span>
                <ShieldCheck size={15} />{' '}
                {L('Ключи шифруются на этом ПК', 'Keys are encrypted on this PC')}
              </span>
              <span>
                <Sparkles size={15} />{' '}
                {L('25+ провайдеров и локальные модели', '25+ providers and local models')}
              </span>
              <span>
                <Wallet size={15} />{' '}
                {L('Оплата картой РФ, СБП или зарубежной картой', 'Pay by Russian card, SBP or foreign card')}
              </span>
            </div>
          </div>
        ) : null}

        {step === 'region' ? (
          <div className="wizard-section">
            <div className="wizard-region-grid">
              <button
                type="button"
                className="wizard-choice recommended"
                onClick={() => {
                  setRegion('ru')
                  setStep('choose')
                }}
              >
                <div className="wizard-choice-icon">
                  <MapPin size={25} />
                </div>
                <div className="wizard-choice-text">
                  <strong>{L('В России', 'In Russia')}</strong>
                  <span>
                    {L(
                      'Русские нейросети (YandexGPT, GigaChat), посредники в рублях (AI Tunnel, Provod AI), OpenCode Go и GitHub Copilot — всё работает без VPN.',
                      'Russian models (YandexGPT, GigaChat), ruble intermediaries (AI Tunnel, Provod AI), OpenCode Go and GitHub Copilot — all work without a VPN.'
                    )}
                  </span>
                </div>
                <ArrowRight size={18} />
              </button>
              <button
                type="button"
                className="wizard-choice"
                onClick={() => {
                  setRegion('world')
                  setStep('choose')
                }}
              >
                <div className="wizard-choice-icon">
                  <Globe size={25} />
                </div>
                <div className="wizard-choice-text">
                  <strong>{L('Не в России / есть VPN', 'Outside Russia / have a VPN')}</strong>
                  <span>
                    {L(
                      'ChatGPT по уже оплаченной подписке (нужен VPN) или PAYG: OpenAI API, OpenRouter, DeepSeek, AI Tunnel, Provod AI.',
                      'ChatGPT with an existing subscription (VPN needed) or PAYG: OpenAI API, OpenRouter, DeepSeek, AI Tunnel, Provod AI.'
                    )}
                  </span>
                </div>
                <ArrowRight size={18} />
              </button>
            </div>
          </div>
        ) : null}

        {step === 'choose' ? (
          <div className="wizard-section wizard-groups">
            {(region === 'ru' ? RU_GROUPS : WORLD_GROUPS).map((group) => (
              <div className="wizard-group" key={group.id}>
                <h3>{L(group.title, group.titleEn)}</h3>
                <div className="wizard-options">
                  {group.options.map((option) => (
                    <button
                      key={`${group.id}-${option.presetId}`}
                      type="button"
                      className={`wizard-option ${option.recommended ? 'recommended' : ''}`}
                      disabled={switching}
                      onClick={() => void choosePreset(option.presetId)}
                    >
                      <div className="wizard-option-head">
                        <strong>{L(option.title, option.titleEn)}</strong>
                        <span className="wizard-badges">
                          {option.recommended ? (
                            <span className="wizard-badge accent">
                              {L('Рекомендуем', 'Recommended')}
                            </span>
                          ) : null}
                          {option.badge ? (
                            <span className="wizard-badge">
                              {L(option.badge, option.badgeEn ?? option.badge)}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <span className="wizard-option-desc">
                        {L(option.description, option.descriptionEn)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {step === 'configure' ? (
          <div className="wizard-section">
            {mode === 'simple' && region ? (
              <div className="wizard-picked">
                <span>
                  {L('Выбранный вариант:', 'Selected option:')}{' '}
                  <strong>{locale === 'en' ? preset.nameEn ?? preset.name : preset.name}</strong>
                </span>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setStep('choose')}
                >
                  {L('Изменить', 'Change')}
                </button>
              </div>
            ) : null}

            <div className="onboarding-section">
              <div className="section-title">
                <span className="section-number">1</span>
                <KeyRound size={18} />
                {t('Модель и ключ')}
              </div>
              <ProviderFields value={provider} onChange={setProvider} compact={mode === 'simple'} />
            </div>

            {advice ? (
              <div className="wizard-advice">
                <h3>
                  {L(
                    'Как получить доступ и пополнить',
                    'How to get access and top up'
                  )}
                </h3>
                <ol>
                  {(locale === 'en' ? advice.stepsEn : advice.steps).map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ol>
                {advice.links.length ? (
                  <div className="wizard-links">
                    {advice.links.map((link) => (
                      <button
                        key={link.url}
                        type="button"
                        className="link-button"
                        onClick={() => void window.api.openExternal(link.url)}
                      >
                        <ExternalLink size={13} /> {locale === 'en' ? link.labelEn : link.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                {advice.recommended?.length ? (
                  <ul className="wizard-bullets">
                    {(locale === 'en'
                      ? advice.recommendedEn ?? advice.recommended
                      : advice.recommended
                    ).map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <div className="wizard-tips">
              <h3>{L('Рекомендуемые настройки', 'Recommended settings')}</h3>
              <ul className="wizard-bullets">
                <li>
                  {L(
                    'Температура 0.4 — баланс точности и живости. Для кода и документов 0.2, для идей 0.7.',
                    'Temperature 0.4 balances accuracy and liveliness. Use 0.2 for code and documents, 0.7 for ideas.'
                  )}
                </li>
                <li>
                  {L(
                    'Окно контекста оставляйте пустым — определится автоматически по модели.',
                    'Leave the context window empty — it is detected automatically from the model.'
                  )}
                </li>
                <li>
                  {L(
                    'После ввода ключа нажмите «Список» и «Проверить подключение».',
                    'After entering a key, click “List” and “Check connection”.'
                  )}
                </li>
                <li>
                  {L(
                    'Для агента выбирайте модели с поддержкой инструментов: GPT-5.x, Claude, DeepSeek, Qwen, Kimi.',
                    'For the agent, pick tool-capable models: GPT-5.x, Claude, DeepSeek, Qwen, Kimi.'
                  )}
                </li>
                {mode === 'pro' ? (
                  <li>
                    {L(
                      'В «Дополнительно» можно изменить base URL, температуру и лимит контекста.',
                      'In “Advanced” you can change the base URL, temperature and context limit.'
                    )}
                  </li>
                ) : null}
              </ul>
            </div>

            {mode === 'pro' ? (
              <div className="wizard-tips">
                <h3>{L('Куда пополнять и где брать ключи', 'Where to top up and get keys')}</h3>
                <div className="wizard-links">
                  {PRO_PROVIDERS.map((id) => {
                    const item = getProviderPreset(id)
                    const url = item.keyUrl ?? item.topUpUrl
                    if (!url) return null
                    return (
                      <button
                        key={id}
                        type="button"
                        className="chip-link"
                        onClick={() => void window.api.openExternal(url)}
                      >
                        {locale === 'en' ? item.nameEn ?? item.name : item.name}
                      </button>
                    )
                  })}
                </div>
                <p className="field-hint">
                  {L(
                    'Для AI Tunnel и Provod AI можно также выбрать «Свой сервер (OpenAI-совместимый)» и подставить base URL кнопками-примерами в поле адреса.',
                    'For AI Tunnel and Provod AI you can also pick “Custom server (OpenAI-compatible)” and fill the base URL with the example buttons.'
                  )}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="info-box">
          {t(
            'Папка не обязательна: помощник сразу готов к чату. Документы будут сохраняться в «Документы\\Assistant», а папку можно изменить позже в настройках.'
          )}
        </div>

        {error ? <div className="inline-error">{error}</div> : null}

        <div className="onboarding-footer">
          <div className="privacy-note">
            <ShieldCheck size={16} />
            {t('Ключ хранится только на этом компьютере в зашифрованном виде.')}
          </div>
          <div className="onboarding-actions">
            {step !== 'mode' ? (
              <button type="button" className="btn btn-ghost" onClick={back}>
                <ArrowLeft size={16} /> {L('Назад', 'Back')}
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost" onClick={() => void finish(true)}>
              {t('Настроить позже')}
            </button>
            {showFooterStart ? (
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
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
