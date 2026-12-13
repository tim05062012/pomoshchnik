import { Capacitor, registerPlugin } from '@capacitor/core'

interface AppLockPlugin {
  isAvailable(): Promise<{ available: boolean }>
  unlock(): Promise<{ unlocked: boolean; available?: boolean }>
}

const NativeLock = registerPlugin<AppLockPlugin>('AppLock')

export function appLockSupported(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export async function isAppLockAvailable(): Promise<boolean> {
  if (!appLockSupported()) return false
  try {
    return (await NativeLock.isAvailable()).available
  } catch {
    return false
  }
}

export async function unlockApp(): Promise<boolean> {
  try {
    const result = await NativeLock.unlock()
    return result.unlocked
  } catch {
    return false
  }
}
