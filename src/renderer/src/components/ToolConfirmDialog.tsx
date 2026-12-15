import { AlertTriangle, MousePointer2, Terminal } from 'lucide-react'
import type { ToolConfirmRequest } from '../../../shared/types'
import { useI18n } from '../i18n'

interface Props {
  request: ToolConfirmRequest
  onAnswer: (allowed: boolean) => void
}

export function ToolConfirmDialog({ request, onAnswer }: Props): React.JSX.Element {
  const { t } = useI18n()
  const computer = request.kind === 'computer'
  const Icon = computer ? MousePointer2 : Terminal
  return (
    <div className="modal-backdrop">
      <div className="modal tool-confirm" role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>
            <Icon size={18} />{' '}
            {t(computer ? 'Разрешить управление компьютером?' : 'Выполнить команду?')}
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
            {t(
              computer
                ? 'Ассистент сможет нажимать кнопки, вводить текст и открывать окна на этом компьютере.'
                : 'Агент сможет выполнить эту команду на компьютере от вашего имени.'
            )}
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
