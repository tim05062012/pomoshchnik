import { File, FileSpreadsheet, FileText, Image as ImageIcon, Presentation, X } from 'lucide-react'
import type { AttachmentRef } from '../../../shared/types'
import { useI18n } from '../i18n'

const LABEL: Record<string, string> = {
  image: 'Изображение',
  pdf: 'PDF',
  docx: 'Word',
  xlsx: 'Excel',
  pptx: 'PowerPoint',
  text: 'Текст',
  other: 'Файл'
}

function Icon({ kind }: { kind: string }): React.JSX.Element {
  if (kind === 'image') return <ImageIcon size={18} />
  if (kind === 'xlsx') return <FileSpreadsheet size={18} />
  if (kind === 'pptx') return <Presentation size={18} />
  if (kind === 'docx' || kind === 'pdf' || kind === 'text') return <FileText size={18} />
  return <File size={18} />
}

interface ChipProps {
  attachment: AttachmentRef
  onRemove?: (id: string) => void
}

export function AttachmentChip({ attachment, onRemove }: ChipProps): React.JSX.Element {
  const { t, formatBytes } = useI18n()
  return (
    <div className={`attachment-chip kind-${attachment.kind}`} title={attachment.name}>
      <span className="attachment-icon">
        <Icon kind={attachment.kind} />
      </span>
      <span className="attachment-text">
        <span className="attachment-name">{attachment.name}</span>
        <span className="attachment-meta">
          {t(LABEL[attachment.kind] ?? 'Файл')} · {formatBytes(attachment.size)}
        </span>
      </span>
      {onRemove ? (
        <button
          type="button"
          className="attachment-remove"
          aria-label={t('Убрать {name}', { name: attachment.name })}
          onClick={() => onRemove(attachment.id)}
        >
          <X size={14} />
        </button>
      ) : null}
    </div>
  )
}
