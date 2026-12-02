import { useState } from 'react'
import { Check, ChevronDown, Loader2, X } from 'lucide-react'
import type { ToolCallView } from '../../../shared/types'
import { useI18n } from '../i18n'
import { FileCard } from './FileCard'

interface Props {
  call: ToolCallView
  onNotify?: (text: string, kind?: 'success' | 'error' | 'info') => void
}

function shortSummary(summary: string): string {
  const firstLine = summary.split('\n').find((line) => line.trim()) ?? summary
  return firstLine.length > 90 ? firstLine.slice(0, 89).trimEnd() + '…' : firstLine
}

export function ToolActivity({ call, onNotify }: Props): React.JSX.Element {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const running = call.status === 'running'
  const failed = call.status === 'error'

  return (
    <div className={`tool ${call.status}`}>
      <button type="button" className="tool-head" onClick={() => setOpen((value) => !value)}>
        <span className="tool-state">
          {running ? (
            <Loader2 size={16} className="spin" />
          ) : failed ? (
            <X size={16} />
          ) : (
            <Check size={16} />
          )}
        </span>
        <span className="tool-label">{call.label}</span>
        {!running && call.summary ? (
          <span className="tool-summary">{shortSummary(call.summary)}</span>
        ) : null}
        <ChevronDown size={16} className={`tool-chevron ${open ? 'rotated' : ''}`} />
      </button>

      {open ? (
        <div className="tool-body">
          {call.args && Object.keys(call.args).length ? (
            <div className="tool-section">
              <div className="tool-section-title">{t('Параметры')}</div>
              <pre>{JSON.stringify(call.args, null, 2)}</pre>
            </div>
          ) : null}
          {call.summary ? (
            <div className="tool-section">
              <div className="tool-section-title">
                {failed ? t('Ошибка') : t('Результат')}
              </div>
              <pre>{call.summary.slice(0, 6000)}</pre>
            </div>
          ) : null}
        </div>
      ) : null}

      {call.files?.length ? (
        <div className="tool-files">
          {call.files.map((file) => (
            <FileCard key={file.path} file={file} onNotify={onNotify} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
