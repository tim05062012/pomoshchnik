import { Capacitor, registerPlugin } from '@capacitor/core'

export interface UpdateInfo {
  supported: boolean
  currentVersion: string
  latestVersion: string
  url?: string
  size?: number
  notes?: string
}

export interface InstallResult {
  ok: boolean
  needsPermission?: boolean
  message?: string
  path?: string
}

interface AppUpdaterPlugin {
  current(): Promise<{ version: string; versionCode: number }>
  deviceName(): Promise<{ name: string }>
  openUrl(options: { url: string }): Promise<void>
  check(): Promise<UpdateInfo>
  downloadAndInstall(options: { url: string }): Promise<InstallResult>
  addListener(
    eventName: 'progress',
    listener: (event: { percent: number; written: number; total: number }) => void
  ): Promise<{ remove: () => Promise<void> }>
}

const NativeUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater')

export function isAndroid(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export async function deviceName(): Promise<string> {
  if (isAndroid()) {
    try {
      const info = await NativeUpdater.deviceName()
      if (info?.name) return info.name
    } catch {
      // fall through
    }
  }
  return 'Android device'
}

export async function openExternal(url: string): Promise<void> {
  if (isAndroid()) {
    try {
      await NativeUpdater.openUrl({ url })
      return
    } catch {
      // fall through to window.open
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

export async function currentVersion(): Promise<string> {
  if (!isAndroid()) return '0.5.2'
  try {
    const info = await NativeUpdater.current()
    return info.version
  } catch {
    return '—'
  }
}

function numeric(version: string): number[] {
  return version
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((part) => Number.parseInt(part, 10))
    .map((value) => (Number.isFinite(value) ? value : 0))
}

export function isNewer(latest: string, current: string): boolean {
  const a = numeric(latest)
  const b = numeric(current)
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index++) {
    const left = a[index] ?? 0
    const right = b[index] ?? 0
    if (left !== right) return left > right
  }
  return false
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!isAndroid()) return null
  const info = await NativeUpdater.check()
  return info
}

export async function downloadAndInstall(
  info: UpdateInfo,
  onProgress: (percent: number) => void
): Promise<InstallResult> {
  if (!info.url) return { ok: false, message: 'В релизе нет APK' }
  const listener = await NativeUpdater.addListener('progress', (event) => {
    onProgress(Math.max(0, Math.min(100, event.percent)))
  })
  try {
    return await NativeUpdater.downloadAndInstall({ url: info.url })
  } finally {
    await listener.remove()
  }
}
