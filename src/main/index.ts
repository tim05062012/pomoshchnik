import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  Menu,
  session,
  shell
} from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { registerIpc } from './ipc'
import { getSettings } from './settings'
import { mcpManager } from './mcp'
import { pluginManager } from './plugins/manager'
import { initUpdater, isInstallingUpdate } from './updater'
import { closeBrowser } from './tools/browser'
import { warmKnowledgeIndex } from './rag'
import { startCompanionServer } from './companion'
import { syncNow } from './sync'
import { startMqttSync, stopMqttSync } from './mqtt-sync'

app.setName('pomoshchnik')

if (process.env.POMOSHCHNIK_USER_DATA) {
  app.setPath('userData', process.env.POMOSHCHNIK_USER_DATA)
}
if (process.env.POMOSHCHNIK_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.POMOSHCHNIK_DEBUG_PORT)
}

let mainWindow: BrowserWindow | null = null
let quitting = false

function installMenu(): void {
  const viewSubmenu: MenuItemConstructorOptions[] = [
    { role: 'resetZoom', label: 'Обычный масштаб' },
    { role: 'zoomIn', label: 'Увеличить' },
    { role: 'zoomOut', label: 'Уменьшить' }
  ]
  if (!app.isPackaged) {
    viewSubmenu.push(
      { type: 'separator' },
      { role: 'reload', label: 'Обновить' },
      { role: 'toggleDevTools', label: 'Инструменты разработчика' }
    )
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Файл',
      submenu: [{ role: 'quit', label: 'Выход' }]
    },
    {
      label: 'Правка',
      submenu: [
        { role: 'undo', label: 'Отменить' },
        { role: 'redo', label: 'Повторить' },
        { type: 'separator' },
        { role: 'cut', label: 'Вырезать' },
        { role: 'copy', label: 'Копировать' },
        { role: 'paste', label: 'Вставить' },
        { role: 'selectAll', label: 'Выделить всё' }
      ]
    },
    {
      label: 'Вид',
      submenu: viewSubmenu
    },
    {
      label: 'Окно',
      submenu: [
        { role: 'minimize', label: 'Свернуть' },
        { role: 'close', label: 'Закрыть' }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow(): void {
  const iconPath = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '../../build/icon.png')

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 940,
    minHeight: 640,
    show: false,
    title: 'Assistant',
    backgroundColor: '#f7f3ec',
    icon: existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL() ?? ''
    if (url !== current) {
      event.preventDefault()
      if (/^https?:/i.test(url)) void shell.openExternal(url)
    }
  })

  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.setAppUserModelId('ru.pomoshchnik.app')

  app.whenReady().then(() => {
    installMenu()

    session.defaultSession.setPermissionRequestHandler(
      (webContents, permission, callback) => {
        const url = webContents.getURL()
        const trusted = url.startsWith('file:') || url.includes('localhost:5173')
        callback(
          (permission === 'media' || permission === 'display-capture') && trusted
        )
      }
    )
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
      return permission === 'media' || permission === 'display-capture'
    })
    session.defaultSession.setDisplayMediaRequestHandler(
      async (_request, callback) => {
        try {
          const sources = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: { width: 0, height: 0 }
          })
          callback({ video: sources[0], audio: 'loopback' })
        } catch {
          callback({})
        }
      },
      { useSystemPicker: false }
    )

    registerIpc()
    createWindow()
    globalShortcut.register('CommandOrControl+Alt+A', () => {
      const win = BrowserWindow.getAllWindows()[0]
      if (!win) {
        createWindow()
        return
      }
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    })
    initUpdater()

    const settings = getSettings()
    void mcpManager.sync(settings.mcpServers).catch((error) => {
      console.error('Не удалось подключить MCP-серверы:', error)
    })
    void pluginManager.sync(settings.plugins).catch((error) => {
      console.error('Не удалось запустить плагины:', error)
    })
    setTimeout(() => warmKnowledgeIndex(), 1500)
    if (settings.companion.enabled) {
      void startCompanionServer(settings.companion).catch((error) => {
        console.error('Companion server failed:', error)
      })
    }
    if (settings.sync.enabled && settings.sync.mode === 'mqtt') {
      startMqttSync()
    } else if (settings.sync.enabled && settings.sync.folder) {
      setTimeout(() => void syncNow(), 6000)
      setInterval(() => void syncNow(), 5 * 60 * 1000)
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', (event) => {
    if (isInstallingUpdate()) return
    if (quitting) return
    quitting = true
    event.preventDefault()
    const finish = (): void => {
      stopMqttSync()
      app.quit()
    }
    const timer = setTimeout(finish, 2500)
    void Promise.allSettled([
      mcpManager.closeAll(),
      pluginManager.closeAll(),
      closeBrowser()
    ]).finally(() => {
      clearTimeout(timer)
      finish()
    })
  })
}
