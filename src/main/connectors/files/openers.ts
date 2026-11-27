import { shell } from 'electron'
import { stat } from 'fs/promises'
import { extname } from 'path'
import { getSettings, updateSettings } from '../../store/settings'
import { run } from '../network'

// Which app opens each kind of file from My Computer. The user picks an app for a file
// ending (My Computer › Settings); a file with no app picked opens in whatever macOS would
// open it with.

/** A file ending as the settings keep it: lower case, with no dot. Empty if it is not one. */
export function cleanType(value: unknown): string {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const ending = text.replace(/^\*?\./, '')
  return /^[a-z0-9_+-]{1,20}$/.test(ending) ? ending : ''
}

/** Sets the app that opens files with these endings, or with null goes back to the system's. */
export async function setOpener(types: unknown, app: unknown): Promise<void> {
  const endings = [...new Set((Array.isArray(types) ? types : []).map(cleanType).filter(Boolean))]
  if (!endings.length) {
    throw new Error('Give a file type by its ending, such as pdf or jpg.')
  }
  const openers = { ...getSettings().fileOpeners }
  if (app === null) {
    for (const ending of endings) delete openers[ending]
  } else {
    const path = typeof app === 'string' ? app.trim().replace(/\/+$/, '') : ''
    const info = path.endsWith('.app') ? await stat(path).catch(() => null) : null
    if (!info?.isDirectory()) throw new Error('Choose an app, such as one in Applications.')
    for (const ending of endings) openers[ending] = path
  }
  updateSettings({ fileOpeners: openers })
}

/** Opens a file in the app picked for its kind, or in the system's own choice. */
export async function openFile(full: string): Promise<void> {
  const app = getSettings().fileOpeners[extname(full).slice(1).toLowerCase()]
  if (!app) {
    const problem = await shell.openPath(full)
    if (problem) throw new Error(problem)
    return
  }
  if (!(await stat(app).catch(() => null))) {
    throw new Error(
      `${app} is no longer there. Pick another app for this file type in My Computer › Settings.`
    )
  }
  const res = await run('/usr/bin/open', ['-a', app, '--', full], '', 20_000)
  if (res.code !== 0) {
    throw new Error(res.stderr.trim().split('\n').pop() || 'The app could not open the file.')
  }
}
