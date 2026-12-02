import {
  FileSpreadsheet,
  FileText,
  Globe,
  Presentation,
  Sparkles,
  Upload
} from 'lucide-react'
import { useI18n } from '../i18n'

interface Props {
  onSuggestion: (text: string) => void
  onAttach: () => void
}

export function EmptyState({ onSuggestion, onAttach }: Props): React.JSX.Element {
  const { t } = useI18n()

  const suggestions = [
    {
      icon: Presentation,
      title: t('Сделать презентацию'),
      text: t('Расскажу тему — соберу слайды с заголовками и тезисами.'),
      prompt: t(
        'Сделай презентацию про здоровое питание, 8 слайдов. Пиши простым языком.'
      )
    },
    {
      icon: FileSpreadsheet,
      title: t('Собрать таблицу'),
      text: t('Бюджет, список покупок, план дел — всё в аккуратном Excel.'),
      prompt: t(
        'Сделай таблицу Excel «Расходы семьи на месяц»: категория, планируемая сумма, фактическая сумма, комментарий. Заполни примером.'
      )
    },
    {
      icon: Globe,
      title: t('Найти в интернете'),
      text: t('Найду свежую информацию и дам ссылки на источники.'),
      prompt: t(
        'Найди в интернете, какие выставки и события проходят в Москве в этом месяце.'
      )
    },
    {
      icon: FileText,
      title: t('Разобрать документ'),
      text: t('Пришлите PDF, Word, Excel или фото — прочитаю и объясню.'),
      prompt: ''
    }
  ]

  return (
    <div className="empty-state">
      <div className="empty-badge">
        <Sparkles size={20} />
        <span>{t('Ваш личный помощник')}</span>
      </div>
      <h1>{t('Здравствуйте! Чем помочь?')}</h1>
      <p className="empty-lead">
        {t(
          'Могу найти информацию в интернете, сделать презентацию, таблицу или документ Word. Прикрепляйте файлы — прочитаю и помогу с ними. Просто напишите, что нужно.'
        )}
      </p>

      <div className="suggestion-grid">
        {suggestions.map((suggestion) => {
          const Icon = suggestion.icon
          const isAttach = suggestion.title === t('Разобрать документ')
          return (
            <button
              key={suggestion.title}
              type="button"
              className="suggestion-card"
              onClick={() => (isAttach ? onAttach() : onSuggestion(suggestion.prompt))}
            >
              <span className="suggestion-icon">
                <Icon size={20} />
              </span>
              <span className="suggestion-title">{suggestion.title}</span>
              <span className="suggestion-text">{suggestion.text}</span>
              {isAttach ? (
                <span className="suggestion-action">
                  <Upload size={14} /> {t('Прикрепить файл')}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      <div className="empty-footnote">
        {t('Работает с ключом API или входом через аккаунт. Данные остаются на компьютере.')}
      </div>
    </div>
  )
}
