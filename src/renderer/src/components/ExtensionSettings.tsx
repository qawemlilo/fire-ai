import { useEffect, useState } from 'react'
import type { ExtensionStatus } from '../../../shared/extension'

// Saving pages from Chrome: turning it on makes a pairing code, which the user pastes into the
// extension's options. The steps for installing the extension are in docs/setup.md.

const button =
  'rounded-md border border-line bg-raised px-3 py-1.5 text-[13px] hover:border-muted disabled:opacity-50'
const primary =
  'rounded-md bg-ink px-3 py-1.5 text-[13px] font-semibold text-surface hover:opacity-90 disabled:opacity-50'

const reason = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

export default function ExtensionSettings(): React.JSX.Element {
  const [status, setStatus] = useState<ExtensionStatus | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const run = (work: Promise<ExtensionStatus>): void => {
    setCopied(false)
    work
      .then((s) => {
        setStatus(s)
        setError('')
      })
      .catch((err) => setError(reason(err)))
  }

  useEffect(() => {
    window.api.extension
      .status()
      .then(setStatus)
      .catch((err) => setError(reason(err)))
  }, [])

  const code = status?.code
  return (
    <>
      <p className="text-[13px] leading-snug text-muted">
        The FireAI extension for Chrome adds a button, a keyboard shortcut and a right-click entry
        that save the page you are on to your bookmarks here, in a folder you choose. On Trello,
        right-clicking an open ticket opens a panel with your projects and their lists, and saves
        the ticket to the one you pick. FireAI has to be open for either to arrive.
      </p>
      {status && !code && (
        <div>
          <button className={primary} onClick={() => run(window.api.extension.newCode())}>
            Turn on and show the pairing code
          </button>
        </div>
      )}
      {status && code && (
        <>
          <p className="text-[13px] leading-snug" aria-live="polite">
            {status.listening ? (
              'On. FireAI is taking saves from the extension that has this code.'
            ) : (
              <span className="text-bad">
                Not working: {status.error ?? 'FireAI could not start listening.'}
              </span>
            )}
          </p>
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium">Pairing code</span>
            <span className="flex gap-2">
              <input
                readOnly
                value={code}
                className="selectable w-full rounded-md border border-line bg-raised px-2.5 py-1.5 font-mono text-[13px] outline-none focus:border-accent"
                onFocus={(e) => e.target.select()}
              />
              <button
                type="button"
                className={`${button} shrink-0`}
                onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </span>
            <span className="mt-1 block text-xs leading-snug text-muted">
              Paste it into the extension: right-click its button in Chrome’s toolbar, choose
              Options, and save. Anyone with this code and access to this computer could add
              bookmarks and tickets, so treat it like a password.
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              title="The extension stops working until it is given the new code"
              onClick={() => run(window.api.extension.newCode())}
            >
              Make a new code
            </button>
            <button className={button} onClick={() => run(window.api.extension.turnOff())}>
              Turn off
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-bad">
          {error}
        </p>
      )}
    </>
  )
}
