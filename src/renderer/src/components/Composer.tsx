import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Camera,
  Globe,
  Loader2,
  Mic,
  Paperclip,
  Square
} from 'lucide-react'
import type { AttachmentRef } from '../../../shared/types'
import { formatTokens } from '../../../shared/models'
import { useI18n } from '../i18n'
import { blobToWav } from '../audio'
import { AttachmentChip } from './Attachments'

interface Props {
  text: string
  onTextChange: (text: string) => void
  attachments: AttachmentRef[]
  onAttach: () => void | Promise<void>
  onRemove: (id: string) => void
  onSend: (text: string) => Promise<boolean>
  onStop: () => void
  onScreenshot: () => void | Promise<void>
  onPasteImage: (file: File) => void | Promise<void>
  onNotify: (text: string, kind?: 'success' | 'error' | 'info') => void
  streaming: boolean
  disabled?: boolean
  research: boolean
  onResearchChange: (value: boolean) => void
  voiceLanguage: 'auto' | 'ru' | 'en'
  context?: { used: number; limit: number }
  contextWindow?: number
}

export function Composer({
  text,
  onTextChange,
  attachments,
  onAttach,
  onRemove,
  onSend,
  onStop,
  onScreenshot,
  onPasteImage,
  onNotify,
  streaming,
  disabled,
  research,
  onResearchChange,
  voiceLanguage,
  context,
  contextWindow
}: Props): React.JSX.Element {
  const { t } = useI18n()
  const [sending, setSending] = useState(false)
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(textarea.scrollHeight, 190)}px`
  }, [text])

  const submit = async (): Promise<void> => {
    if (disabled || streaming || sending || recording || transcribing) return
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

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const file = [...event.clipboardData.files].find((item) =>
      item.type.startsWith('image/')
    )
    if (file) {
      event.preventDefault()
      void onPasteImage(file)
    }
  }

  const startRecording = async (): Promise<void> => {
    if (recording || transcribing || disabled || streaming) return
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm'
      const recorder = new MediaRecorder(stream, { mimeType })
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        const blob = new Blob(chunksRef.current, { type: mimeType })
        setTranscribing(true)
        void blobToWav(blob)
          .then((buffer) => window.api.transcribe(buffer, 'audio/wav', voiceLanguage))
          .then((result) => {
            if (result.ok && result.text) {
              onTextChange(text ? `${text} ${result.text}` : result.text)
            } else {
              onNotify(result.error || t('Не удалось распознать речь'), 'error')
            }
          })
          .catch((error) =>
            onNotify(error instanceof Error ? error.message : String(error), 'error')
          )
          .finally(() => setTranscribing(false))
      }
      recorder.start()
      recorderRef.current = recorder
      setRecording(true)
    } catch {
      onNotify(t('Нет доступа к микрофону'), 'error')
    }
  }

  const stopRecording = (): void => {
    if (!recording) return
    setRecording(false)
    recorderRef.current?.stop()
    recorderRef.current = null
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
          placeholder={t('Напишите, что нужно сделать…')}
          disabled={disabled}
          onChange={(event) => onTextChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
        />

        <div className="composer-bottom">
          <div className="composer-tools">
            <button
              type="button"
              className="composer-attach"
              onClick={() => void onAttach()}
              disabled={disabled}
              title={t('Прикрепить файл')}
            >
              <Paperclip size={19} />
              <span>{t('Прикрепить')}</span>
            </button>
            <button
              type="button"
              className="composer-tool"
              onClick={() => void onScreenshot()}
              disabled={disabled || recording || transcribing}
              title={t('Снимок экрана')}
            >
              <Camera size={18} />
            </button>
            <button
              type="button"
              className={`composer-tool mic ${recording ? 'recording' : ''}`}
              onClick={() => (recording ? stopRecording() : void startRecording())}
              disabled={disabled || transcribing}
              title={recording ? t('Остановить запись') : t('Голосовой ввод')}
            >
              {transcribing ? (
                <Loader2 size={18} className="spin" />
              ) : recording ? (
                <Square size={13} fill="currentColor" />
              ) : (
                <Mic size={18} />
              )}
            </button>
            <button
              type="button"
              className={`research-toggle ${research ? 'active' : ''}`}
              onClick={() => onResearchChange(!research)}
              title={t('Глубокий поиск')}
            >
              <Globe size={16} />
              <span>{t('Глубокий поиск')}</span>
            </button>
          </div>

          {streaming ? (
            <button type="button" className="send-button stop" onClick={onStop} title={t('Остановить')}>
              <Square size={16} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="send-button"
              onClick={() => void submit()}
              disabled={
                disabled ||
                sending ||
                recording ||
                transcribing ||
                (!text.trim() && !attachments.length)
              }
              title={t('Отправить')}
            >
              <ArrowUp size={20} />
            </button>
          )}
        </div>
      </div>

      <div className="composer-hint">
        {recording ? (
          <span>{t('Запись…')}</span>
        ) : transcribing ? (
          <span>{t('Распознаю речь…')}</span>
        ) : streaming ? (
          <span>{t('Помощник отвечает… Можно остановить кнопкой ■')}</span>
        ) : (
          <span>
            <kbd>Enter</kbd> — {t('отправить')} · <kbd>Shift</kbd> + <kbd>Enter</kbd> —{' '}
            {t('новая строка')}
          </span>
        )}
        {context ? (
          <span
            className={`context-meter ${
              context.used / Math.max(context.limit, 1) >= 0.85 ? 'warn' : ''
            }`}
            title={t('Контекст: {used} из {limit} токенов', {
              used: context.used.toLocaleString(),
              limit: context.limit.toLocaleString()
            })}
          >
            {formatTokens(context.used)} / {formatTokens(context.limit)}
          </span>
        ) : contextWindow ? (
          <span className="context-meter muted" title={t('Окно контекста модели')}>
            {formatTokens(contextWindow)} {t('контекст')}
          </span>
        ) : null}
      </div>
    </div>
  )
}
