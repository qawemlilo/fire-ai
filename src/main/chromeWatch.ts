import { unwatchFile, watchFile } from 'node:fs'
import { join } from 'node:path'
import { CHROME_FILES, chromeDir, chromeEntries, isProfile } from './connectors/bookmarks'
import { bookmarksChanged } from './feed'
import { syncChromeBookmarks } from './store/db'
import { getSettings } from './store/settings'

// Following Chrome's bookmarks: for each profile chosen in Settings › Chrome, the app looks at
// the files Chrome keeps that profile's bookmarks in whenever they change, and carries what
// changed over to the bookmarks here. A page bookmarked on a phone or another computer reaches
// those files through Chrome's own sync, so it arrives here too, once Chrome on this computer
// has been open to receive it. Chrome's files are only ever read.

/** How often each file is checked for having been rewritten. */
const EVERY_MS = 5_000
/** Chrome rewrites a file in steps; it is read once it has been still this long. */
const SETTLE_MS = 1_500

/** The files being watched, by profile. */
const watched = new Map<string, string[]>()
const timers = new Map<string, NodeJS.Timeout>()

/** Reads a profile's bookmarks now and brings the app's up to date with them. */
async function look(profile: string): Promise<void> {
  try {
    const entries = await chromeEntries(profile)
    // Unfollowed while the files were being read.
    if (!watched.has(profile)) return
    const result = syncChromeBookmarks(profile, entries)
    if (result.added + result.changed + result.removed > 0) bookmarksChanged()
  } catch (err) {
    // Chrome may be part-way through writing, or the profile may be gone; the next change tries again.
    console.error(`Could not follow Chrome's bookmarks (${profile}).`, err)
  }
}

function soon(profile: string): void {
  clearTimeout(timers.get(profile))
  timers.set(
    profile,
    setTimeout(() => void look(profile), SETTLE_MS)
  )
}

/**
 * Starts and stops watching so that exactly the profiles chosen in Settings are followed.
 * Called at launch and whenever the choice changes. A profile is looked at once straight away,
 * which catches up on whatever changed while the app was closed.
 */
export function followChrome(): void {
  const wanted = new Set(getSettings().chromeFollow.filter(isProfile))
  for (const [profile, files] of watched) {
    if (wanted.has(profile)) continue
    for (const file of files) unwatchFile(file)
    clearTimeout(timers.get(profile))
    timers.delete(profile)
    watched.delete(profile)
  }
  for (const profile of wanted) {
    if (watched.has(profile)) continue
    const files = CHROME_FILES.map((name) => join(chromeDir(), profile, name))
    // Checked by time rather than by watching the file itself: Chrome replaces the file on
    // every save, which a watch on the old one would not see.
    for (const file of files) {
      watchFile(file, { interval: EVERY_MS, persistent: false }, (now, before) => {
        if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) soon(profile)
      })
    }
    watched.set(profile, files)
    void look(profile)
  }
}
