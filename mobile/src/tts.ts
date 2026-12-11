import { Capacitor, registerPlugin } from '@capacitor/core'

interface TtsPlugin {
  speak(options: { text: string; language?: string; rate?: number }): Promise<{ speaking: boolean }>
  stop(): Promise<{ stopped: boolean }>
  addListener(
    eventName: 'done',
    listener: () => void
  ): Promise<{ remove: () => Promise<void> }>
}

const NativeTts = registerPlugin<TtsPlugin>('Tts')

export function ttsSupported(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export async function speakText(
  text: string,
  language: string,
  rate: number
): Promise<void> {
  await NativeTts.speak({ text, language, rate })
}

export async function stopSpeaking(): Promise<void> {
  await NativeTts.stop()
}

export async function onSpeechDone(callback: () => void): Promise<() => void> {
  const listener = await NativeTts.addListener('done', callback)
  return () => {
    void listener.remove()
  }
}
