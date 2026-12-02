import { useEffect, useMemo, useState } from 'react'
import {
  ExternalLink,
  File,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Presentation,
  RefreshCw,
  Search,
  Trash2,
  X
} from 'lucide-react'
import type { FileEntry, FilePreview } from '../../../shared/types'
import { formatDate } from '../utils'
import { useI18n } from '../i18n'
import { Markdown } from './Markdown'

interface Props {
  onClose: () => void
  notify: (text: string, kind?: 'success' | 'error' | 'info') => void
}

function iconFor(entry: FileEntry): React.JSX.Element {
  if (entry.kind === 'image') return <ImageIcon size={17} />
  if (entry.kind === 'xlsx') return <FileSpreadsheet size={17} />
  if (entry.kind === 'pptx') return <Presentation size={17} />
  if (entry.kind === 'docx' || entry.kind === 'pdf' || entry.kind === 'text') {
    return <FileText size={17} />
  }
  return <File size={17} />
}

export function FilesModal({ onClose, notify }: Props): React.JSX.Element {
  const { t, locale, formatBytes } = useI18n()
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [selected, setSelected] = useState<FileEntry | null>(null)
  const [preview, setPreview] = useState<FilePreview | null>(null)
  const [loading, setLoading] = useState(true)
  const [previewLoading, setPreviewLoading] = useState(false)

  const load = async (value = query): Promise<void> => {
    setLoading(true)
    try {
      const list = await window.api.listFiles(value)
      setEntries(list.filter((entry) => !entry.isDirectory))
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(query), 250)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const openPreview = async (entry: FileEntry): Promise<void> => {
    setSelected(entry)
    setPreview(null)
    setPreviewLoading(true)
    try {
      setPreview(await window.api.previewFile(entry.path))
    } catch (error) {
      setPreview({
        ok: false,
        name: entry.name,
        path: entry.path,
        kind: entry.kind,
        error: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setPreviewLoading(false)
    }
  }

  const remove = async (entry: FileEntry): Promise<void> => {
    if (!window.confirm(t('Удалить файл «{name}»? Он переместится в корзину Windows.', { name: entry.name }))) {
      return
    }
    const result = await window.api.trashFile(entry.path)
    if (!result.ok) {
      notify(result.error ?? t('Не удалось удалить файл'), 'error')
      return
    }
    notify(t('Файл перемещён в корзину'), 'success')
    if (selected?.path === entry.path) {
      setSelected(null)
      setPreview(null)
    }
    await load()
  }

  const stats = useMemo(
    () => ({
      files: entries.length,
      total: entries.reduce((sum, entry) => sum + entry.size, 0)
    }),
    [entries]
  )

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal files-modal" role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>
            <FolderOpen size={20} />
            {t('Файлы помощника')}
          </h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="files-layout">
          <div className="files-list-pane">
            <div className="files-toolbar">
              <label className="templates-search">
                <Search size={15} />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('Поиск по файлам…')}
                />
              </label>
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                onClick={() => void load()}
                title={t('Обновить')}
              >
                <RefreshCw size={16} className={loading ? 'spin' : ''} />
              </button>
            </div>
            <div className="files-stats">
              {t('Файлов: {count} · {size}', {
                count: stats.files,
                size: formatBytes(stats.total)
              })}
            </div>
            <div className="files-list">
              {loading ? (
                <div className="files-placeholder">
                  <Loader2 size={18} className="spin" /> {t('Загрузка…')}
                </div>
              ) : entries.length === 0 ? (
                <div className="files-placeholder">{t('Ничего не найдено')}</div>
              ) : (
                entries.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    className={`files-item ${selected?.path === entry.path ? 'active' : ''}`}
                    onClick={() => void openPreview(entry)}
                  >
                    <span className={`files-item-icon kind-${entry.kind}`}>{iconFor(entry)}</span>
                    <span className="files-item-text">
                      <span className="files-item-name">{entry.name}</span>
                      <span className="files-item-meta">
                        {entry.relative} · {formatBytes(entry.size)} ·{' '}
                        {formatDate(entry.mtime, locale)}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="files-preview-pane">
            {!selected ? (
              <div className="files-placeholder big">{t('Выберите файл слева')}</div>
            ) : (
              <>
                <div className="files-preview-head">
                  <div className="files-preview-title">
                    <span className={`files-item-icon kind-${selected.kind}`}>
                      {iconFor(selected)}
                    </span>
                    <div>
                      <div className="files-preview-name">{selected.name}</div>
                      <div className="files-preview-meta">
                        {formatBytes(selected.size)}
                      </div>
                    </div>
                  </div>
                  <div className="files-preview-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      onClick={() => void window.api.openPath(selected.path)}
                    >
                      <ExternalLink size={14} /> {t('Открыть')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small danger"
                      onClick={() => void remove(selected)}
                    >
                      <Trash2 size={14} /> {t('Удалить')}
                    </button>
                  </div>
                </div>

                <div className="files-preview-body">
                  {previewLoading ? (
                    <div className="files-placeholder big">
                      <Loader2 size={18} className="spin" /> {t('Загрузка…')}
                    </div>
                  ) : preview?.imageUrl ? (
                    <img className="files-preview-image" src={preview.imageUrl} alt={preview.name} />
                  ) : preview?.ok && preview.text ? (
                    selected.name.toLowerCase().endsWith('.md') ? (
                      <Markdown content={preview.text.slice(0, 40_000)} />
                    ) : (
                      <pre className="file-preview-text">{preview.text.slice(0, 40_000)}</pre>
                    )
                  ) : (
                    <div className="files-placeholder big">
                      {preview?.error ?? t('Предпросмотр недоступен')}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
