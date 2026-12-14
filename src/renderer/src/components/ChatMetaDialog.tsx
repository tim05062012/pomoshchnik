import { useState } from 'react'
import { X } from 'lucide-react'
import type { ConversationMeta } from '../../../shared/types'
import { useI18n } from '../i18n'

interface Props {
  conversation: ConversationMeta
  onClose: () => void
  onSaved: (meta: ConversationMeta) => void
}

export function ChatMetaDialog({ conversation, onClose, onSaved }: Props): React.JSX.Element {
  const { t } = useI18n()
  const [folder, setFolder] = useState(conversation.folder ?? '')
  const [tags, setTags] = useState((conversation.tags ?? []).join(', '))
  const [archived, setArchived] = useState(Boolean(conversation.archived))
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const meta = await window.api.updateConversationMeta({
        id: conversation.id,
        folder,
        tags: tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        archived
      })
      if (meta) onSaved(meta)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal chat-meta-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <h2>{t('Папка и теги')}</h2>
          <button type="button" className="icon-button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="chat-meta-body">
          <div className="chat-meta-title">{conversation.title}</div>
          <label className="field">
            <span className="field-label">{t('Папка')}</span>
            <input
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              placeholder={t('Например: Работа')}
            />
          </label>
          <label className="field">
            <span className="field-label">{t('Теги через запятую')}</span>
            <input
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder={t('проект, важно')}
            />
          </label>
          <label className="chat-meta-check">
            <input
              type="checkbox"
              checked={archived}
              onChange={(event) => setArchived(event.target.checked)}
            />
            {t('В архиве')}
          </label>
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('Отмена')}
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
              {t('Сохранить')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
