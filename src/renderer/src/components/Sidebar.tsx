import { useCallback, useEffect, useState } from 'react'
import {
  AlarmClock,
  CalendarDays,
  ChevronDown,
  Clock,
  Cloud,
  CloudSun,
  Droplets,
  Folder,
  FolderKanban,
  FolderTree,
  FolderPlus,
  Globe,
  Hash,
  History,
  LayoutGrid,
  MapPin,
  MessagesSquare,
  Moon,
  Newspaper,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Rss,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Wind,
  X
} from 'lucide-react'
import type {
  Bookmark,
  CalendarEntry,
  ClockCity,
  NewsFeed,
  NewsItem,
  NewsPanel,
  Reminder,
  WeatherLocation,
  WeatherReport,
  WeatherResult
} from '../../../shared/types'
import logo from '../assets/logo.svg'
import { CHANNELS, reminderTime } from '../reminders'
import { confirmClearChats, pageAddress, useApp } from '../store'
import BookmarkButton from './BookmarkButton'
import NewFolderForm from './NewFolderForm'
import { DROP_RING, dragSource, useFolderDrop } from '../bookmarkDrag'
import { isRule, nameOf, useTree } from '../files'
import { ago, clockReading, time, toneColor, useCardData, useMinute, weatherLook } from '../glance'
import NewsVote from './NewsVote'
import RadioDock from '../radio/RadioDock'
import { StationIcon } from '../radio/skins/parts'
import { radio, statusText, useRadio } from '../radio/store'

// The left column holds only cards: self-contained glanceable summaries.
// To add one, write a component that renders <Card> and list it in <Sidebar>.

/** Which cards are folded away, remembered between launches. */
function readCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem('sidebar.collapsed') ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

/** `id` names the card for remembering whether it is collapsed; clicking the header toggles it. */
function Card(props: {
  id: string
  icon: React.ReactNode
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(() => Boolean(readCollapsed()[props.id]))
  const toggle = (): void => {
    setCollapsed(!collapsed)
    try {
      localStorage.setItem(
        'sidebar.collapsed',
        JSON.stringify({ ...readCollapsed(), [props.id]: !collapsed })
      )
    } catch {
      // Without storage the card still folds; it just opens again next launch.
    }
  }
  return (
    <section className="card shrink-0 p-5">
      {/* The header is the handle for dragging the card to a new place in the column. */}
      <header
        className={`flex cursor-grab items-center gap-2.5 active:cursor-grabbing ${collapsed ? '' : 'mb-3'}`}
        draggable
        data-card-handle
      >
        <button
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand' : 'Collapse'}
          onClick={toggle}
        >
          <span className="text-ink">{props.icon}</span>
          <h2 className="min-w-0 flex-1 truncate text-[16px] font-medium">{props.title}</h2>
          {collapsed && <ChevronDown size={16} className="shrink-0 text-muted" />}
        </button>
        {!collapsed && props.aside}
        {!collapsed && (
          <button
            className="rounded-full p-1 text-muted hover:text-ink"
            aria-label={`Collapse ${props.title}`}
            title="Collapse"
            onClick={toggle}
          >
            <ChevronDown size={16} className="rotate-180" />
          </button>
        )}
      </header>
      {!collapsed && props.children}
    </section>
  )
}

const Note = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <p className="text-[14px] leading-snug text-muted">{children}</p>
)

function CalendarCard(): React.JSX.Element {
  const { result, loading, reload } = useCardData<CalendarEntry[]>(window.api.panels.calendar)
  const openSettings = useApp((s) => s.toggleSettings)
  const openEvent = useApp((s) => s.openEvent)
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  })

  let body: React.ReactNode
  if (!result) body = <Note>Loading…</Note>
  else if (!result.ok && result.reason === 'not-connected') {
    body = (
      <Note>
        <button className="text-accent hover:underline" onClick={() => openSettings(true)}>
          Connect Google
        </button>{' '}
        to see today’s events.
      </Note>
    )
  } else if (!result.ok) body = <Note>Could not load your calendar. {result.message}</Note>
  else if (result.data.length === 0) body = <Note>Nothing scheduled today.</Note>
  else {
    // The panel includes tomorrow's events late in the day; list those under their own heading.
    const tomorrowStart = new Date()
    tomorrowStart.setHours(24, 0, 0, 0)
    // An all-day start is a bare date, which must be read as local midnight rather than UTC.
    const isTomorrow = (e: CalendarEntry): boolean =>
      new Date(e.allDay ? `${e.start}T00:00` : e.start) >= tomorrowStart
    const todays = result.data.filter((e) => !isTomorrow(e))
    const tomorrows = result.data.filter(isTomorrow)
    const row = (e: CalendarEntry): React.JSX.Element => (
      <button
        key={e.id}
        className="flex w-full items-baseline gap-3 rounded-[var(--radius-tile)] bg-tile px-4 py-3 text-left hover:bg-bubble"
        title="Show details"
        onClick={() => openEvent(e)}
      >
        <span className="w-14 shrink-0 text-[14px] text-muted tabular-nums">
          {e.allDay ? 'All day' : time(e.start)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium">{e.title}</span>
          {e.location && (
            <span className="block truncate text-[13px] text-muted">{e.location}</span>
          )}
        </span>
      </button>
    )
    body = (
      <div className="flex flex-col gap-2">
        {todays.length > 0 ? todays.map(row) : <Note>Nothing scheduled today.</Note>}
        {tomorrows.length > 0 && (
          <>
            <h3 className="mt-2 text-[13px] font-medium text-muted">Tomorrow</h3>
            {tomorrows.map(row)}
          </>
        )}
      </div>
    )
  }

  return (
    <Card
      id="calendar"
      icon={<CalendarDays size={19} />}
      title={today}
      aside={
        <button
          className="rounded-full p-1 text-muted hover:text-ink"
          onClick={reload}
          aria-label="Refresh calendar"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
        </button>
      }
    >
      {body}
    </Card>
  )
}

function ReminderRow({ reminder: r }: { reminder: Reminder }): React.JSX.Element {
  const remove = useApp((s) => s.removeReminder)
  const isOpen = useApp((s) => s.reminderOpen === r.id)
  const open = useApp((s) => s.openReminder)
  return (
    <li
      className={`group flex items-start gap-3 rounded-[var(--radius-tile)] px-3.5 py-3 ${isOpen ? 'bg-bubble' : 'bg-tile'}`}
    >
      <button
        className="min-w-0 flex-1 text-left"
        aria-current={isOpen || undefined}
        title="Show the details"
        onClick={() => open(r.id)}
      >
        <span className="block text-[15px] leading-snug group-hover:underline">{r.title}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
          <span className="truncate">{reminderTime(r.dueAt)}</span>
          {r.channels.map((c) => (
            <span
              key={c}
              className="shrink-0"
              role="img"
              aria-label={CHANNELS[c].name}
              title={CHANNELS[c].name}
            >
              {CHANNELS[c].icon}
            </span>
          ))}
        </span>
      </button>
      <button
        className="mt-0.5 shrink-0 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
        aria-label={`Cancel reminder: ${r.title}`}
        title="Cancel reminder"
        onClick={() => void remove(r.id)}
      >
        <X size={15} />
      </button>
    </li>
  )
}

function RemindersCard(): React.JSX.Element {
  const reminders = useApp((s) => s.reminders)
  const suggest = useApp((s) => s.suggest)
  return (
    <Card
      id="reminders"
      icon={<AlarmClock size={19} />}
      title="Reminders"
      aside={
        <button
          className="rounded-full p-1 text-muted hover:text-ink"
          aria-label="Set a reminder"
          title="Set a reminder"
          onClick={() => suggest('Remind me to ')}
        >
          <Plus size={16} />
        </button>
      }
    >
      {reminders.length === 0 ? (
        <Note>
          None set. Ask in the chat, for example “Remind me to buy tickets for the next South Africa
          cricket match”.
        </Note>
      ) : (
        <ul className="flex flex-col gap-2">
          {reminders.map((r) => (
            <ReminderRow key={r.id} reminder={r} />
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Today's detail for the location that is open: the numbers, then the coming hours. */
function WeatherDetail({ report }: { report: WeatherReport }): React.JSX.Element {
  const [weekOpen, setWeekOpen] = useState(false)
  const speed = report.unit === 'fahrenheit' ? 'mph' : 'km/h'
  const hour = (at: number): string =>
    new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', timeZone: report.timezone })
  return (
    <div className="px-4 pb-3.5">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        <span>Feels like {report.feelsLike}°</span>
        {report.rainChance !== undefined && (
          <span className="flex items-center gap-1" title="Chance of rain today">
            <Droplets size={13} style={{ color: toneColor('rain') }} />
            {report.rainChance}%
          </span>
        )}
        <span className="flex items-center gap-1" title="Wind">
          <Wind size={13} />
          {report.wind} {speed}
        </span>
      </div>
      <ol className="mt-3 flex justify-between gap-1">
        {report.hours.map((h) => {
          const { label, Icon, tone } = weatherLook(h.code, h.isDay)
          return (
            <li key={h.at} className="flex min-w-0 flex-col items-center gap-1 text-[12.5px]">
              <span className="text-muted">{hour(h.at)}</span>
              <Icon size={17} aria-label={label} style={{ color: toneColor(tone) }} />
              <span className="font-medium tabular-nums">{h.temperature}°</span>
            </li>
          )
        })}
      </ol>
      <button
        className="mt-3 flex w-full items-center justify-between border-t border-line pt-2.5 text-[13px] font-medium text-muted hover:text-ink"
        aria-expanded={weekOpen}
        onClick={() => setWeekOpen(!weekOpen)}
      >
        7-day forecast
        <ChevronDown size={15} className={weekOpen ? 'rotate-180' : ''} />
      </button>
      {weekOpen && (
        <ol className="mt-1 flex flex-col divide-y divide-line">
          {report.days.map((d, i) => {
            const { label, Icon, tone } = weatherLook(d.code, true)
            return (
              <li key={d.at} className="py-2">
                <div className="flex items-center gap-2 text-[14px]">
                  <span className="w-12 shrink-0 font-medium">
                    {i === 0
                      ? 'Today'
                      : new Date(d.at).toLocaleDateString(undefined, {
                          weekday: 'short',
                          timeZone: report.timezone
                        })}
                  </span>
                  <Icon
                    size={17}
                    className="shrink-0"
                    style={{ color: toneColor(tone) }}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{label}</span>
                  <span className="shrink-0 tabular-nums" title="Maximum and minimum temperature">
                    <span className="font-medium">{d.high}°</span>
                    <span className="text-muted"> / {d.low}°</span>
                  </span>
                </div>
                <div className="mt-1 flex gap-x-3.5 pl-14 text-[12.5px] text-muted tabular-nums">
                  {d.rainChance !== undefined && (
                    <span className="flex items-center gap-1" title="Chance of rain">
                      <Droplets
                        size={12}
                        style={{ color: toneColor('rain') }}
                        aria-label="Chance of rain"
                      />
                      {d.rainChance}%
                    </span>
                  )}
                  {d.cloudCover !== undefined && (
                    <span className="flex items-center gap-1" title="Cloud cover">
                      <Cloud size={12} aria-label="Cloud cover" />
                      {d.cloudCover}%
                    </span>
                  )}
                  <span className="flex items-center gap-1" title="Strongest wind">
                    <Wind size={12} aria-label="Wind" />
                    {d.wind} {speed}
                  </span>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

function WeatherRow(props: {
  result: WeatherResult
  open: boolean
  onToggle: () => void
  onRemove: () => void
}): React.JSX.Element {
  const { result } = props
  const { location } = result
  const failed = 'error' in result
  const look = failed ? null : weatherLook(result.code, result.isDay)
  return (
    <li className="group rounded-[var(--radius-tile)] bg-tile">
      <div className="flex items-center">
        <button
          className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"
          aria-expanded={props.open}
          disabled={failed}
          onClick={props.onToggle}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium">{location.name}</span>
            <span className="block truncate text-[13px] text-muted">
              {failed
                ? 'Could not load the weather.'
                : `${look!.label} · ${result.high}° / ${result.low}°`}
            </span>
          </span>
          {look && !failed && (
            <>
              <look.Icon
                size={22}
                className="shrink-0"
                style={{ color: toneColor(look.tone) }}
                aria-hidden
              />
              <span className="w-11 shrink-0 text-right text-[22px] font-semibold tabular-nums">
                {result.temperature}°
              </span>
            </>
          )}
        </button>
        <button
          className="-ml-1 w-0 shrink-0 overflow-hidden text-muted group-hover:w-7 hover:text-bad focus-visible:w-7"
          aria-label={`Remove ${location.name}`}
          title="Remove location"
          onClick={props.onRemove}
        >
          <X size={15} />
        </button>
      </div>
      {props.open && !failed && <WeatherDetail report={result} />}
    </li>
  )
}

/** A search box for adding a location; results appear as the name is typed. */
function AddLocation(props: {
  saved: { id: string }[]
  onAdd: (location: WeatherLocation) => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<WeatherLocation[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const name = query.trim()
    if (name.length < 2) return
    let stale = false
    // Wait for a pause in typing before asking.
    const timer = setTimeout(() => {
      window.api.weather
        .search(name)
        .then((places) => {
          if (stale) return
          setFound(places)
          setFailed(false)
        })
        .catch(() => !stale && setFailed(true))
    }, 300)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  const typed = query.trim().length >= 2
  return (
    <div className="mt-3">
      <input
        autoFocus
        value={query}
        maxLength={80}
        placeholder="Search for a city or town"
        aria-label="Search for a city or town"
        className="w-full rounded-full bg-tile px-4 py-2 text-[14px] outline-none placeholder:text-muted focus:bg-bubble"
        onChange={(e) => setQuery(e.target.value)}
      />
      {typed && failed && <p className="mt-2 text-[13px] text-bad">Could not search for places.</p>}
      {typed && !failed && found?.length === 0 && (
        <p className="mt-2 text-[13px] text-muted">No places found.</p>
      )}
      {typed && !failed && found && found.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {found.map((place) => {
            const have = props.saved.some((l) => l.id === place.id)
            return (
              <li key={place.id}>
                <button
                  className="w-full rounded-[14px] px-3 py-1.5 text-left text-[14px] hover:bg-tile disabled:opacity-50"
                  disabled={have}
                  onClick={() => props.onAdd(place)}
                >
                  {place.name}
                  {place.region && <span className="text-muted">, {place.region}</span>}
                  {have && <span className="text-muted"> (added)</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const MAX_LOCATIONS = 8

function WeatherCard(): React.JSX.Element {
  const { result, loading, reload } = useCardData<WeatherResult[]>(window.api.panels.weather)
  const settings = useApp((s) => s.settings!)
  const setSettings = useApp((s) => s.setSettings)
  const locations = settings.weatherLocations
  const [adding, setAdding] = useState(false)
  /** The location whose detail is showing; the first one until another is picked. */
  const [openId, setOpenId] = useState<string | null | undefined>(undefined)

  const save = async (patch: Parameters<typeof window.api.settings.update>[0]): Promise<void> => {
    setSettings(await window.api.settings.update(patch))
    reload()
  }
  const add = (place: WeatherLocation): void => {
    setAdding(false)
    setOpenId(place.id)
    void save({ weatherLocations: [...locations, place] })
  }
  const remove = (id: string): void =>
    void save({ weatherLocations: locations.filter((l) => l.id !== id) })

  const full = locations.length >= MAX_LOCATIONS
  let body: React.ReactNode
  if (locations.length === 0) {
    body = adding ? null : (
      <Note>
        <button className="text-accent hover:underline" onClick={() => setAdding(true)}>
          Add a location
        </button>{' '}
        to see its weather. You can add several.
      </Note>
    )
  } else if (!result) body = <Note>Loading…</Note>
  else if (!result.ok) body = <Note>Could not load the weather. {result.message}</Note>
  else {
    const shown = openId === undefined ? result.data[0]?.location.id : openId
    body = (
      <ul className="flex flex-col gap-2">
        {result.data.map((r) => (
          <WeatherRow
            key={r.location.id}
            result={r}
            open={r.location.id === shown}
            onToggle={() => setOpenId(r.location.id === shown ? null : r.location.id)}
            onRemove={() => remove(r.location.id)}
          />
        ))}
      </ul>
    )
  }

  const headerButton = 'rounded-full p-1 text-muted hover:text-ink disabled:opacity-40'
  return (
    <Card
      id="weather"
      icon={<CloudSun size={19} />}
      title="Weather"
      aside={
        <span className="flex items-center gap-1">
          <button
            className={`${headerButton} px-1.5 text-[13px] font-medium`}
            title={`Switch to ${settings.weatherUnit === 'celsius' ? 'Fahrenheit' : 'Celsius'}`}
            onClick={() =>
              void save({
                weatherUnit: settings.weatherUnit === 'celsius' ? 'fahrenheit' : 'celsius'
              })
            }
          >
            °{settings.weatherUnit === 'celsius' ? 'C' : 'F'}
          </button>
          <button
            className={headerButton}
            disabled={full && !adding}
            aria-label={adding ? 'Cancel adding a location' : 'Add a location'}
            title={
              adding
                ? 'Cancel'
                : full
                  ? `You can have up to ${MAX_LOCATIONS} locations`
                  : 'Add a location'
            }
            onClick={() => setAdding(!adding)}
          >
            {adding ? <X size={15} /> : <Plus size={15} />}
          </button>
          <button className={headerButton} onClick={reload} aria-label="Refresh weather">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </span>
      }
    >
      {body}
      {adding && <AddLocation saved={locations} onAdd={add} />}
    </Card>
  )
}

const MAX_CLOCK_CITIES = 12

function WorldClockCard(): React.JSX.Element {
  const settings = useApp((s) => s.settings!)
  const setSettings = useApp((s) => s.setSettings)
  const cities = settings.clockCities
  const [adding, setAdding] = useState(false)
  const now = useMinute()

  const save = async (next: ClockCity[]): Promise<void> =>
    setSettings(await window.api.settings.update({ clockCities: next }))
  const add = (place: WeatherLocation): void => {
    setAdding(false)
    if (!place.timezone) return
    void save([
      ...cities,
      { id: place.id, name: place.name, region: place.region, timezone: place.timezone }
    ])
  }

  const full = cities.length >= MAX_CLOCK_CITIES
  return (
    <Card
      id="clock"
      icon={<Clock size={19} />}
      title="World clock"
      aside={
        <button
          className="rounded-full p-1 text-muted hover:text-ink disabled:opacity-40"
          disabled={full && !adding}
          aria-label={adding ? 'Cancel adding a city' : 'Add a city'}
          title={
            adding
              ? 'Cancel'
              : full
                ? `You can have up to ${MAX_CLOCK_CITIES} cities`
                : 'Add a city'
          }
          onClick={() => setAdding(!adding)}
        >
          {adding ? <X size={15} /> : <Plus size={15} />}
        </button>
      }
    >
      {cities.length === 0 ? (
        !adding && (
          <Note>
            <button className="text-accent hover:underline" onClick={() => setAdding(true)}>
              Add a city
            </button>{' '}
            to keep track of its time. You can add several.
          </Note>
        )
      ) : (
        <ul className="flex flex-col gap-2">
          {cities.map((c) => {
            const reading = clockReading(now, c.timezone)
            const Icon = reading?.isDay ? Sun : Moon
            return (
              <li
                key={c.id}
                className="group flex items-center rounded-[var(--radius-tile)] bg-tile"
                title={[c.name, c.region].filter(Boolean).join(', ')}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{c.name}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {reading ? reading.note : 'Time zone not recognised.'}
                    </span>
                  </span>
                  {reading && (
                    <>
                      <Icon
                        size={17}
                        className="shrink-0"
                        style={{ color: toneColor(reading.isDay ? 'sun' : 'moon') }}
                        aria-label={reading.isDay ? 'Daytime' : 'Night'}
                      />
                      <span className="shrink-0 text-right text-[22px] font-semibold tabular-nums">
                        {reading.time}
                      </span>
                    </>
                  )}
                </div>
                <button
                  className="-ml-1 w-0 shrink-0 overflow-hidden text-muted group-hover:w-7 hover:text-bad focus-visible:w-7"
                  aria-label={`Remove ${c.name}`}
                  title="Remove city"
                  onClick={() => void save(cities.filter((x) => x.id !== c.id))}
                >
                  <X size={15} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {adding && <AddLocation saved={cities} onAdd={add} />}
    </Card>
  )
}

const MAX_NEWS_FEEDS = 20
/** Stories shown before "Show more". */
const NEWS_SHORT = 5

/** A story's picture, fetched after the headline so the list never waits on it. */
function NewsThumbnail({ id }: { id: string }): React.JSX.Element {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let stale = false
    void window.api.news.thumbnail(id).then((found) => !stale && setSrc(found))
    return () => {
      stale = true
    }
  }, [id])
  return src ? (
    <img src={src} alt="" className="size-[72px] shrink-0 rounded-[12px] object-cover" />
  ) : (
    <span className="grid size-[72px] shrink-0 place-items-center rounded-[12px] bg-line text-muted">
      <Newspaper size={22} aria-hidden />
    </span>
  )
}

/** One feed's stories. Remounted (via `key`) to load afresh when the feed or its makeup changes. */
/** The star and thumbs beside a story: shown on hover or focus, and always once used. */
function VoteSlot({ item }: { item: NewsItem }): React.JSX.Element {
  const voted = useApp((s) => Boolean(s.settings?.newsVotes.stories[item.id]))
  const url = pageAddress(item.url)
  const saved = useApp((s) => s.bookmarks.some((b) => b.url === url))
  return (
    <span
      className={`flex flex-col items-center py-1.5 pr-1.5 ${voted || saved ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}
    >
      <BookmarkButton item={item} size={13} />
      <NewsVote item={item} stacked size={13} />
    </span>
  )
}

function NewsList(props: { feedId?: string; onDetect: () => void }): React.JSX.Element {
  const { feedId } = props
  const openArticle = useApp((s) => s.openArticle)
  const openId = useApp((s) => s.article?.id)
  const load = useCallback(() => window.api.panels.news(feedId), [feedId])
  const { result, reload } = useCardData<NewsPanel>(load)
  // An opened story leaves the list, and the next best one takes its place.
  useEffect(() => {
    if (openId) reload()
  }, [openId, reload])
  const auto = useApp((s) => s.settings!.newsAuto)
  const [all, setAll] = useState(false)

  if (!result) {
    return <Note>{feedId ? 'Loading…' : 'Putting your headlines together…'}</Note>
  }
  if (!result.ok) return <Note>Could not load the news. {result.message}</Note>
  const { items, detected } = result.data
  return (
    <>
      {items.length === 0 ? (
        <Note>No recent stories found.</Note>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.slice(0, all ? undefined : NEWS_SHORT).map((n) => (
            <li
              key={n.id}
              className={`group flex items-start rounded-[var(--radius-tile)] hover:bg-bubble ${n.id === openId ? 'bg-bubble' : 'bg-tile'}`}
            >
              <button
                className="flex min-w-0 flex-1 items-start gap-3 p-3 text-left"
                title="Read the story"
                aria-pressed={n.id === openId}
                onClick={() => openArticle(n)}
              >
                <NewsThumbnail id={n.id} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-3 text-[14.5px] leading-snug font-medium">
                    {n.title}
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] text-muted">
                    {[n.feed, n.source, n.at ? ago(n.at) : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
              <VoteSlot item={n} />
            </li>
          ))}
        </ul>
      )}
      {items.length > NEWS_SHORT && (
        <button
          className="mt-2 text-[13px] font-medium text-muted hover:text-ink"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? 'Show fewer' : `Show ${items.length - NEWS_SHORT} more`}
        </button>
      )}
      {!feedId && auto && (
        <p className="mt-2 text-[12.5px] leading-snug text-muted">
          {detected && detected.length > 0
            ? `Picked for you: ${detected.map((f) => f.name).join(', ')}.`
            : 'Top stories for now. Your places and interests are picked up as you use the app.'}{' '}
          <button className="text-accent hover:underline" onClick={props.onDetect}>
            Detect again
          </button>
        </p>
      )}
    </>
  )
}

/** Adding a feed: a subject typed in, or a place found by search. */
function AddNewsFeed(props: {
  onAdd: (kind: NewsFeed['kind'], name: string) => void
}): React.JSX.Element {
  const settings = useApp((s) => s.settings!)
  const setSettings = useApp((s) => s.setSettings)
  const [kind, setKind] = useState<NewsFeed['kind']>('topic')
  const [topic, setTopic] = useState('')
  const tab = (k: NewsFeed['kind'], label: string): React.JSX.Element => (
    <button
      role="tab"
      aria-selected={kind === k}
      className={`rounded-full px-3 py-1 text-[13px] font-medium ${kind === k ? 'bg-ink text-surface' : 'text-muted hover:text-ink'}`}
      onClick={() => setKind(k)}
    >
      {label}
    </button>
  )
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div role="tablist" className="flex gap-1">
        {tab('topic', 'Topic')}
        {tab('location', 'Location')}
      </div>
      {kind === 'topic' ? (
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (topic.trim()) props.onAdd('topic', topic)
            setTopic('')
          }}
        >
          <input
            autoFocus
            value={topic}
            maxLength={60}
            placeholder="A subject, e.g. electric cars"
            aria-label="Topic to follow"
            className="min-w-0 flex-1 rounded-full bg-tile px-4 py-2 text-[14px] outline-none placeholder:text-muted focus:bg-bubble"
            onChange={(e) => setTopic(e.target.value)}
          />
          <button
            type="submit"
            disabled={!topic.trim()}
            aria-label="Add topic"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-surface disabled:opacity-25"
          >
            <Plus size={16} />
          </button>
        </form>
      ) : (
        <AddLocation saved={[]} onAdd={(place) => props.onAdd('location', place.name)} />
      )}
      <label className="mt-3 flex items-start gap-2 text-[13px] leading-snug text-muted">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={settings.newsAuto}
          onChange={async (e) =>
            setSettings(await window.api.settings.update({ newsAuto: e.target.checked }))
          }
        />
        Work out my places and interests for the “For you” feed
      </label>
    </div>
  )
}

function NewsCard(): React.JSX.Element {
  const settings = useApp((s) => s.settings!)
  const setSettings = useApp((s) => s.setSettings)
  const feeds = settings.newsFeeds
  const [picked, setPicked] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  /** The feeds take several rows, so only the open one shows until the user goes to switch. */
  const [choosing, setChoosing] = useState(false)
  const pick = (id: string | null): void => {
    setPicked(id)
    setChoosing(false)
  }
  /** Bumped to make the open feed load again. */
  const [round, setRound] = useState(0)
  const [detecting, setDetecting] = useState(false)
  const historyOpen = useApp((s) => s.newsHistoryOpen)
  const openNewsHistory = useApp((s) => s.openNewsHistory)
  const closeNewsHistory = useApp((s) => s.closeNewsHistory)
  // A feed that has been removed falls back to "For you".
  const selected = feeds.find((f) => f.id === picked)

  const save = async (next: NewsFeed[]): Promise<NewsFeed[]> => {
    const view = await window.api.settings.update({ newsFeeds: next })
    setSettings(view)
    return view.newsFeeds
  }
  const add = async (kind: NewsFeed['kind'], name: string): Promise<void> => {
    setAdding(false)
    const wanted = name.trim().toLowerCase()
    const saved = await save([...feeds, { id: '', kind, name }])
    setPicked(saved.find((f) => f.kind === kind && f.name.toLowerCase() === wanted)?.id ?? null)
  }
  const detect = (): void => {
    setDetecting(true)
    void window.api.news
      .detect()
      .then(async () => setSettings(await window.api.settings.get()))
      .finally(() => {
        setDetecting(false)
        setRound((n) => n + 1)
      })
  }

  const chip = (active: boolean): string =>
    `flex max-w-full items-center gap-1 rounded-full px-3 py-1 text-[13px] font-medium ${active ? 'bg-ink text-surface' : 'bg-tile hover:bg-bubble'}`
  const full = feeds.length >= MAX_NEWS_FEEDS
  const headerButton = 'rounded-full p-1 text-muted hover:text-ink disabled:opacity-40'
  return (
    <Card
      id="news"
      icon={<Newspaper size={19} />}
      title="Your headlines"
      aside={
        <span className="flex items-center gap-1">
          <button
            className={headerButton}
            disabled={full && !adding}
            aria-label={adding ? 'Cancel adding a feed' : 'Add a news feed'}
            title={
              adding
                ? 'Cancel'
                : full
                  ? `You can have up to ${MAX_NEWS_FEEDS} feeds`
                  : 'Add a topic or location'
            }
            onClick={() => setAdding(!adding)}
          >
            {adding ? <X size={15} /> : <Plus size={15} />}
          </button>
          <button
            className={`${headerButton} ${historyOpen ? 'text-ink' : ''}`}
            aria-label="Stories you have read"
            aria-pressed={historyOpen}
            title="Stories you have read"
            onClick={() => (historyOpen ? closeNewsHistory() : openNewsHistory())}
          >
            <History size={14} />
          </button>
          <button
            className={headerButton}
            onClick={() => setRound((n) => n + 1)}
            aria-label="Refresh headlines"
          >
            <RefreshCw size={14} />
          </button>
        </span>
      }
    >
      {!choosing && (
        <button
          className={`mb-3 ${chip(true)}`}
          aria-expanded={false}
          aria-label={`Showing ${selected?.name ?? 'For you'}. Choose another feed`}
          title="Choose another feed"
          onClick={() => setChoosing(true)}
        >
          {!selected ? (
            <Sparkles size={13} />
          ) : selected.kind === 'location' ? (
            <MapPin size={13} />
          ) : selected.kind === 'source' ? (
            <Rss size={13} />
          ) : (
            <Hash size={13} />
          )}
          <span className="truncate">{selected?.name ?? 'For you'}</span>
          <ChevronDown size={14} className="-mr-0.5 shrink-0 opacity-70" />
        </button>
      )}
      <div
        className={`mb-3 flex flex-wrap gap-1.5 ${choosing ? '' : 'hidden'}`}
        role="tablist"
        aria-label="News feeds"
      >
        <button
          role="tab"
          aria-selected={!selected}
          className={chip(!selected)}
          onClick={() => pick(null)}
        >
          <Sparkles size={13} />
          For you
        </button>
        {feeds.map((f) => {
          const active = f.id === selected?.id
          return (
            <span key={f.id} className={chip(active)}>
              <button
                role="tab"
                aria-selected={active}
                className="flex min-w-0 items-center gap-1"
                onClick={() => pick(f.id)}
              >
                {f.kind === 'location' ? (
                  <MapPin size={13} />
                ) : f.kind === 'source' ? (
                  <Rss size={13} />
                ) : (
                  <Hash size={13} />
                )}
                <span className="truncate">{f.name}</span>
              </button>
              {active && (
                <button
                  className="-mr-1 rounded-full opacity-70 hover:opacity-100"
                  aria-label={`Remove ${f.name}`}
                  title="Remove this feed"
                  onClick={() => void save(feeds.filter((x) => x.id !== f.id))}
                >
                  <X size={13} />
                </button>
              )}
            </span>
          )
        })}
      </div>
      {detecting ? (
        <Note>Working out your places and interests…</Note>
      ) : (
        <NewsList
          // "For you" is built from the saved feeds, so it reloads when they change.
          key={`${selected?.id ?? `for-you:${feeds.length}:${settings.newsAuto}`}:${round}`}
          feedId={selected?.id}
          onDetect={detect}
        />
      )}
      {adding && <AddNewsFeed onAdd={(kind, name) => void add(kind, name)} />}
    </Card>
  )
}

/** Bookmarks shown in the card; the rest are a click away. */
const BOOKMARKS_SHORT = 6

/** One row of the bookmarks card. It can be dragged, and a folder takes what is dropped on it. */
function BookmarkRow({ bookmark: b }: { bookmark: Bookmark }): React.JSX.Element {
  const openBookmarks = useApp((s) => s.openBookmarks)
  const visit = useApp((s) => s.visitBookmark)
  const folder = b.kind === 'folder'
  const { over, drop } = useFolderDrop(folder ? b.id : undefined)
  let site = ''
  try {
    site = b.url ? new URL(b.url).hostname.replace(/^www\./, '') : ''
  } catch {
    // Shown without its site.
  }
  return (
    <li {...dragSource(b)} {...drop}>
      <button
        className={`flex w-full items-center gap-3 rounded-[var(--radius-tile)] bg-tile px-3.5 py-2.5 text-left hover:bg-bubble ${over ? DROP_RING : ''}`}
        title={folder ? 'Open this folder' : b.story ? 'Read the story' : b.url}
        onClick={() => (folder ? openBookmarks(b.id) : visit(b))}
      >
        <span className="shrink-0 text-muted">
          {folder ? <Folder size={16} /> : b.story ? <Newspaper size={16} /> : <Globe size={16} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] leading-snug">{b.title}</span>
          {!folder && (
            <span className="block truncate text-[12.5px] text-muted">
              {[b.source, site].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

/** The top of the bookmarks, as a browser's bookmarks bar shows it. The whole set opens beside. */
function BookmarksCard(): React.JSX.Element {
  const all = useApp((s) => s.bookmarks)
  const isOpen = useApp((s) => s.bookmarksOpen !== null)
  const openBookmarks = useApp((s) => s.openBookmarks)
  const [naming, setNaming] = useState(false)
  const links = all.filter((b) => b.kind === 'link').length
  const top = all
    .filter((b) => !b.parentId)
    // Folders first, each kind in its saved order.
    .sort((a, z) => Number(z.kind === 'folder') - Number(a.kind === 'folder'))

  return (
    <Card
      id="bookmarks"
      icon={<Star size={19} />}
      title="Bookmarks"
      aside={
        links > 0 && (
          <span className="rounded-full bg-tile px-2.5 py-0.5 text-xs text-muted">{links}</span>
        )
      }
    >
      {top.length === 0 ? (
        <Note>No bookmarks yet. Star a news story to keep it, or bring yours in from Chrome.</Note>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {top.slice(0, BOOKMARKS_SHORT).map((b) => (
            <BookmarkRow key={b.id} bookmark={b} />
          ))}
        </ul>
      )}
      {naming ? (
        <NewFolderForm className="mt-3" onDone={() => setNaming(false)} />
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            className="pill"
            aria-pressed={isOpen}
            title="Search, organise and import bookmarks"
            onClick={() => openBookmarks()}
          >
            {all.length === 0 ? 'Add or import bookmarks' : `All bookmarks`}
          </button>
          <button className="pill" title="Make a bookmarks folder" onClick={() => setNaming(true)}>
            <FolderPlus size={15} className="shrink-0" />
            New folder
          </button>
        </div>
      )}
    </Card>
  )
}

/** Every project. Picking one opens its workspace in the right column. */
function ProjectsCard(): React.JSX.Element {
  const projects = useApp((s) => s.projects)
  const openId = useApp((s) => s.projectOpen)
  const openProject = useApp((s) => s.openProject)
  const newProject = useApp((s) => s.newProject)
  const gridOpen = useApp((s) => s.projectsOpen && !s.projectOpen && !s.filesOpen)
  const openProjects = useApp((s) => s.openProjects)
  const todos = useApp((s) => s.todos)
  const feed = useApp((s) => s.feed)

  return (
    <Card
      id="projects"
      icon={<FolderKanban size={19} />}
      title="Projects"
      aside={
        <button
          className="rounded-full p-1 text-muted hover:text-ink"
          aria-label="New project"
          title="New project"
          onClick={newProject}
        >
          <Plus size={16} />
        </button>
      }
    >
      {projects.length === 0 ? (
        <Note>
          No projects yet. A project keeps its board of tickets, updates, chats and To Do lists
          together; shopping lists, servers and a repository can be switched on for each.{' '}
          <button className="font-medium text-accent hover:underline" onClick={newProject}>
            Set one up
          </button>
        </Note>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {projects.map((p) => {
            const tasks = p.features.includes('todos')
              ? todos.filter((t) => t.projectId === p.id && !t.doneAt).length
              : 0
            const updates = feed.filter((c) => c.projectId === p.id).length
            return (
              <li key={p.id}>
                <button
                  className={`flex w-full items-center gap-2 rounded-[14px] px-2 py-2 text-left ${p.id === openId ? 'bg-tile' : 'hover:bg-tile/60'}`}
                  aria-current={p.id === openId}
                  onClick={() => void openProject(p.id)}
                >
                  <span className="min-w-0 flex-1 truncate text-[15px]">{p.title}</span>
                  {tasks > 0 && (
                    <span
                      className="shrink-0 text-[12.5px] text-muted tabular-nums"
                      title={`${tasks} open task${tasks === 1 ? '' : 's'}`}
                    >
                      {tasks} to do
                    </span>
                  )}
                  {updates > 0 && (
                    <span
                      className="shrink-0 rounded-full bg-fire px-1.5 text-[12px] font-medium text-fire-ink tabular-nums"
                      title={`${updates} update${updates === 1 ? '' : 's'} waiting`}
                    >
                      {updates}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {projects.length > 0 && (
        <button
          className="pill mt-3"
          aria-pressed={gridOpen}
          title="See every project side by side"
          onClick={openProjects}
        >
          <LayoutGrid size={15} className="shrink-0" />
          All projects
        </button>
      )}
    </Card>
  )
}

/** The file manager: the folders shared with it, and how many changes wait to be confirmed. */
function FilesCard(): React.JSX.Element {
  const grants = useApp((s) => s.fileGrants)
  const staged = useApp((s) => s.fileOps.length)
  const scripts = useApp((s) => s.fileScripts.length)
  const open = useApp((s) => s.filesOpen)
  const selected = useApp((s) => s.fileSelected?.path)
  const openFiles = useApp((s) => s.openFiles)
  const roots = grants.filter((g) => !isRule(g, grants) && g.permissions.includes('read'))

  return (
    <Card
      id="files"
      icon={<FolderTree size={19} />}
      title="My Computer"
      aside={
        <button
          className="rounded-full p-1 text-muted hover:text-ink"
          aria-label="Share a folder"
          title="Share a folder"
          onClick={() => openFiles('access')}
        >
          <Plus size={16} />
        </button>
      }
    >
      {grants.length === 0 ? (
        <Note>
          Browse and tidy folders on this Mac, by hand, with scripts or by asking the assistant.
          Nothing is reached until you share it.{' '}
          <button
            className="font-medium text-accent hover:underline"
            onClick={() => openFiles('access')}
          >
            Share a folder
          </button>
        </Note>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {roots.map((g) => (
            <li key={g.id}>
              <button
                className={`flex w-full items-center gap-2 rounded-[14px] px-2 py-1.5 text-left ${open && selected === g.path ? 'bg-tile' : 'hover:bg-tile/60'}`}
                title={g.path}
                onClick={() => {
                  if (g.folder !== false) useTree.getState().expand(g.path)
                  openFiles('browse', { path: g.path, folder: g.folder !== false })
                }}
              >
                <Folder size={15} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-[15px]">{nameOf(g.path)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {(staged > 0 || scripts > 0) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {staged > 0 && (
            <button
              className="rounded-full bg-fire px-2.5 py-1 text-[12.5px] font-medium text-fire-ink"
              onClick={() => openFiles('staged')}
            >
              {staged} change{staged === 1 ? '' : 's'} to confirm
            </button>
          )}
          {scripts > 0 && (
            <button
              className="rounded-full bg-tile px-2.5 py-1 text-[12.5px] font-medium"
              onClick={() => openFiles('scripts')}
            >
              {scripts} script{scripts === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

/** Favourites listed on the radio card. */
const RADIO_SHORT = 5

/** The radio: what is tuned in, the favourites one click away, and the way into the player. */
function RadioCard(): React.JSX.Element {
  const state = useRadio((s) => s.state)
  const status = useRadio((s) => s.status)
  const station = state?.station
  const away = state?.mode === 'window'
  // In its own window the sound is there, so this window only knows what was asked for.
  const sounding = away ? Boolean(state?.playing) : status === 'playing' || status === 'loading'
  const favourites = (state?.favourites ?? []).filter((f) => f.id !== station?.id)

  return (
    <Card id="radio" icon={<Radio size={19} />} title="Radio">
      {station ? (
        <div className="flex items-center gap-3">
          <StationIcon station={station} className="size-10 rounded-[10px] bg-tile" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium">{station.name}</p>
            <p className="truncate text-[12.5px] text-muted">
              {away
                ? state.playing
                  ? 'Playing in its own window'
                  : 'In its own window'
                : statusText(status, true, Boolean(station.podcast))}
            </p>
          </div>
          <button
            className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-surface"
            aria-label={sounding ? 'Stop' : 'Play'}
            title={sounding ? 'Stop' : 'Play'}
            onClick={() => {
              // A radio that was closed comes back put away small, so there is a way to stop it.
              if (state.mode === 'closed') radio.setMode(state.dock)
              if (away) void window.api.radio.setPlaying(!state.playing)
              else radio.toggle()
            }}
          >
            {sounding ? <Pause size={16} /> : <Play size={16} className="translate-x-[1px]" />}
          </button>
        </div>
      ) : (
        <Note>Thousands of stations from every country, free to listen to.</Note>
      )}
      {favourites.length > 0 && (
        <ul className="-mx-2 mt-2 flex flex-col">
          {favourites.slice(0, RADIO_SHORT).map((f) => (
            <li key={f.id}>
              <button
                className="flex w-full items-center gap-2 rounded-[14px] px-2 py-1.5 text-left hover:bg-tile/60"
                title={`Play ${f.name}`}
                onClick={() => {
                  if (state?.mode === 'closed') radio.setMode(state.dock)
                  radio.play(f, state?.favourites)
                }}
              >
                <Star size={14} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-[14.5px]">{f.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        className="pill mt-3"
        aria-pressed={state?.mode === 'full'}
        onClick={() => radio.setMode(away ? 'window' : 'full')}
      >
        <Radio size={15} className="shrink-0" />
        {away ? 'Show the radio window' : station ? 'Open the radio' : 'Browse stations'}
      </button>
    </Card>
  )
}

/** Chats shown before "Show all". */
const CHATS_SHORT = 6

/** Every saved chat, newest first. Picking one opens it in the Chat tab. */
function ChatsCard(): React.JSX.Element {
  const conversations = useApp((s) => s.conversations)
  const activeId = useApp((s) => s.activeId)
  const openChat = useApp((s) => s.openChat)
  const removeChat = useApp((s) => s.removeChat)
  const newChat = useApp((s) => s.newChat)
  const clearChats = useApp((s) => s.clearChats)
  const [all, setAll] = useState(false)
  const shown = all ? conversations : conversations.slice(0, CHATS_SHORT)

  return (
    <Card
      id="chats"
      icon={<MessagesSquare size={19} />}
      title="Chats"
      aside={
        <div className="flex items-center">
          {conversations.length > 0 && (
            <button
              className="rounded-full p-1 text-muted hover:text-bad"
              aria-label="Clear all chats"
              title="Clear all chats"
              onClick={() => {
                if (confirmClearChats(conversations.length)) void clearChats()
              }}
            >
              <Trash2 size={16} />
            </button>
          )}
          <button
            className="rounded-full p-1 text-muted hover:text-ink"
            aria-label="New chat"
            title="New chat"
            onClick={newChat}
          >
            <Plus size={16} />
          </button>
        </div>
      }
    >
      {conversations.length === 0 ? (
        <Note>No chats yet. Your conversations are kept here.</Note>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {shown.map((c) => (
            <li
              key={c.id}
              className={`group flex items-center rounded-[14px] ${c.id === activeId ? 'bg-tile' : 'hover:bg-tile/60'}`}
            >
              <button
                className="flex min-w-0 flex-1 items-baseline gap-2 px-2 py-1.5 text-left"
                aria-current={c.id === activeId}
                onClick={() => void openChat(c.id)}
              >
                <span className="min-w-0 flex-1 truncate text-[14px]">{c.title}</span>
                <span className="shrink-0 text-[12.5px] text-muted">{ago(c.updatedAt)}</span>
              </button>
              <button
                className="px-2 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
                aria-label={`Delete chat ${c.title}`}
                title="Delete chat"
                onClick={() => void removeChat(c.id)}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {conversations.length > CHATS_SHORT && (
        <button
          className="mt-2 text-[13.5px] font-medium text-accent hover:underline"
          onClick={() => setAll(!all)}
        >
          {all ? 'Show fewer' : `Show all ${conversations.length}`}
        </button>
      )}
    </Card>
  )
}

/** Every card by the id it gives <Card>, in the order they come before any are moved. */
const CARDS: Record<string, () => React.JSX.Element> = {
  projects: ProjectsCard,
  files: FilesCard,
  calendar: CalendarCard,
  clock: WorldClockCard,
  reminders: RemindersCard,
  weather: WeatherCard,
  news: NewsCard,
  bookmarks: BookmarksCard,
  radio: RadioCard,
  chats: ChatsCard
}

/** The order the cards were left in, remembered between launches. */
function readOrder(): string[] {
  let saved: unknown = []
  try {
    saved = JSON.parse(localStorage.getItem('sidebar.order') ?? '[]')
  } catch {
    // An unreadable order is no order.
  }
  const known = Array.isArray(saved)
    ? [...new Set(saved.filter((id): id is string => typeof id === 'string' && id in CARDS))]
    : []
  // A card added since the order was saved goes at the end.
  return [...known, ...Object.keys(CARDS).filter((id) => !known.includes(id))]
}

const DROP_LINE = 'pointer-events-none absolute inset-x-2 h-1 rounded-full bg-[var(--fire)]'

export default function Sidebar(): React.JSX.Element {
  const showLanding = useApp((s) => s.showLanding)
  const radioState = useRadio((s) => s.state)
  const [order, setOrder] = useState(readOrder)
  /** The card being dragged, and the position in `order` it would be dropped before. */
  const [dragging, setDragging] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  /** Where the pointer is among the cards: before the first one whose middle is below it. */
  const place = (e: React.DragEvent<HTMLElement>): number | null => {
    const slots = [...e.currentTarget.querySelectorAll<HTMLElement>(':scope > [data-card-slot]')]
    let at = slots.findIndex((el) => {
      const r = el.getBoundingClientRect()
      return e.clientY < r.top + r.height / 2
    })
    if (at === -1) at = slots.length
    // Just before or just after itself is where the card already is.
    const from = order.indexOf(dragging ?? '')
    return at === from || at === from + 1 ? null : at
  }
  const endDrag = (): void => {
    setDragging(null)
    setDropAt(null)
  }

  return (
    <aside className="flex min-h-0 flex-col">
      {/* Room for the macOS window buttons; also a handle to drag the window. */}
      <div className="drag relative flex h-14 shrink-0 items-center justify-center gap-1.5 px-6">
        <img src={logo} alt="" className="size-6" />
        <span className="text-[14px] font-semibold tracking-tight">FireAI</span>
        <button
          className="no-drag absolute right-4 rounded-full p-1.5 text-muted hover:text-ink"
          aria-label="Show the landing screen"
          title="Show the landing screen"
          onClick={() => showLanding(true)}
        >
          <LayoutGrid size={16} />
        </button>
      </div>
      <div
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4"
        onDragOver={(e) => {
          // Other things are dragged here too (bookmarks); only a card is placed.
          if (!dragging) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          setDropAt(place(e))
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null)
        }}
        onDrop={(e) => {
          if (!dragging) return
          e.preventDefault()
          const at = place(e)
          if (at !== null) {
            const from = order.indexOf(dragging)
            const next = order.filter((id) => id !== dragging)
            next.splice(from < at ? at - 1 : at, 0, dragging)
            setOrder(next)
            try {
              localStorage.setItem('sidebar.order', JSON.stringify(next))
            } catch {
              // Without storage the order still holds until the app is closed.
            }
          }
          endDrag()
        }}
      >
        {order.map((id, i) => {
          const CardAt = CARDS[id]
          return (
            <div
              key={id}
              data-card-slot
              className={`relative shrink-0 ${dragging === id ? 'opacity-40' : ''}`}
              onDragStart={(e) => {
                // A row inside a card may be dragged for its own reasons; only the header moves the card.
                if (!(e.target instanceof HTMLElement) || !('cardHandle' in e.target.dataset))
                  return
                const r = e.currentTarget.getBoundingClientRect()
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', id)
                e.dataTransfer.setDragImage(e.currentTarget, e.clientX - r.left, e.clientY - r.top)
                setDragging(id)
              }}
              onDragEnd={endDrag}
            >
              {dropAt === i && <div className={`${DROP_LINE} ${i === 0 ? 'top-0' : '-top-2.5'}`} />}
              <CardAt />
              {i === order.length - 1 && dropAt === order.length && (
                <div className={`${DROP_LINE} -bottom-2.5`} />
              )}
            </div>
          )
        })}
      </div>
      {/* The radio docked in the corner: below the cards, and still while they scroll. */}
      {radioState?.mode === 'side' && <RadioDock state={radioState} />}
    </aside>
  )
}
