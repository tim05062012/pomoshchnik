import { Capacitor, registerPlugin } from '@capacitor/core'

export interface DownloadFile {
  name: string
  size: number
  mime: string
  modified: number
  uri: string
}

interface DownloadsPlugin {
  list(): Promise<{ files: DownloadFile[] }>
  open(options: { uri: string; mime: string }): Promise<{ ok: boolean }>
  remove(options: { uri: string }): Promise<{ ok: boolean }>
}

const NativeDownloads = registerPlugin<DownloadsPlugin>('Downloads')

export function downloadsSupported(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export async function listDownloads(): Promise<DownloadFile[]> {
  if (!downloadsSupported()) return []
  const result = await NativeDownloads.list()
  return Array.isArray(result.files) ? result.files : []
}

export async function openDownload(file: DownloadFile): Promise<void> {
  if (!downloadsSupported()) throw new Error('Files open in the Android app')
  await NativeDownloads.open({ uri: file.uri, mime: file.mime || '*/*' })
}

export async function deleteDownload(file: DownloadFile): Promise<void> {
  if (!downloadsSupported()) throw new Error('Files open in the Android app')
  await NativeDownloads.remove({ uri: file.uri })
}
