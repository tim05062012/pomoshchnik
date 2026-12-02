import { useEffect } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useI18n } from '../i18n'

export type ToastKind = 'success' | 'error' | 'info'

interface Props {
  message: string
  kind: ToastKind
  onClose: () => void
}

export function Toast({ message, kind, onClose }: Props): React.JSX.Element {
  const { t } = useI18n()
  useEffect(() => {
    const timer = window.setTimeout(onClose, kind === 'error' ? 7000 : 3500)
    return () => window.clearTimeout(timer)
  }, [message, kind, onClose])

  const Icon = kind === 'success' ? CheckCircle2 : kind === 'error' ? AlertCircle : Info

  return (
    <div className={`toast ${kind}`} role="status">
      <Icon size={19} />
      <span>{message}</span>
      <button type="button" onClick={onClose} aria-label={t('Закрыть')}>
        <X size={15} />
      </button>
    </div>
  )
}
