import { Capacitor, registerPlugin } from '@capacitor/core'

interface VoiceRecorderPlugin {
  start(): Promise<{ started: boolean }>
  stop(): Promise<{ path: string; size: number }>
  transcribe(options: {
    url: string
    apiKey: string
    model: string
    language: string
    path: string
  }): Promise<{ text: string }>
}

const NativeVoice = registerPlugin<VoiceRecorderPlugin>('VoiceRecorder')

interface LocalSpeechPlugin {
  available(): Promise<{ available: boolean }>
  start(options: { language: string }): Promise<{ started: boolean }>
  stop(): Promise<{ stopped: boolean }>
  cancel(): Promise<void>
  addListener(
    eventName: 'partial',
    listener: (event: { text: string }) => void
  ): Promise<{ remove: () => Promise<void> }>
  addListener(
    eventName: 'final',
    listener: (event: { text: string }) => void
  ): Promise<{ remove: () => Promise<void> }>
  addListener(
    eventName: 'error',
    listener: (event: { message: string }) => void
  ): Promise<{ remove: () => Promise<void> }>
}

const NativeLocalSpeech = registerPlugin<LocalSpeechPlugin>('LocalSpeech')

export interface LocalSpeechSession {
  stop: () => Promise<void>
  cancel: () => Promise<void>
}

export async function localSpeechSupported(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return false
  try {
    const result = await NativeLocalSpeech.available()
    return result.available === true
  } catch {
    return false
  }
}

export async function startLocalSpeech(
  language: string,
  handlers: {
    onPartial?: (text: string) => void
    onFinal: (text: string) => void
    onError: (message: string) => void
  }
): Promise<LocalSpeechSession> {
  if (Capacitor.getPlatform() !== 'android') {
    throw new Error('Local speech recognition works in the Android app')
  }
  let settled = false
  const handles = await Promise.all([
    NativeLocalSpeech.addListener('partial', (event) => {
      if (event.text) handlers.onPartial?.(event.text)
    }),
    NativeLocalSpeech.addListener('final', (event) => {
      if (settled) return
      settled = true
      handlers.onFinal(event.text ?? '')
      void cleanup()
    }),
    NativeLocalSpeech.addListener('error', (event) => {
      if (settled) return
      settled = true
      handlers.onError(event.message || 'Speech recognition failed')
      void cleanup()
    })
  ])
  const cleanup = async (): Promise<void> => {
    await Promise.all(handles.map((handle) => handle.remove().catch(() => undefined)))
  }
  try {
    await NativeLocalSpeech.start({ language })
  } catch (error) {
    settled = true
    await cleanup()
    throw error
  }
  return {
    stop: async () => {
      if (settled) return
      await NativeLocalSpeech.stop()
    },
    cancel: async () => {
      if (settled) return
      settled = true
      await NativeLocalSpeech.cancel().catch(() => undefined)
      await cleanup()
    }
  }
}

export function voiceSupported(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export async function startVoiceRecording(): Promise<void> {
  await NativeVoice.start()
}

export async function stopVoiceRecording(): Promise<{ path: string; size: number }> {
  return NativeVoice.stop()
}

export async function transcribeVoice(options: {
  url: string
  apiKey: string
  model: string
  language: string
  path: string
}): Promise<string> {
  const result = await NativeVoice.transcribe(options)
  return result.text ?? ''
}
