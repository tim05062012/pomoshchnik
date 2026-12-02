import { Download, X } from 'lucide-react'
import type { UpdateStatus } from '../../../shared/types'
import { useI18n } from '../i18n'

interface Props {
  status: UpdateStatus
  onInstall: () => void
  onDismiss: () => void
}

export function UpdateBanner({ status, onInstall, onDismiss }: Props): React.JSX.Element | null {
  const { t } = useI18n()
  if (!['available', 'downloading', 'downloaded'].includes(status.state)) return null

  const ready = status.state === 'downloaded'
  const percent = status.percent ?? 0

  return (
    <div className={`update-banner ${ready ? 'ready' : ''}`}>
      <div className="update-icon">
        <Download size={18} />
      </div>
      <div className="update-info">
        <div className="update-title">
          {ready
            ? t('Обновление {version} готово', { version: status.version ?? '' })
            : t('Скачивается обновление {version}', { version: status.version ?? '' })}
        </div>
        <div className="update-sub">
          {ready
            ? t('Перезапустите приложение, чтобы установить новую версию.')
            : status.state === 'available'
              ? t('Начинаю загрузку…')
              : `${percent}%`}
        </div>
        {!ready ? (
          <div className="update-progress">
            <span style={{ width: `${Math.max(percent, 3)}%` }} />
          </div>
        ) : null}
      </div>
      {ready ? (
        <button type="button" className="btn btn-primary btn-small" onClick={onInstall}>
          {t('Перезапустить')}
        </button>
      ) : null}
      <button
        type="button"
        className="btn btn-icon btn-ghost"
        onClick={onDismiss}
        title={t('Скрыть')}
      >
        <X size={17} />
      </button>
    </div>
  )
}
