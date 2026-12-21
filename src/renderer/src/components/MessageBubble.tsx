import { useEffect, useState } from 'react'
import { ChevronDown, Copy, Pencil, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import type { ChatMessage } from '../../../shared/types'
import { formatDate } from '../utils'
import { useI18n } from '../i18n'
import { AttachmentChip } from './Attachments'
import { Logo } from './Logo'
import { Markdown } from './Markdown'
import { ToolActivity } from './ToolActivity'

function ReasoningTrace({
  text,
  streaming,
  startedAt
}: {
  text: string
  streaming?: boolean
  startedAt: number
}): React.JSX.Element {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(Boolean(streaming))
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (streaming) setOpen(true)
  }, [streaming])

  useEffect(() => {
    if (!streaming) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [streaming])

  const seconds = Math.max(1, Math.round(Math.max(0, now - startedAt) / 1000))
  return (
    <div className={`reasoning-box ${open ? 'open' : ''}`}>
      <button
        type="button"
        className="reasoning-head"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <span className="reasoning-title">
          {t('Мысль')}
          {streaming ? ` · ${seconds}${locale === 'en' ? 's' : ' с'}` : ''}
        </span>
        <ChevronDown size={15} className={`reasoning-chevron ${open ? 'open' : ''}`} />
      </button>
      {open ? (
        <div className="reasoning-text">
          {text}
          {streaming ? <span className="stream-caret" /> : null}
        </div>
      ) : null}
    </div>
  )
}

interface Props {
  message: ChatMessage
  streaming?: boolean
  status?: string
  onNotify?: (text: string, kind?: 'success' | 'error' | 'info') => void
  isLast?: boolean
  onRegenerate?: () => void
  onEdit?: () => void
}

export function MessageBubble({
  message,
  streaming,
  status,
  onNotify,
  isLast,
  onRegenerate,
  onEdit
}: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [copied, setCopied] = useState(false)
  const [reading, setReading] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!streaming) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [streaming])

  useEffect(() => {
    return () => {
      if (reading) window.speechSynthesis.cancel()
    }
  }, [reading])

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(message.content)
    setCopied(true)
    onNotify?.(t('Текст скопирован'), 'success')
    window.setTimeout(() => setCopied(false), 1500)
  }

  const readAloud = (): void => {
    if (reading) {
      window.speechSynthesis.cancel()
      setReading(false)
      return
    }
    const clean = message.content
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#*_`>]/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .trim()
    if (!clean) return
    const utterance = new SpeechSynthesisUtterance(clean)
    utterance.lang = locale === 'en' ? 'en-US' : 'ru-RU'
    utterance.rate = 1
    utterance.onend = () => setReading(false)
    utterance.onerror = () => setReading(false)
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
    setReading(true)
  }

  if (message.role === 'user') {
    return (
      <div className="message user">
        <div className="user-bubble">
          {message.attachments?.length ? (
            <div className="user-attachments">
              {message.attachments.map((attachment) => (
                <AttachmentChip key={attachment.id} attachment={attachment} />
              ))}
            </div>
          ) : null}
          {message.content ? <div className="user-text">{message.content}</div> : null}
        </div>
        <div className="message-foot">
          {message.research ? <span className="message-tag">{t('Глубокий поиск')}</span> : null}
          <span className="message-time">{formatDate(message.createdAt, locale)}</span>
          {isLast && onEdit ? (
            <button type="button" className="message-action" onClick={onEdit}>
              <Pencil size={13} /> {t('Редактировать')}
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  const hasTools = Boolean(message.toolCalls?.length)
  const hasContent = Boolean(message.content.trim())
  const reasoning = message.reasoning?.trim() ?? ''
  const showTyping = streaming && !hasContent && !hasTools && !reasoning
  const showStatus = streaming && !hasContent && !reasoning
  const elapsed = Math.max(0, Math.round((now - message.createdAt) / 1000))

  return (
    <div className="message assistant">
      <div className="assistant-avatar">
        <Logo size={30} />
      </div>
      <div className="assistant-main">
        <div className="message-head">
          <span className="assistant-name">{t('Помощник')}</span>
          <span className="message-time">{formatDate(message.createdAt, locale)}</span>
        </div>

        {message.error ? <div className="message-error">{message.error}</div> : null}

        {reasoning ? (
          <ReasoningTrace text={reasoning} streaming={streaming} startedAt={message.createdAt} />
        ) : null}

        {message.toolCalls?.length ? (
          <div className="tool-list">
            {message.toolCalls.map((call) => (
              <ToolActivity key={call.id} call={call} onNotify={onNotify} />
            ))}
          </div>
        ) : null}

        {hasContent ? (
          <div className="assistant-content">
            <Markdown content={message.content} />
            {streaming ? <span className="stream-caret" /> : null}
          </div>
        ) : null}

        {showTyping ? (
          <div className="typing-wrap">
            <div className="typing">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : null}

        {showStatus && status ? (
          <div className="stream-status">
            {status} · {elapsed}
            {locale === 'en' ? 's' : ' с'}
          </div>
        ) : null}

        {message.aborted ? <div className="message-note">{t('Остановлено')}</div> : null}

        {!streaming && !hasContent && !hasTools && !message.error ? (
          <div className="message-note">{t('Пустой ответ')}</div>
        ) : null}

        {!streaming && (hasContent || hasTools) ? (
          <div className="message-actions">
            {hasContent ? (
              <>
                <button type="button" className="message-action" onClick={() => void copy()}>
                  <Copy size={13} /> {copied ? t('Скопировано') : t('Копировать')}
                </button>
                <button type="button" className="message-action" onClick={readAloud}>
                  {reading ? <VolumeX size={13} /> : <Volume2 size={13} />}{' '}
                  {reading ? t('Остановить чтение') : t('Прослушать')}
                </button>
              </>
            ) : null}
            {isLast && onRegenerate ? (
              <button type="button" className="message-action" onClick={onRegenerate}>
                <RotateCcw size={13} /> {t('Перегенерировать')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
