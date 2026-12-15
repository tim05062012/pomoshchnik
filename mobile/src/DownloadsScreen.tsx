import { useCallback, useEffect, useState } from 'react'
import { FileText, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import {
  deleteDownload,
  downloadsSupported,
  listDownloads,
  openDownload,
  type DownloadFile
} from './downloads'

interface Props {
  locale: 'ru' | 'en'
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function DownloadsScreen({ locale }: Props): React.JSX.Element {
  const [files, setFiles] = useState<DownloadFile[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async (): Promise<void> => {
    if (!downloadsSupported()) {
      setError(locale === 'en' ? 'File manager works in the Android app.' : 'Файловый менеджер работает в Android-приложении.')
      return
    }
    setLoading(true)
    try {
      setFiles(await listDownloads())
      setError('')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    } finally {
      setLoading(false)
    }
  }, [locale])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const remove = async (file: DownloadFile): Promise<void> => {
    const confirmed = window.confirm(
      locale === 'en' ? `Delete ${file.name} from Downloads?` : `Удалить ${file.name} из «Загрузок»?`
    )
    if (!confirmed) return
    try {
      await deleteDownload(file)
      await refresh()
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue))
    }
  }

  return (
    <section className="panel">
      <div className="panel-body download-list">
        <div className="download-toolbar">
          <span className="hint">
            {locale === 'en'
              ? `${files.length} files in Downloads`
              : `Файлов в «Загрузках»: ${files.length}`}
          </span>
          <button type="button" className="ghost" onClick={() => void refresh()} disabled={loading}>
            {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
            {locale === 'en' ? 'Refresh' : 'Обновить'}
          </button>
        </div>

        {error ? <div className="error-line">{error}</div> : null}

        {!files.length && !loading ? (
          <div className="no-chats">
            {locale === 'en'
              ? 'No files yet. Ask the assistant to create a document or presentation.'
              : 'Файлов пока нет. Попросите ассистента создать документ или презентацию.'}
          </div>
        ) : (
          files.map((file) => (
            <div className="download-item" key={file.uri}>
              <button
                type="button"
                className="download-open"
                onClick={() => void openDownload(file).catch((issue) => setError(String(issue)))}
              >
                <span className="download-icon">
                  <FileText size={19} />
                </span>
                <span className="download-meta">
                  <strong>{file.name}</strong>
                  <small>
                    {formatSize(file.size)} · {new Date(file.modified).toLocaleDateString(
                      locale === 'en' ? 'en-US' : 'ru-RU'
                    )}
                  </small>
                </span>
              </button>
              <button
                type="button"
                className="chat-delete"
                onClick={() => void remove(file)}
                title={locale === 'en' ? 'Delete' : 'Удалить'}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  )
}
