import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { ProgressInfo, UpdateInfo } from 'electron-updater'
import type { UpdateStatus } from '../shared/types'

let status: UpdateStatus = { state: 'idle' }
let initialized = false
let checking = false
let installing = false
let interval: NodeJS.Timeout | null = null

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('updates:status', status)
  }
}

function setStatus(next: UpdateStatus): void {
  status = next
  broadcast()
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

export function isInstallingUpdate(): boolean {
  return installing
}

export function initUpdater(): void {
  if (initialized) return
  initialized = true

  if (!app.isPackaged) {
    status = {
      state: 'unsupported',
      message: 'Автообновления работают в установленной версии приложения'
    }
    return
  }

  if (process.env.POMOSHCHNIK_DISABLE_UPDATES === '1') {
    status = { state: 'unsupported', message: 'Проверка обновлений отключена' }
    return
  }

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  autoUpdater.disableWebInstaller = true

  autoUpdater.on('checking-for-update', () => {
    setStatus({ state: 'checking', message: 'Проверяю обновления…' })
  })

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    setStatus({
      state: 'available',
      version: info.version,
      message: `Доступно обновление ${info.version}`
    })
  })

  autoUpdater.on('download-progress', (progress: ProgressInfo) => {
    setStatus({
      state: 'downloading',
      version: status.version,
      percent: Math.max(0, Math.min(100, Math.round(progress.percent))),
      message: 'Скачиваю обновление…'
    })
  })

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    setStatus({
      state: 'downloaded',
      version: info.version,
      percent: 100,
      message: `Обновление ${info.version} готово к установке`
    })
  })

  autoUpdater.on('update-not-available', () => {
    setStatus({
      state: 'none',
      message: 'У вас последняя версия',
      checkedAt: Date.now()
    })
  })

  autoUpdater.on('error', (error: Error) => {
    setStatus({
      state: 'error',
      message: error?.message || 'Не удалось проверить обновления'
    })
  })

  // Не мешаем первому запуску: проверяем через 20 секунд и далее раз в 6 часов.
  setTimeout(() => void checkForUpdates(), 20_000)
  interval = setInterval(() => void checkForUpdates(), 6 * 60 * 60 * 1000)
  interval.unref?.()
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    status = {
      state: 'unsupported',
      message: 'Автообновления работают в установленной версии приложения'
    }
    return status
  }
  if (process.env.POMOSHCHNIK_DISABLE_UPDATES === '1') {
    status = { state: 'unsupported', message: 'Проверка обновлений отключена' }
    return status
  }
  if (checking) return status

  checking = true
  setStatus({ state: 'checking', message: 'Проверяю обновления…' })
  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    setStatus({
      state: 'error',
      message: error instanceof Error ? error.message : String(error)
    })
  } finally {
    checking = false
  }
  return status
}

export function installUpdate(): boolean {
  if (status.state !== 'downloaded' || installing) return false
  installing = true
  setImmediate(() => {
    try {
      autoUpdater.quitAndInstall(false, true)
    } catch (error) {
      installing = false
      setStatus({
        state: 'error',
        message: error instanceof Error ? error.message : String(error)
      })
    }
  })
  return true
}
