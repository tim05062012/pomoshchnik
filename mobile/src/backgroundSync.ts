import { Capacitor, registerPlugin } from '@capacitor/core'

interface BackgroundSyncPlugin {
  start(): Promise<{ running: boolean }>
  stop(): Promise<{ running: boolean }>
}

const NativeSync = registerPlugin<BackgroundSyncPlugin>('BackgroundSync')

export function backgroundSyncSupported(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export async function startBackgroundSync(): Promise<void> {
  if (!backgroundSyncSupported()) return
  await NativeSync.start()
}

export async function stopBackgroundSync(): Promise<void> {
  if (!backgroundSyncSupported()) return
  await NativeSync.stop()
}
