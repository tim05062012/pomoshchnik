import { FileSpreadsheet, FileText, Globe, Presentation, Sparkles, Upload } from 'lucide-react'

interface Props {
  onSuggestion: (text: string) => void
  onAttach: () => void
}

const SUGGESTIONS = [
  {
    icon: Presentation,
    title: 'Сделать презентацию',
    text: 'Расскажу тему — соберу слайды с заголовками и тезисами.',
    prompt: 'Сделай презентацию про здоровое питание, 8 слайдов. Пиши простым языком.'
  },
  {
    icon: FileSpreadsheet,
    title: 'Собрать таблицу',
    text: 'Бюджет, список покупок, план дел — всё в аккуратном Excel.',
    prompt:
      'Сделай таблицу Excel «Расходы семьи на месяц»: категория, планируемая сумма, фактическая сумма, комментарий. Заполни примером.'
  },
  {
    icon: Globe,
    title: 'Найти в интернете',
    text: 'Найду свежую информацию и дам ссылки на источники.',
    prompt: 'Найди в интернете, какие выставки и события проходят в Москве в этом месяце.'
  },
  {
    icon: FileText,
    title: 'Разобрать документ',
    text: 'Пришлите PDF, Word, Excel или фото — прочитаю и объясню.',
    prompt: ''
  }
]

export function EmptyState({ onSuggestion, onAttach }: Props): React.JSX.Element {
  return (
    <div className="empty-state">
      <div className="empty-badge">
        <Sparkles size={20} />
        <span>Ваш личный помощник</span>
      </div>
      <h1>Здравствуйте! Чем помочь?</h1>
      <p className="empty-lead">
        Могу найти информацию в интернете, сделать презентацию, таблицу или документ Word.
        Прикрепляйте файлы — прочитаю и помогу с ними. Просто напишите, что нужно.
      </p>

      <div className="suggestion-grid">
        {SUGGESTIONS.map((suggestion) => {
          const Icon = suggestion.icon
          const isAttach = suggestion.title === 'Разобрать документ'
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
                  <Upload size={14} /> Прикрепить файл
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      <div className="empty-footnote">
        Работает с вашим ключом API. Ключ хранится только на этом компьютере.
      </div>
    </div>
  )
}
