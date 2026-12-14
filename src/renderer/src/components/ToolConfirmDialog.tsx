import { AlertTriangle, Terminal } from 'lucide-react'
import type { ToolConfirmRequest } from '../../../shared/types'
import { useI18n } from '../i18n'

interface Props {
  request: ToolConfirmRequest
  onAnswer: (allowed: boolean) => void
}

export function ToolConfirmDialog({ request, onAnswer }: Props): React.JSX.Element {
  const { t } = useI18n()
  return (
    <div className="modal-backdrop">
      <div className="modal tool-confirm" role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>
            <Terminal size={18} /> {t('Выполнить команду?')}
          </h2>
        </div>
        <div className="tool-confirm-body">
          {request.reason ? (
            <div className="tool-confirm-risk">
              <AlertTriangle size={16} /> {request.reason}
            </div>
          ) : null}
          <pre className="tool-confirm-command">{request.command}</pre>
          <div className="tool-confirm-cwd">{request.cwd}</div>
          <p className="tool-confirm-hint">
            {t('Агент сможет выполнить эту команду на компьютере от вашего имени.')}
          </p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={() => onAnswer(false)}>
            {t('Запретить')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onAnswer(true)}>
            {t('Разрешить')}
          </button>
        </div>
      </div>
    </div>
  )
}
