import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, ChevronLeft, ChevronRight, Droplets, Wind } from 'lucide-react'
import type {
  CalendarEntry,
  NewsItem,
  NewsPanel,
  WeatherReport,
  WeatherResult
} from '../../../shared/types'
import RadioCard from '../radio/RadioCard'
import LandingGrid from './LandingGrid'
import logo from '../assets/logo.svg'
import { ago, clockReading, time, toneColor, useCardData, useMinute, weatherLook } from '../glance'
import { useApp } from '../store'

// The landing screen: what the window shows at launch and after sitting unused for a while.
// Five tiles fill it: the time here and elsewhere, today's headlines one at a time, the month
// with today's events, the weather and the radio. All but the radio comes from the same panels
// as the left column's cards, and is set up there. Where each tile goes and how big it is are
// the user's to arrange (LandingGrid.tsx), so every tile has to cope with being small.

const Note = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <p className="text-[14px] leading-snug text-muted">{children}</p>
)

/** Cities shown under the big clock; the tile has room for two rows of them. */
const CITIES_SHOWN = 4

function ClockTile(): React.JSX.Element {
  const cities = useApp((s) => s.settings!.clockCities)
  const now = useMinute()
  // "9:41 PM" is drawn as large digits with a small "PM"; a 24-hour clock has no such part.
  const parts = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  }).formatToParts(now)
  const period = parts.find((p) => p.type === 'dayPeriod')?.value
  const digits = parts
    .filter((p) => p.type !== 'dayPeriod')
    .map((p) => p.value)
    .join('')
    .trim()

  return (
    <section className="landing-tile card flex min-w-0 flex-1 flex-col" aria-label="Clock">
      <p className="text-[16px] text-muted">
        {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
      </p>
      <p className="landing-time mt-1" aria-label={`${digits} ${period ?? ''}`}>
        {digits}
        {period && <span className="landing-period">{period}</span>}
      </p>
      <div className="landing-extra mt-auto min-h-0 pt-4">
        {cities.length === 0 ? (
          <Note>Add cities to the world clock card to see their time here.</Note>
        ) : (
          <ul className="grid grid-cols-2 gap-x-8 gap-y-3">
            {cities.slice(0, CITIES_SHOWN).map((city) => {
              const reading = clockReading(now, city.timezone)
              return (
                <li key={city.id} className="flex min-w-0 items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">{city.name}</span>
                    <span className="block truncate text-[12.5px] text-muted">
                      {reading?.note ?? 'Unknown time zone'}
                    </span>
                  </span>
                  <span className="shrink-0 text-[19px] font-light tabular-nums">
                    {reading?.time ?? '–'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}

/** Seconds each headline stays up. */
const SLIDE_SECONDS = 9
const SLIDES = 8
const DAY_MS = 24 * 60 * 60_000

/** A story's wide picture, asked for only once the story is about to be shown. */
function useWidePicture(id: string, wanted: boolean): string | null {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!wanted) return
    let stale = false
    void window.api.news.thumbnail(id, true).then((found) => !stale && setSrc(found))
    return () => {
      stale = true
    }
  }, [id, wanted])
  return src
}

function Slide(props: {
  item: NewsItem
  active: boolean
  /** The slide showing or the one after it, whose picture is fetched ahead of its turn. */
  near: boolean
  onRead: () => void
}): React.JSX.Element {
  const { item, active } = props
  const picture = useWidePicture(item.id, props.near)
  return (
    <article
      className="landing-slide absolute inset-0"
      data-active={active || undefined}
      data-pictured={picture ? true : undefined}
      inert={!active}
    >
      {picture && <img src={picture} alt="" className="absolute inset-0 size-full object-cover" />}
      <div className="landing-slide-text absolute inset-x-0 bottom-0 px-7 pt-16 pb-12">
        <p className="text-[13.5px] opacity-80">
          {[item.source, item.at ? ago(item.at) : ''].filter(Boolean).join(', ')}
        </p>
        <h2 className="landing-headline mt-1.5">
          <button
            className="text-left hover:underline"
            title="Read the story"
            onClick={props.onRead}
          >
            {item.title}
          </button>
        </h2>
        {item.summary && (
          <p className="landing-extra mt-2 line-clamp-2 max-w-[70ch] text-[14.5px] leading-snug opacity-85">
            {item.summary}
          </p>
        )}
      </div>
    </article>
  )
}

function HeadlinesTile(): React.JSX.Element {
  const load = useCallback(() => window.api.panels.news(), [])
  const { result } = useCardData<NewsPanel>(load)
  const openArticle = useApp((s) => s.openArticle)
  const showLanding = useApp((s) => s.showLanding)
  const [index, setIndex] = useState(0)
  const now = useMinute()

  // Today's stories; on a quiet day, whatever the feed has.
  const all = result?.ok ? result.data.items : []
  const recent = all.filter((i) => now.getTime() - i.at < DAY_MS)
  const items = (recent.length > 0 ? recent : all).slice(0, SLIDES)
  const count = items.length
  const at = count > 0 ? index % count : 0
  const go = (step: number): void => setIndex((at + step + count) % count)

  let body: React.ReactNode
  if (!result) body = <Note>Putting your headlines together…</Note>
  else if (!result.ok) body = <Note>Could not load the news. {result.message}</Note>
  else if (count === 0) body = <Note>No recent stories found.</Note>

  return (
    <section
      className="landing-tile landing-news card relative min-w-0 flex-1 overflow-hidden"
      aria-label="Today’s headlines"
      aria-roledescription="carousel"
    >
      {body ? (
        <div className="p-7">{body}</div>
      ) : (
        <>
          {items.map((item, i) => (
            <Slide
              key={item.id}
              item={item}
              active={i === at}
              near={i === at || i === (at + 1) % count}
              onRead={() => {
                openArticle(item)
                showLanding(false)
              }}
            />
          ))}
          <div className="landing-slide-nav absolute inset-x-7 bottom-5 flex items-center gap-3">
            {/* One bar per story. The one showing fills up, and moves on when it is full;
                it stops while the pointer or the keyboard is on the tile. */}
            <ol className="flex flex-1 gap-1.5" aria-hidden>
              {items.map((item, i) => (
                <li
                  key={item.id}
                  className="landing-bar h-[3px] flex-1 overflow-hidden rounded-full"
                >
                  {i === at && (
                    <span
                      key={index}
                      className="landing-bar-fill block h-full"
                      style={{ animationDuration: `${SLIDE_SECONDS}s` }}
                      onAnimationEnd={() => go(1)}
                    />
                  )}
                  {i < at && <span className="block h-full bg-current" />}
                </li>
              ))}
            </ol>
            <span className="text-[12.5px] tabular-nums opacity-80" aria-live="off">
              {at + 1} of {count}
            </span>
            <button
              className="rounded-full p-1 opacity-80 hover:opacity-100"
              aria-label="Previous headline"
              onClick={() => go(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="rounded-full p-1 opacity-80 hover:opacity-100"
              aria-label="Next headline"
              onClick={() => go(1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/** Which day the week starts on here, as a Date weekday number (0 is Sunday). */
function firstWeekday(): number {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
      weekInfo?: { firstDay: number }
    }
    const first = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay
    // The locale counts Monday as 1 and Sunday as 7.
    return typeof first === 'number' ? first % 7 : 1
  } catch {
    return 1
  }
}

function Month({ today }: { today: Date }): React.JSX.Element {
  const year = today.getFullYear()
  const month = today.getMonth()
  const first = firstWeekday()
  const blanks = (new Date(year, month, 1).getDay() - first + 7) % 7
  const days = new Date(year, month + 1, 0).getDate()
  // Any week will do for the names; 2 January 2000 was a Sunday.
  const names = Array.from({ length: 7 }, (_, i) =>
    new Date(2000, 0, 2 + ((first + i) % 7)).toLocaleDateString(undefined, { weekday: 'narrow' })
  )
  return (
    <div className="landing-month flex shrink-0 flex-col">
      <h2 className="text-[17px] font-medium">
        {today.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
      </h2>
      <div className="mt-3 grid flex-1 grid-cols-7 content-between justify-items-center gap-y-0.5 text-[13.5px] tabular-nums">
        {names.map((name, i) => (
          <span key={i} className="text-[12px] text-muted" aria-hidden>
            {name}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`blank ${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const isToday = i + 1 === today.getDate()
          return (
            <span
              key={i}
              aria-current={isToday ? 'date' : undefined}
              className={`landing-day grid place-items-center rounded-full ${isToday ? 'bg-ink font-semibold text-surface' : ''}`}
            >
              {i + 1}
            </span>
          )
        })}
      </div>
    </div>
  )
}

const EVENTS_SHOWN = 4

function CalendarTile(): React.JSX.Element {
  const { result } = useCardData<CalendarEntry[]>(window.api.panels.calendar)
  const openSettings = useApp((s) => s.toggleSettings)
  const openEvent = useApp((s) => s.openEvent)
  const showLanding = useApp((s) => s.showLanding)
  const now = useMinute()

  let events: React.ReactNode
  if (!result) events = <Note>Loading…</Note>
  else if (!result.ok && result.reason === 'not-connected') {
    events = (
      <Note>
        <button
          className="text-accent hover:underline"
          onClick={() => {
            showLanding(false)
            openSettings(true)
          }}
        >
          Connect Google
        </button>{' '}
        to see today’s events.
      </Note>
    )
  } else if (!result.ok) events = <Note>Could not load your calendar. {result.message}</Note>
  else {
    // Late in the day the panel also carries tomorrow's events; this tile is about today.
    const tomorrow = new Date(now)
    tomorrow.setHours(24, 0, 0, 0)
    // An all-day start is a bare date, which must be read as local midnight rather than UTC.
    const todays = result.data.filter(
      (e) => new Date(e.allDay ? `${e.start}T00:00` : e.start) < tomorrow
    )
    events =
      todays.length === 0 ? (
        <Note>Nothing scheduled today.</Note>
      ) : (
        <>
          <ul className="landing-events flex flex-col gap-2">
            {todays.slice(0, EVENTS_SHOWN).map((e) => (
              <li key={e.id}>
                <button
                  className="flex w-full items-baseline gap-3 rounded-[var(--radius-tile)] bg-tile px-4 py-2.5 text-left hover:bg-bubble @max-[36rem]:flex-col @max-[36rem]:items-stretch @max-[36rem]:gap-0 @max-[36rem]:px-3 @max-[36rem]:py-1.5"
                  title="Show details"
                  onClick={() => {
                    openEvent(e)
                    showLanding(false)
                  }}
                >
                  <span className="w-14 shrink-0 text-[13.5px] text-muted tabular-nums @max-[36rem]:w-auto @max-[36rem]:text-[12px]">
                    {e.allDay ? 'All day' : time(e.start)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">{e.title}</span>
                    {e.location && (
                      <span className="block truncate text-[13px] text-muted">{e.location}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {todays.length > EVENTS_SHOWN && (
            <p className="landing-extra mt-2 text-[13px] text-muted">
              and {todays.length - EVENTS_SHOWN} more today
            </p>
          )}
        </>
      )
  }

  return (
    <section
      className="landing-tile card flex min-w-0 flex-1 gap-8 @max-[36rem]:gap-5"
      aria-label="Calendar"
    >
      <Month today={now} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden @max-[22rem]:hidden">
        <h2 className="mb-3 text-[17px] font-medium">Today</h2>
        {events}
      </div>
    </section>
  )
}

function Forecast({ report }: { report: WeatherReport }): React.JSX.Element {
  const { label, Icon, tone } = weatherLook(report.code, report.isDay)
  const speed = report.unit === 'fahrenheit' ? 'mph' : 'km/h'
  const hour = (at: number): string =>
    new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', timeZone: report.timezone })
  return (
    <>
      <div className="flex items-center gap-4 @max-[20rem]:gap-2.5">
        <Icon size={54} strokeWidth={1.5} style={{ color: toneColor(tone) }} aria-hidden />
        <span className="text-[64px] leading-none font-light tracking-tight tabular-nums">
          {report.temperature}°
        </span>
        <span className="min-w-0 text-[14px] leading-snug">
          <span className="block truncate text-[16px] font-medium">{label}</span>
          <span className="block truncate text-muted">
            High {report.high}°, low {report.low}°
          </span>
        </span>
      </div>
      <div className="landing-extra mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] text-muted">
        <span>Feels like {report.feelsLike}°</span>
        {report.rainChance !== undefined && (
          <span className="flex items-center gap-1" title="Chance of rain today">
            <Droplets size={13} style={{ color: toneColor('rain') }} aria-label="Chance of rain" />
            {report.rainChance}%
          </span>
        )}
        <span className="flex items-center gap-1" title="Wind">
          <Wind size={13} aria-label="Wind" />
          {report.wind} {speed}
        </span>
      </div>
      <ol className="mt-auto flex justify-between gap-1 pt-4">
        {report.hours.slice(0, 6).map((h) => {
          const look = weatherLook(h.code, h.isDay)
          return (
            <li key={h.at} className="flex min-w-0 flex-col items-center gap-1 text-[13px]">
              <span className="text-muted">{hour(h.at)}</span>
              <look.Icon
                size={19}
                aria-label={look.label}
                style={{ color: toneColor(look.tone) }}
              />
              <span className="font-medium tabular-nums">{h.temperature}°</span>
            </li>
          )
        })}
      </ol>
      <ol className="landing-extra mt-4 flex justify-between gap-1 border-t border-line pt-4">
        {report.days.slice(1, 6).map((d) => {
          const look = weatherLook(d.code, true)
          return (
            <li key={d.at} className="flex min-w-0 flex-col items-center gap-1 text-[13px]">
              <span className="text-muted">
                {new Date(d.at).toLocaleDateString(undefined, {
                  weekday: 'short',
                  timeZone: report.timezone
                })}
              </span>
              <look.Icon
                size={19}
                aria-label={look.label}
                style={{ color: toneColor(look.tone) }}
              />
              <span className="tabular-nums">
                <span className="font-medium">{d.high}°</span>
                <span className="text-muted"> {d.low}°</span>
              </span>
            </li>
          )
        })}
      </ol>
    </>
  )
}

function WeatherTile(): React.JSX.Element {
  const { result } = useCardData<WeatherResult[]>(window.api.panels.weather)
  const [picked, setPicked] = useState(0)
  const places = result?.ok ? result.data : []
  const place = places[Math.min(picked, places.length - 1)]

  let body: React.ReactNode
  if (!result) body = <Note>Loading…</Note>
  else if (!result.ok) body = <Note>Could not load the weather. {result.message}</Note>
  else if (!place) body = <Note>Add a place to the weather card to see its forecast here.</Note>
  else if ('error' in place) body = <Note>Could not load the weather. {place.error}</Note>
  else body = <Forecast report={place} />

  return (
    <section className="landing-tile card flex min-w-0 flex-1 flex-col" aria-label="Weather">
      {places.length > 0 && (
        <div
          className="mb-3 flex shrink-0 gap-1.5 overflow-hidden"
          role="tablist"
          aria-label="Places"
        >
          {places.map((p, i) => {
            const selected = p === place
            return (
              <button
                key={p.location.id}
                role="tab"
                aria-selected={selected}
                className={`shrink-0 rounded-full px-3 py-1 text-[13.5px] ${selected ? 'bg-tile font-medium text-ink' : 'text-muted hover:text-ink'}`}
                onClick={() => setPicked(i)}
              >
                {p.location.name}
              </button>
            )
          })}
        </div>
      )}
      {body}
    </section>
  )
}

/**
 * How many update cards are waiting, beside the button that opens the app. It turns orange and
 * counts the new ones when cards arrive while the landing screen is up. Clicking opens them.
 */
function UpdatesNotice(): React.JSX.Element {
  const feed = useApp((s) => s.feed)
  const known = useApp((s) => s.landingKnown)
  const showLanding = useApp((s) => s.showLanding)
  const setTab = useApp((s) => s.setTab)
  const fresh = feed.filter((c) => !known.includes(c.id)).length
  const count = fresh || feed.length
  const text =
    count === 0 ? 'No updates' : `${count} ${fresh ? 'new ' : ''}update${count === 1 ? '' : 's'}`
  return (
    <button
      className={`pill no-drag ml-auto py-1.5 ${fresh ? 'pill-fire' : ''}`}
      title="Open your updates"
      disabled={count === 0}
      onClick={() => {
        setTab('updates')
        showLanding(false)
      }}
    >
      <Bell size={15} aria-hidden />
      {/* Read out when the count changes, so new updates are announced too. */}
      <span aria-live="polite">{text}</span>
    </button>
  )
}

export default function Landing(): React.JSX.Element {
  const showLanding = useApp((s) => s.showLanding)
  const open = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    open.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') showLanding(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showLanding])

  return (
    <div
      className="landing fixed inset-0 z-20 flex flex-col"
      role="dialog"
      aria-label="Landing screen"
    >
      {/* Room for the macOS window buttons; also a handle to drag the window. */}
      <header className="drag flex h-14 shrink-0 items-center gap-1.5 pr-5 pl-[88px]">
        <img src={logo} alt="" className="size-6" />
        <span className="text-[14px] font-semibold tracking-tight">FireAI</span>
        <UpdatesNotice />
        <button
          ref={open}
          className="pill no-drag ml-1.5 py-1.5"
          title="Esc"
          onClick={() => showLanding(false)}
        >
          Open FireAI
        </button>
      </header>
      <LandingGrid
        tiles={{
          clock: { name: 'clock', node: <ClockTile /> },
          news: { name: 'headlines', node: <HeadlinesTile /> },
          calendar: { name: 'calendar', node: <CalendarTile /> },
          weather: { name: 'weather', node: <WeatherTile /> },
          radio: {
            name: 'radio',
            node: <RadioCard className="min-w-0 flex-1" onOpen={() => showLanding(false)} />
          }
        }}
      />
    </div>
  )
}
