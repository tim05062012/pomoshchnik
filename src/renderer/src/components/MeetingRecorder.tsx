import { useEffect, useRef, useState } from 'react'
import { Check, Copy, FolderOpen, Loader2, Mic, Square, X } from 'lucide-react'
import { useI18n } from '../i18n'
import { errorText } from '../utils'
import { blobToWav } from '../audio'

interface Props {
  onClose: () => void
  notify: (text: string, kind?: 'success' | 'error' | 'info') => void
}

type Phase = 'idle' | 'recording' | 'transcribing' | 'done'

function todayTitle(): string {
  return `Встреча ${new Date().toLocaleDateString('ru-RU')}`
}

export function MeetingRecorder({ onClose, notify }: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [phase, setPhase] = useState<Phase>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [title, setTitle] = useState(todayTitle)
  const [transcript, setTranscript] = useState('')
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')
  const [savedPath, setSavedPath] = useState('')
  const [systemAudio, setSystemAudio] = useState(false)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamsRef = useRef<MediaStream[]>([])
  const contextRef = useRef<AudioContext | null>(null)
  const timerRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  const cleanupStreams = (): void => {
    for (const stream of streamsRef.current) {
      stream.getTracks().forEach((track) => track.stop())
    }
    streamsRef.current = []
    if (contextRef.current) {
      void contextRef.current.close().catch(() => undefined)
      contextRef.current = null
    }
    clearTimer()
  }

  useEffect(() => {
    return () => {
      try {
        recorderRef.current?.stop()
      } catch {
        // ignore
      }
      cleanupStreams()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const transcribe = async (blob: Blob): Promise<void> => {
    setPhase('transcribing')
    setError('')
    try {
      const result = await window.api.transcribeMeeting(
        await blobToWav(blob),
        'audio/wav',
        'auto'
      )
      if (!result.ok || !result.text) {
        setError(result.error || t('Не удалось распознать запись'))
        setPhase('done')
        return
      }
      setTranscript(result.text)
      const protocol = await window.api.summarizeMeeting(result.text, locale)
      if (protocol.ok && protocol.summary) setSummary(protocol.summary)
      else if (protocol.error) setError(protocol.error)
      setPhase('done')
    } catch (issue) {
      setError(errorText(issue))
      setPhase('done')
    }
  }

  const start = async (): Promise<void> => {
    setError('')
    setSavedPath('')
    setTranscript('')
    setSummary('')
    setElapsed(0)
    setSystemAudio(false)

    let display: MediaStream | null = null
    try {
      display = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      })
    } catch {
      // Mic-only fallback below.
    }

    let mic: MediaStream | null = null
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      if (!display?.getAudioTracks().length) {
        display?.getTracks().forEach((track) => track.stop())
        setError(t('Нет доступа к микрофону и системному звуку'))
        return
      }
    }

    const systemTrack = display?.getAudioTracks()[0]
    display?.getVideoTracks().forEach((track) => track.stop())
    if (display) streamsRef.current.push(display)
    if (mic) streamsRef.current.push(mic)
    if (!systemTrack && !mic) {
      cleanupStreams()
      setError(t('Не удалось получить звук для записи'))
      return
    }
    setSystemAudio(Boolean(systemTrack))

    try {
      const context = new AudioContext()
      contextRef.current = context
      const destination = context.createMediaStreamDestination()
      if (systemTrack) {
        context.createMediaStreamSource(new MediaStream([systemTrack])).connect(destination)
      }
      if (mic) {
        context.createMediaStreamSource(mic).connect(destination)
      }

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm'
      const recorder = new MediaRecorder(destination.stream, { mimeType })
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType })
        cleanupStreams()
        void transcribe(blob)
      }
      recorder.start(1000)
      recorderRef.current = recorder
      startedAtRef.current = Date.now()
      setPhase('recording')
      timerRef.current = window.setInterval(() => {
        setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000))
      }, 500)
    } catch (issue) {
      cleanupStreams()
      setError(errorText(issue))
    }
  }

  const stop = (): void => {
    if (phase !== 'recording') return
    try {
      recorderRef.current?.stop()
    } catch {
      // ignore
    }
    recorderRef.current = null
    setPhase('transcribing')
  }

  const close = (): void => {
    if (phase === 'recording') {
      if (!window.confirm(t('Остановить запись и закрыть?'))) return
      stop()
    }
    onClose()
  }

  const save = async (): Promise<void> => {
    try {
      const result = await window.api.saveMeeting({
        title: title.trim() || t('Встреча'),
        transcript,
        summary,
        startedAt: startedAtRef.current || Date.now(),
        endedAt: Date.now()
      })
      if (!result.ok || !result.path) {
        setError(result.error || t('Не удалось сохранить протокол'))
        return
      }
      setSavedPath(result.path)
      notify(t('Протокол сохранён'), 'success')
    } catch (issue) {
      setError(errorText(issue))
    }
  }

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(
      `${summary ? `${summary}\n\n` : ''}${transcript}`
    )
    notify(t('Скопировано'), 'success')
  }

  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(
    elapsed % 60
  ).padStart(2, '0')}`

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) close()
    }}>
      <div className="modal meeting-modal" role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>
            <Mic size={20} />
            {t('Запись встречи')}
          </h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={close}>
            <X size={20} />
          </button>
        </div>

        <div className="meeting-body">
          {phase === 'idle' ? (
            <>
              <p className="section-lead">
                {t(
                  'Assistant запишет системный звук и микрофон, расшифрует речь и составит протокол. Аудио не сохраняется — только текст.'
                )}
              </p>
              <label className="field">
                <span className="field-label">{t('Название встречи')}</span>
                <input value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <div className="info-box">
                {t(
                  'Собеседники должны быть предупреждены о записи. В некоторых программах системный звук может быть недоступен — тогда используется только микрофон.'
                )}
              </div>
            </>
          ) : null}

          {phase === 'recording' ? (
            <div className="meeting-recording">
              <div className="meeting-dot" />
              <div className="meeting-clock">{clock}</div>
              <div className="meeting-caption">
                {systemAudio
                  ? t('Записываю системный звук и микрофон')
                  : t('Записываю микрофон')}
              </div>
              <div className="meeting-wave">
                {Array.from({ length: 18 }).map((_, index) => (
                  <span key={index} style={{ animationDelay: `${index * 60}ms` }} />
                ))}
              </div>
            </div>
          ) : null}

          {phase === 'transcribing' ? (
            <div className="meeting-processing">
              <Loader2 size={30} className="spin" />
              <div>{t('Распознаю речь и готовлю протокол…')}</div>
              <div className="field-hint">{t('Это может занять до минуты.')}</div>
            </div>
          ) : null}

          {phase === 'done' ? (
            <>
              <div className="meeting-done-head">
                <Check size={18} />
                {t('Запись обработана')}
                {savedPath ? <span className="meeting-saved">{savedPath}</span> : null}
              </div>
              <label className="field">
                <span className="field-label">{t('Протокол')}</span>
                <textarea
                  rows={8}
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  placeholder={t('Протокол не сформирован')}
                />
              </label>
              <label className="field">
                <span className="field-label">{t('Транскрипт')}</span>
                <textarea
                  rows={10}
                  value={transcript}
                  onChange={(event) => setTranscript(event.target.value)}
                  placeholder={t('Транскрипт пуст')}
                />
              </label>
            </>
          ) : null}

          {error ? <div className="inline-error">{error}</div> : null}
        </div>

        <div className="modal-footer">
          {phase === 'idle' ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                {t('Отмена')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void start()}>
                <Mic size={17} />
                {t('Начать запись')}
              </button>
            </>
          ) : null}
          {phase === 'recording' ? (
            <button type="button" className="btn btn-primary meeting-stop" onClick={stop}>
              <Square size={16} fill="currentColor" />
              {t('Остановить и расшифровать')}
            </button>
          ) : null}
          {phase === 'transcribing' ? (
            <button type="button" className="btn btn-secondary" disabled>
              <Loader2 size={16} className="spin" />
              {t('Обработка…')}
            </button>
          ) : null}
          {phase === 'done' ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => void copy()}>
                <Copy size={16} />
                {t('Копировать')}
              </button>
              {savedPath ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void window.api.showInFolder(savedPath)}
                >
                  <FolderOpen size={16} />
                  {t('Показать в папке')}
                </button>
              ) : null}
              <button type="button" className="btn btn-primary" onClick={() => void save()}>
                <Check size={16} />
                {t('Сохранить протокол')}
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
