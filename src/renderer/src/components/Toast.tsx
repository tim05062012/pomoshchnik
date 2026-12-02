import { useEffect } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

export type ToastKind = 'success' | 'error' | 'info'

interface Props {
  message: string
  kind: ToastKind
  onClose: () => void
}

export function Toast({ message, kind, onClose }: Props): React.JSX.Element {
  useEffect(() => {
    const timer = window.setTimeout(onClose, kind === 'error' ? 7000 : 3500)
    return () => window.clearTimeout(timer)
  }, [message, kind, onClose])

  const Icon = kind === 'success' ? CheckCircle2 : kind === 'error' ? AlertCircle : Info

  return (
    <div className={`toast ${kind}`} role="status">
      <Icon size={19} />
      <span>{message}</span>
      <button type="button" onClick={onClose} aria-label="Закрыть">
        <X size={15} />
      </button>
    </div>
  )
}
