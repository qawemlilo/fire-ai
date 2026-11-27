import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Check, CircleHelp, ExternalLink, MapPin, Video, X } from 'lucide-react'
import type { CalendarAttendee, CalendarEntry } from '../../../shared/types'
import { useApp } from '../store'

// One calendar event's details, opened from its row in the left column. Like the story reader and
// the reminder it is a panel over the updates and chat column.

const iconButton = 'rounded-full p-2 text-muted hover:bg-line hover:text-ink'

/** An all-day event's dates are bare ("2026-12-14"), to be read as local midnight rather than UTC. */
const localDay = (date: string): Date => new Date(`${date}T00:00`)

const day = (d: Date): string =>
  d.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })

const clock = (d: Date): string =>
  d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/** "Monday 14 December 2026 · 09:00 – 10:00", or the day or days of an all-day event. */
function when(e: CalendarEntry): string {
  if (e.allDay) {
    const first = localDay(e.start)
    // Google gives the day after the last one as the end.
    const last = localDay(e.end || e.start)
    last.setDate(last.getDate() - 1)
    return last > first ? `${day(first)} – ${day(last)}` : `${day(first)} · All day`
  }
  const start = new Date(e.start)
  const end = new Date(e.end)
  if (Number.isNaN(end.getTime())) return `${day(start)} · ${clock(start)}`
  return start.toDateString() === end.toDateString()
    ? `${day(start)} · ${clock(start)} – ${clock(end)}`
    : `${day(start)} ${clock(start)} – ${day(end)} ${clock(end)}`
}

/** "1 hr 30 min", for events with a start and end time. */
function duration(e: CalendarEntry): string {
  if (e.allDay) return ''
  const minutes = Math.round((new Date(e.end).getTime() - new Date(e.start).getTime()) / 60_000)
  if (!Number.isFinite(minutes) || minutes <= 0) return ''
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h && `${h} hr`, m && `${m} min`].filter(Boolean).join(' ')
}

/** Google stores an event's notes as HTML or plain text; either way this is their text alone. */
function plainText(description: string): string {
  if (!/<[a-z][^>]*>/i.test(description)) return description.trim()
  const withBreaks = description
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
  // Parsed into a document of its own, so nothing in it runs or loads.
  const text = new DOMParser().parseFromString(withBreaks, 'text/html').body.textContent ?? ''
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

const isLink = (text: string): boolean => /^https?:\/\/\S+$/.test(text)

/** Text with the web addresses in it turned into links that open in the browser. */
function Linked({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {text.split(/(https?:\/\/[^\s<>"')\]]+)/g).map((part, n) =>
        n % 2 ? (
          <button
            key={n}
            className="inline text-left break-all text-accent hover:underline"
            onClick={() => void window.api.openExternal(part)}
          >
            {part}
          </button>
        ) : (
          part
        )
      )}
    </>
  )
}

const RESPONSE: Record<NonNullable<CalendarAttendee['response']>, string> = {
  accepted: 'Going',
  declined: 'Not going',
  tentative: 'Maybe',
  needsAction: 'No reply yet'
}

function ResponseIcon({ response }: { response: CalendarAttendee['response'] }): React.JSX.Element {
  if (response === 'accepted') return <Check size={15} className="shrink-0 text-ok" />
  if (response === 'declined') return <X size={15} className="shrink-0 text-bad" />
  return <CircleHelp size={15} className="shrink-0 text-muted" />
}

function Panel({ event: e }: { event: CalendarEntry }): React.JSX.Element {
  const close = useApp((s) => s.closeEvent)
  const [closing, setClosing] = useState(false)
  // True once the panel has finished sliding in and fully covers what is under it.
  const [settled, setSettled] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panel.current?.focus()
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') setClosing(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const length = duration(e)
  const notes = e.description ? plainText(e.description) : ''
  const guests = e.attendees ?? []

  return (
    // Starts below the header so the tabs and window buttons stay in reach.
    <div className="no-drag absolute inset-x-0 top-14 bottom-0 z-[5] overflow-hidden px-3 pb-3">
      <div
        ref={panel}
        role="dialog"
        aria-label={`Event: ${e.title}`}
        tabIndex={-1}
        data-closing={closing || undefined}
        data-reader-settled={(settled && !closing) || undefined}
        className="reader flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card outline-none"
        onAnimationEnd={(ev) => {
          if (ev.target !== ev.currentTarget) return
          if (closing) close()
          else setSettled(true)
        }}
      >
        <header className="flex shrink-0 items-center gap-1 py-2.5 pr-3 pl-8">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13.5px] font-medium text-muted">
            <CalendarDays size={15} className="shrink-0" />
            Event
          </span>
          {e.link && (
            <button
              className={iconButton}
              aria-label="Open in Google Calendar"
              title="Open in Google Calendar"
              onClick={() => void window.api.openExternal(e.link!)}
            >
              <ExternalLink size={17} />
            </button>
          )}
          <button
            className={iconButton}
            aria-label="Close the event"
            title="Close (Esc)"
            onClick={() => setClosing(true)}
          >
            <X size={18} />
          </button>
        </header>

        <div className="reader-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="selectable mx-auto w-full max-w-[68ch] px-8 pt-2 pb-14">
            <h2 className="text-[26px] leading-tight font-semibold tracking-tight">{e.title}</h2>
            <p className="mt-2 text-[15px]">
              {when(e)}
              {length && <span className="text-muted"> · {length}</span>}
            </p>

            {e.location && (
              <p className="mt-4 flex items-start gap-2 text-[15px]">
                <MapPin size={16} className="mt-0.5 shrink-0 text-muted" />
                <span className="min-w-0 break-words">
                  {isLink(e.location) ? <Linked text={e.location} /> : e.location}
                </span>
              </p>
            )}

            {e.meetingLink && (
              <button
                className="pill pill-dark mt-6"
                title={e.meetingLink}
                onClick={() => void window.api.openExternal(e.meetingLink!)}
              >
                <Video size={15} className="shrink-0" />
                Join the call
              </button>
            )}

            {notes ? (
              <p className="mt-6 text-[16px] leading-relaxed break-words whitespace-pre-wrap">
                <Linked text={notes} />
              </p>
            ) : (
              <p className="mt-6 text-[15px] text-muted">No description.</p>
            )}

            {guests.length > 0 && (
              <section className="mt-8">
                <h3 className="text-[13px] font-medium text-muted">
                  {guests.length} {guests.length === 1 ? 'guest' : 'guests'}
                </h3>
                <ul className="mt-2 flex flex-col gap-1.5 text-[14.5px]">
                  {guests.map((a) => (
                    <li
                      key={a.email}
                      className="flex items-center gap-2"
                      title={RESPONSE[a.response ?? 'needsAction']}
                    >
                      <ResponseIcon response={a.response} />
                      <span className="min-w-0 truncate">
                        {a.name ?? a.email}
                        {a.self && <span className="text-muted"> (you)</span>}
                      </span>
                      <span className="sr-only">{RESPONSE[a.response ?? 'needsAction']}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {e.organizer && (
              <dl className="mt-8 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[14px]">
                <dt className="text-muted">Organised by</dt>
                <dd className="min-w-0 truncate">{e.organizer}</dd>
              </dl>
            )}

            {e.link && (
              <button className="pill mt-8" onClick={() => void window.api.openExternal(e.link!)}>
                <ExternalLink size={15} className="shrink-0" />
                Open in Google Calendar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function EventPanel(): React.JSX.Element | null {
  const event = useApp((s) => s.eventOpen)
  return event ? <Panel key={`${event.id}:${event.start}`} event={event} /> : null
}
