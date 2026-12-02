import { ExternalLink, File, FileSpreadsheet, FileText, FolderOpen, Image as ImageIcon, Presentation } from 'lucide-react'
import type { GeneratedFile } from '../../../shared/types'
import { fileKind } from '../utils'
import { useI18n } from '../i18n'

const KIND_LABEL: Record<string, string> = {
  docx: 'Документ Word',
  xlsx: 'Таблица Excel',
  pptx: 'Презентация',
  pdf: 'PDF',
  image: 'Изображение',
  text: 'Текст',
  other: 'Файл'
}

function KindIcon({ kind }: { kind: string }): React.JSX.Element {
  if (kind === 'docx' || kind === 'pdf') return <FileText size={20} />
  if (kind === 'xlsx') return <FileSpreadsheet size={20} />
  if (kind === 'pptx') return <Presentation size={20} />
  if (kind === 'image') return <ImageIcon size={20} />
  if (kind === 'text') return <FileText size={20} />
  return <File size={20} />
}

interface Props {
  file: GeneratedFile
  onNotify?: (text: string, kind?: 'success' | 'error' | 'info') => void
}

export function FileCard({ file, onNotify }: Props): React.JSX.Element {
  const { t, formatBytes } = useI18n()
  const kind = fileKind(file)

  const open = async (): Promise<void> => {
    const result = await window.api.openPath(file.path)
    if (!result.ok) onNotify?.(result.error || t('Не удалось открыть файл'), 'error')
  }

  return (
    <div className={`file-card kind-${kind}`}>
      <div className="file-card-icon">
        <KindIcon kind={kind} />
      </div>
      <div className="file-card-info">
        <div className="file-card-name" title={file.path}>
          {file.name}
        </div>
        <div className="file-card-meta">
          {t(KIND_LABEL[kind] ?? 'Файл')}
          {file.size ? ` · ${formatBytes(file.size)}` : ''}
        </div>
      </div>
      <div className="file-card-actions">
        <button type="button" className="btn btn-small btn-primary" onClick={open}>
          <ExternalLink size={15} /> {t('Открыть')}
        </button>
        <button
          type="button"
          className="btn btn-icon btn-ghost"
          title={t('Показать в папке')}
          onClick={() => void window.api.showInFolder(file.path)}
        >
          <FolderOpen size={17} />
        </button>
      </div>
    </div>
  )
}
