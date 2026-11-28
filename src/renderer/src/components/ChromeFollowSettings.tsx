import { useEffect, useState } from 'react'
import type { ChromeProfile, Settings, SettingsView } from '../../../shared/types'

// Following Chrome's bookmarks: a tick for each Chrome profile on this computer. The app then
// keeps its bookmarks up to date with that profile's, including what Chrome syncs in from a
// phone or another computer. The watching itself is src/main/chromeWatch.ts.

export default function ChromeFollowSettings(props: {
  settings: SettingsView
  update: (patch: Partial<Settings>) => Promise<void>
}): React.JSX.Element {
  const { settings, update } = props
  const [profiles, setProfiles] = useState<ChromeProfile[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    window.api.bookmarks
      .chromeProfiles()
      .then(setProfiles)
      .catch(() => setProfiles([]))
  }, [])

  const followed = settings.chromeFollow
  // A followed profile stays listed even when Chrome no longer has it, so it can be unticked.
  const rows: ChromeProfile[] = [
    ...(profiles ?? []),
    ...followed
      .filter((id) => !(profiles ?? []).some((p) => p.id === id))
      .map((id) => ({ id, name: id, count: 0 }))
  ]

  const toggle = (id: string, on: boolean): void => {
    setError('')
    update({ chromeFollow: on ? [...followed, id] : followed.filter((f) => f !== id) }).catch(
      (err) => setError(err instanceof Error ? err.message : String(err))
    )
  }

  return (
    <>
      <p className="text-[13px] leading-snug text-muted">
        FireAI can watch the bookmarks Chrome keeps on this computer and keep its own up to date
        with them: a page you bookmark in Chrome appears here, and one you rename, move or remove
        there is renamed, moved or removed here. Pages bookmarked on your phone or another computer
        arrive too, as soon as Chrome on this computer has synced them, so Chrome needs to be signed
        in to the same Google account with bookmark sync on, and to have been open. Nothing is ever
        changed in Chrome, and bookmarks you made or deleted in FireAI are left as they are.
      </p>
      {profiles === null ? (
        <p className="text-[13px] text-muted">Looking for Chrome…</p>
      ) : rows.length === 0 ? (
        <p className="text-[13px] text-muted">No Chrome bookmarks were found on this computer.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((p) => (
            <label key={p.id} className="flex items-start gap-2.5 text-[13px]">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--fire)]"
                checked={followed.includes(p.id)}
                onChange={(e) => toggle(p.id, e.target.checked)}
              />
              <span>
                <span className="font-medium">{p.name}</span>
                <span className="mt-0.5 block text-xs leading-snug text-muted">
                  {p.count === 1 ? '1 bookmark' : `${p.count.toLocaleString()} bookmarks`} in Chrome
                  {followed.includes(p.id) ? ' · following' : ''}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-bad">
          {error}
        </p>
      )}
    </>
  )
}
