import { useEffect, useState } from 'react'
import { formatTokens } from '../../../shared/models'
import { useI18n } from '../i18n'

interface Stats {
  chats: number
  messages: number
  inputTokens: number
  outputTokens: number
  cost: number
  model: string
}

export function UsagePanel({ model }: { model: string }): React.JSX.Element {
  const { t } = useI18n()
  const [stats, setStats] = useState<Stats | null>(null)

  useEffect(() => {
    void window.api
      .getUsageStats(model)
      .then(setStats)
      .catch(() => undefined)
  }, [model])

  return (
    <div className="field usage-panel">
      <span className="field-label">{t('Расход (оценка)')}</span>
      {stats ? (
        <div className="usage-grid">
          <div>
            <span>{t('Чатов')}</span>
            <strong>{stats.chats}</strong>
          </div>
          <div>
            <span>{t('Сообщений')}</span>
            <strong>{stats.messages}</strong>
          </div>
          <div>
            <span>{t('Токены')}</span>
            <strong>
              {formatTokens(stats.inputTokens)} / {formatTokens(stats.outputTokens)}
            </strong>
          </div>
          <div>
            <span>{t('Примерно $')}</span>
            <strong>{stats.cost < 0.01 ? '<0.01' : stats.cost.toFixed(2)}</strong>
          </div>
        </div>
      ) : (
        <span className="field-hint">{t('Считаю…')}</span>
      )}
      <span className="field-hint">
        {t('Оценка по текущей модели. Точные токены зависят от провайдера.')}
      </span>
    </div>
  )
}
