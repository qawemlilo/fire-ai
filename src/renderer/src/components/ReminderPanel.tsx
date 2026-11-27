import { useEffect, useRef, useState } from 'react'
import { AlarmClock, Check, ExternalLink, Pencil, Trash2, X } from 'lucide-react'
import type { Reminder } from '../../../shared/types'
import { CHANNELS } from '../reminders'
import { useApp } from '../store'

// One reminder's details, opened from its row in the left column. Like the story reader and the
// shopping list it is a panel over the updates and chat column.

const iconButton = 'rounded-full p-2 text-muted hover:bg-line hover:text-ink'

/** "Monday 14 December 2026 at 09:00". */
const fullTime = (at: number): string =>
  new Date(at).toLocaleString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })

/** "in 3 days", "in 2 hours", "5 minutes ago". */
function relative(at: number): string {
  const diff = at - Date.now()
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400_000],
    ['hour', 3_600_000],
    ['minute', 60_000]
  ]
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  for (const [unit, ms] of units) {
    if (Math.abs(diff) >= ms || unit === 'minute') return format.format(Math.round(diff / ms), unit)
  }
  return ''
}

/** A time as a datetime-local input wants it: "2026-12-14T09:00", in local time. */
function toInput(at: number): string {
  const d = new Date(at)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The message of a failed call to the main process, without Electron's prefix. */
const reason = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/** The reminder's time, with a button that turns it into a date and time picker. */
function DueTime({ reminder: r }: { reminder: Reminder }): React.JSX.Element {
  const reschedule = useApp((s) => s.rescheduleReminder)
  const [value, setValue] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  /** The earliest time the picker offers: when it was opened. */
  const [min, setMin] = useState('')

  const cancel = (): void => {
    setValue(null)
    setError('')
  }

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (value === null) return
    // Read as local time, the way the picker shows it.
    const at = new Date(value).getTime()
    if (!Number.isFinite(at)) return setError('Pick a date and a time.')
    if (at === r.dueAt) return cancel()
    if (at <= Date.now()) return setError('Pick a time that has not passed yet.')
    setSaving(true)
    try {
      await reschedule(r.id, at)
      cancel()
    } catch (err) {
      setError(reason(err))
    } finally {
      setSaving(false)
    }
  }

  if (value === null) {
    return (
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[15px]">
        <span>
          {fullTime(r.dueAt)}
          <span className="text-muted"> · {relative(r.dueAt)}</span>
        </span>
        <button
          className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[13.5px] font-medium text-accent hover:bg-line"
          title="Change the date and time"
          onClick={() => {
            setMin(toInput(Date.now()))
            setValue(toInput(r.dueAt))
          }}
        >
          <Pencil size={13} />
          Change
        </button>
      </p>
    )
  }

  return (
    <form className="mt-3" onSubmit={(e) => void save(e)}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="datetime-local"
          value={value}
          min={min}
          required
          autoFocus
          aria-label="Date and time"
          aria-invalid={Boolean(error) || undefined}
          className="rounded-full bg-tile px-4 py-2 text-[15px] outline-none focus:bg-bubble"
          onChange={(e) => {
            setValue(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => {
            // Escape here puts the picker away, not the whole panel.
            if (e.key === 'Escape') {
              e.stopPropagation()
              e.nativeEvent.stopImmediatePropagation()
              cancel()
            }
          }}
        />
        <button type="submit" className="pill pill-dark" disabled={saving}>
          <Check size={15} className="shrink-0" />
          Save
        </button>
        <button type="button" className="pill" onClick={cancel}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[13.5px] text-bad">
          {error}
        </p>
      )}
    </form>
  )
}

const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function Panel({ reminder: r }: { reminder: Reminder }): React.JSX.Element {
  const close = useApp((s) => s.closeReminder)
  const remove = useApp((s) => s.removeReminder)
  const [closing, setClosing] = useState(false)
  // True once the panel has finished sliding in and fully covers what is under it.
  const [settled, setSettled] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panel.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      // Escape in a box being typed in belongs to that box.
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) setClosing(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    // Starts below the header so the tabs and window buttons stay in reach.
    <div className="no-drag absolute inset-x-0 top-14 bottom-0 z-[5] overflow-hidden px-3 pb-3">
      <div
        ref={panel}
        role="dialog"
        aria-label={`Reminder: ${r.title}`}
        tabIndex={-1}
        data-closing={closing || undefined}
        data-reader-settled={(settled && !closing) || undefined}
        className="reader flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card outline-none"
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return
          if (closing) close()
          else setSettled(true)
        }}
      >
        <header className="flex shrink-0 items-center gap-1 py-2.5 pr-3 pl-8">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13.5px] font-medium text-muted">
            <AlarmClock size={15} className="shrink-0" />
            Reminder
          </span>
          {r.url && (
            <button
              className={iconButton}
              aria-label="Open the page this reminder is about"
              title="Open the page this reminder is about"
              onClick={() => void window.api.openExternal(r.url!)}
            >
              <ExternalLink size={17} />
            </button>
          )}
          <button
            className={iconButton}
            aria-label="Close the reminder"
            title="Close (Esc)"
            onClick={() => setClosing(true)}
          >
            <X size={18} />
          </button>
        </header>

        <div className="reader-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="selectable mx-auto w-full max-w-[68ch] px-8 pt-2 pb-14">
            <h2 className="text-[26px] leading-tight font-semibold tracking-tight">{r.title}</h2>
            <DueTime reminder={r} />

            {r.details ? (
              <p className="mt-6 text-[16px] leading-relaxed whitespace-pre-wrap">{r.details}</p>
            ) : (
              <p className="mt-6 text-[15px] text-muted">No further details.</p>
            )}

            {r.url && (
              <button
                className="mt-6 flex max-w-full items-center gap-1.5 text-[14.5px] font-medium text-accent hover:underline"
                title={r.url}
                onClick={() => void window.api.openExternal(r.url!)}
              >
                <ExternalLink size={15} className="shrink-0" />
                <span className="truncate">{host(r.url)}</span>
              </button>
            )}

            <dl className="mt-8 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[14px]">
              <dt className="text-muted">Remind me by</dt>
              <dd className="flex flex-wrap gap-x-4 gap-y-1">
                {r.channels.map((c) => (
                  <span key={c} className="flex items-center gap-1.5">
                    {CHANNELS[c].icon}
                    {CHANNELS[c].name}
                  </span>
                ))}
              </dd>
              <dt className="text-muted">Set</dt>
              <dd>{fullTime(r.createdAt)}</dd>
            </dl>

            <button className="pill mt-8" onClick={() => void remove(r.id)}>
              <Trash2 size={15} className="shrink-0" />
              Cancel reminder
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function ReminderPanel(): React.JSX.Element | null {
  const reminder = useApp((s) => s.reminders.find((r) => r.id === s.reminderOpen))
  // Gone once it fires or is cancelled, which closes the panel.
  return reminder ? <Panel key={reminder.id} reminder={reminder} /> : null
}
