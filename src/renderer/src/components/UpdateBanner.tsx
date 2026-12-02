import { Download, X } from 'lucide-react'
import type { UpdateStatus } from '../../../shared/types'

interface Props {
  status: UpdateStatus
  onInstall: () => void
  onDismiss: () => void
}

export function UpdateBanner({ status, onInstall, onDismiss }: Props): React.JSX.Element | null {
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
            ? `Обновление ${status.version ?? ''} готово`
            : `Скачивается обновление ${status.version ?? ''}`}
        </div>
        <div className="update-sub">
          {ready
            ? 'Перезапустите приложение, чтобы установить новую версию.'
            : status.state === 'available'
              ? 'Начинаю загрузку…'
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
          Перезапустить
        </button>
      ) : null}
      <button
        type="button"
        className="btn btn-icon btn-ghost"
        onClick={onDismiss}
        title="Скрыть"
      >
        <X size={17} />
      </button>
    </div>
  )
}
