import { useMemo, useState } from 'react'
import {
  CalendarHeart,
  FileSpreadsheet,
  FileText,
  Presentation,
  Search,
  X
} from 'lucide-react'
import { TEMPLATE_CATALOG } from '../../../shared/templates'
import { useI18n } from '../i18n'

interface Props {
  onClose: () => void
  onPick: (prompt: string) => void
}

export function TemplatesModal({ onClose, onPick }: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')

  const templates = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return TEMPLATE_CATALOG
    return TEMPLATE_CATALOG.filter((template) => {
      const title = locale === 'en' ? template.title.en : template.title.ru
      const description =
        locale === 'en' ? template.description.en : template.description.ru
      return `${title} ${description}`.toLowerCase().includes(needle)
    })
  }, [query, locale])

  const iconFor = (kind: string): React.JSX.Element => {
    if (kind === 'presentation') return <Presentation size={20} />
    if (kind === 'spreadsheet') return <FileSpreadsheet size={20} />
    if (kind === 'card') return <CalendarHeart size={20} />
    return <FileText size={20} />
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal templates-modal" role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>{t('Шаблоны')}</h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="templates-body">
          <p className="section-lead">
            {t('Шаблон подставит готовую просьбу в поле ввода — её можно изменить.')}
          </p>
          <label className="templates-search">
            <Search size={15} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('Поиск шаблонов…')}
            />
          </label>

          <div className="template-grid">
            {templates.map((template) => {
              const title = locale === 'en' ? template.title.en : template.title.ru
              const description =
                locale === 'en' ? template.description.en : template.description.ru
              return (
                <button
                  key={template.id}
                  type="button"
                  className="template-card"
                  onClick={() => {
                    onPick(locale === 'en' ? template.prompt.en : template.prompt.ru)
                    onClose()
                  }}
                >
                  <span className="template-icon">{iconFor(template.kind)}</span>
                  <span className="template-title">{title}</span>
                  <span className="template-description">{description}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
