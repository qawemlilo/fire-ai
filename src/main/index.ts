import { indexKnowledge } from './connectors/projects/knowledge'
import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerIpc } from './ipc'
import { startActivity } from './activity'
import { applyTheme } from './store/settings'
import { registerWallpaperScheme, serveWallpapers } from './wallpapers'
import { isRadioWindow, RADIO_SCHEME, serveRadio } from './radio'
import { ATTACHMENT_SCHEME, serveAttachments } from './connectors/projects/attachments'

const openInBrowser = (url: string): void => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url)
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 880,
    minHeight: 560,
    show: false,
    titleBarStyle: 'hiddenInset',
    ...(process.platform === 'linux' ? { icon } : {}),
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.on('ready-to-show', () => win.show())

  // The window only ever shows the app itself. Links open in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) {
      event.preventDefault()
      openInBrowser(url)
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

registerWallpaperScheme([ATTACHMENT_SCHEME], [RADIO_SCHEME])

void app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.fireai.app')
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  // A packaged app gets its Dock icon from the bundle; in development set it by hand.
  if (is.dev) app.dock?.setIcon(icon)

  applyTheme()
  serveWallpapers()
  serveAttachments()
  serveRadio()
  registerIpc()
  startActivity()
  // Files added to a knowledge base before they could be indexed for search are indexed now.
  setTimeout(indexKnowledge, 10_000)
  createWindow()

  app.on('activate', () => {
    // The radio's own window does not count: the app's window comes back beside it.
    if (BrowserWindow.getAllWindows().every(isRadioWindow)) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
