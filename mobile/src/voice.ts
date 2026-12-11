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
