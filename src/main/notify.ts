import { app, BrowserWindow, Notification } from 'electron'
import { isRadioWindow } from './radio'

// System notifications. Clicking one brings the app's window forward, and, when it is about
// update cards, opens the Updates tab.

/** Shown notifications are held here until dismissed; one let go of early loses its click. */
const shown = new Set<Notification>()

function showWindow(updates: boolean): void {
  const win = BrowserWindow.getAllWindows().find((w) => !isRadioWindow(w))
  if (!win) {
    // On macOS the app outlives its window; a new one opens on the Updates tab by itself.
    app.emit('activate')
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (updates) win.webContents.send('feed:show')
}

/**
 * Shows a system notification where the system has them.
 * `updates` says the notification is about cards in the Updates tab, which a click then opens.
 */
export function notify(title: string, body: string, updates = true): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body })
  shown.add(notification)
  notification.on('click', () => {
    shown.delete(notification)
    showWindow(updates)
  })
  notification.on('close', () => shown.delete(notification))
  notification.on('failed', (_e, error) => {
    shown.delete(notification)
    console.error('Could not show a notification:', error)
  })
  notification.show()
}

/** Whether the user is looking at the app right now, so a notification would only interrupt. */
export const appInFront = (): boolean => Boolean(BrowserWindow.getFocusedWindow())
