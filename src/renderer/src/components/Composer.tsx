import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Paperclip, Square } from 'lucide-react'
import type { AttachmentRef } from '../../../shared/types'
import { AttachmentChip } from './Attachments'

interface Props {
  text: string
  onTextChange: (text: string) => void
  attachments: AttachmentRef[]
  onAttach: () => void | Promise<void>
  onRemove: (id: string) => void
  onSend: (text: string) => Promise<boolean>
  onStop: () => void
  streaming: boolean
  disabled?: boolean
  placeholder?: string
}

export function Composer({
  text,
  onTextChange,
  attachments,
  onAttach,
  onRemove,
  onSend,
  onStop,
  streaming,
  disabled,
  placeholder
}: Props): React.JSX.Element {
  const [sending, setSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(textarea.scrollHeight, 190)}px`
  }, [text])

  const submit = async (): Promise<void> => {
    if (disabled || streaming || sending) return
    const value = text.trim()
    if (!value && !attachments.length) return
    setSending(true)
    try {
      const ok = await onSend(value)
      if (ok) onTextChange('')
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  return (
    <div className="composer-wrap">
      <div className={`composer ${disabled ? 'disabled' : ''}`}>
        {attachments.length ? (
          <div className="composer-attachments">
            {attachments.map((attachment) => (
              <AttachmentChip key={attachment.id} attachment={attachment} onRemove={onRemove} />
            ))}
          </div>
        ) : null}

        <textarea
          ref={textareaRef}
          className="composer-input"
          value={text}
          rows={1}
          placeholder={placeholder ?? 'Напишите, что нужно сделать…'}
          disabled={disabled}
          onChange={(event) => onTextChange(event.target.value)}
          onKeyDown={handleKeyDown}
        />

        <div className="composer-bottom">
          <button
            type="button"
            className="composer-attach"
            onClick={() => void onAttach()}
            disabled={disabled}
            title="Прикрепить файл"
          >
            <Paperclip size={19} />
            <span>Прикрепить</span>
          </button>

          {streaming ? (
            <button type="button" className="send-button stop" onClick={onStop} title="Остановить">
              <Square size={16} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="send-button"
              onClick={() => void submit()}
              disabled={disabled || sending || (!text.trim() && !attachments.length)}
              title="Отправить"
            >
              <ArrowUp size={20} />
            </button>
          )}
        </div>
      </div>

      <div className="composer-hint">
        {streaming ? (
          <span>Помощник отвечает… Можно остановить кнопкой ■</span>
        ) : (
          <span>
            <kbd>Enter</kbd> — отправить · <kbd>Shift</kbd> + <kbd>Enter</kbd> — новая строка
          </span>
        )}
      </div>
    </div>
  )
}
