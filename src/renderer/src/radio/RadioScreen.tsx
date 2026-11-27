import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  ExternalLink,
  Globe,
  Moon,
  PanelBottom,
  PanelBottomClose,
  PanelLeft,
  PictureInPicture2,
  Pin,
  Search,
  Settings2,
  Star,
  X
} from 'lucide-react'
import type { RadioCountry, RadioState, RadioStation } from '../../../shared/types'
import RadioSettings from './RadioSettings'
import { SKINS, findSkin } from './skins'
import { StationIcon } from './skins/parts'
import { countryName, radio, stationFacts, useRadio } from './store'
import { usePlayer } from './usePlayer'
import { useSearch } from './useSearch'

// The radio itself: the player in its skin, beside the list of stations to pick from. It takes
// the right column of the app's window, or the whole of its own window (`windowed`).

const headerButton = 'no-drag rounded-full bg-glass p-2.5 text-ink backdrop-blur-xl hover:bg-bubble'
const field =
  'no-drag h-9 rounded-full bg-tile px-3 text-[13.5px] text-ink outline-none focus-visible:outline-2'

/** Genres offered as one-click filters; each is a tag in the directory. */
const GENRES = [
  'pop',
  'rock',
  'jazz',
  'classical',
  'news',
  'talk',
  'dance',
  'hip hop',
  'gospel',
  'reggae',
  'electronic',
  'oldies',
  'sports'
]

const SLEEP_CHOICES = [15, 30, 60, 90]

type Tab = 'stations' | 'favourites' | 'recent'

const clock = (at: number): string =>
  new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/** Countries by their everyday name in the user's language, A to Z. */
function useCountries(): { code: string; name: string; stations: number }[] {
  const [countries, setCountries] = useState<RadioCountry[]>([])
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    // The list is asked for again if the directory does not answer, a little later each time.
    const load = (attempt: number): void => {
      window.api.radio
        .countries()
        .then((list) => live && setCountries(list))
        .catch(() => {
          if (live && attempt < 4) timer = setTimeout(() => load(attempt + 1), attempt * 3000)
        })
    }
    load(1)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [])
  return useMemo(() => {
    return countries
      .map((c) => ({ ...c, name: countryName(c.code) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [countries])
}

function StationRow(props: {
  station: RadioStation
  current: boolean
  sounding: boolean
  favourite: boolean
  onPlay(): void
}): React.JSX.Element {
  const { station: s } = props
  return (
    <li
      className={`flex items-center gap-1 rounded-[14px] pr-1 ${props.current ? 'bg-tile' : 'hover:bg-tile/60'}`}
    >
      <button
        className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left"
        aria-current={props.current}
        title={`Play ${s.name}`}
        onClick={props.onPlay}
      >
        <StationIcon station={s} className="size-9 rounded-[9px] bg-tile text-[15px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-medium">{s.name}</span>
          <span className="block truncate text-[12.5px] text-muted">
            {props.current && props.sounding ? 'On air now' : stationFacts(s) || 'Internet radio'}
          </span>
        </span>
      </button>
      <button
        className={`shrink-0 rounded-full p-2 hover:bg-tile ${props.favourite ? 'text-fire' : 'text-muted hover:text-ink'}`}
        aria-pressed={props.favourite}
        aria-label={
          props.favourite ? `Remove ${s.name} from favourites` : `Add ${s.name} to favourites`
        }
        title={props.favourite ? 'Remove from favourites' : 'Add to favourites'}
        onClick={() => radio.toggleFavourite(s)}
      >
        <Star size={16} fill={props.favourite ? 'currentColor' : 'none'} />
      </button>
    </li>
  )
}

function Stations({ state }: { state: RadioState }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>(state.favourites.length > 0 ? 'favourites' : 'stations')
  const [name, setName] = useState('')
  const [tag, setTag] = useState('')
  const countries = useCountries()
  const search = useSearch(name.trim(), tag, state.country)
  const sounding = useRadio((s) => s.status === 'playing')
  const favourites = useMemo(() => new Set(state.favourites.map((f) => f.id)), [state.favourites])

  // Typing a country's name is taken as looking for the country, not a station called that.
  const typed = name.trim().toLowerCase()
  const countryTyped =
    typed.length >= 3
      ? countries.find((c) => c.code !== state.country && c.name.toLowerCase().startsWith(typed))
      : undefined

  const list =
    tab === 'favourites' ? state.favourites : tab === 'recent' ? state.recent : search.stations
  const tabs: [Tab, string][] = [
    ['stations', 'Stations'],
    ['favourites', `Favourites${state.favourites.length ? ` ${state.favourites.length}` : ''}`],
    ['recent', 'Recent']
  ]

  let empty: React.ReactNode = null
  if (tab === 'stations' && search.error) {
    empty = (
      <>
        {search.error}{' '}
        <button className="font-medium text-accent hover:underline" onClick={search.retry}>
          Try again
        </button>
      </>
    )
  } else if (!list) empty = 'Finding stations…'
  else if (list.length === 0) {
    empty =
      tab === 'favourites'
        ? 'No favourites yet. Star a station to keep it here.'
        : tab === 'recent'
          ? 'Stations you play show up here.'
          : 'No stations match. Try a shorter name, another genre or every country.'
  }

  return (
    <section
      className="card flex min-h-0 min-w-0 flex-1 flex-col p-3 @3xl:order-1"
      aria-label="Stations"
    >
      <div className="flex items-center gap-1 px-1" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`rounded-full px-3 py-1.5 text-[13.5px] font-medium tabular-nums ${tab === id ? 'bg-ink text-surface' : 'text-muted hover:text-ink'}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
        {tab === 'recent' && state.recent.length > 0 && (
          <button
            className="ml-auto text-[13px] text-muted hover:text-ink"
            onClick={() => void window.api.radio.clearRecent()}
          >
            Clear
          </button>
        )}
      </div>

      {tab === 'stations' && (
        <div className="mt-3 flex flex-col gap-2 px-1">
          <div className="flex flex-wrap gap-2">
            <label className={`${field} flex min-w-40 flex-1 items-center gap-2`}>
              <Search size={15} className="shrink-0 text-muted" />
              <input
                className="selectable min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
                type="search"
                placeholder="Search stations by name"
                aria-label="Search stations by name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <select
              className={`${field} max-w-48 min-w-0`}
              aria-label="Country"
              value={state.country}
              onChange={(e) => void window.api.radio.update({ country: e.target.value })}
            >
              <option value="">Every country</option>
              {/* The remembered country shows even before the list of countries has loaded. */}
              {state.country && !countries.some((c) => c.code === state.country) && (
                <option value={state.country}>{state.country}</option>
              )}
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.stations.toLocaleString()})
                </option>
              ))}
            </select>
          </div>
          {countryTyped && (
            <button
              className="pill self-start py-1.5 text-[13.5px]"
              onClick={() => {
                setName('')
                void window.api.radio.update({ country: countryTyped.code })
              }}
            >
              <Globe size={15} className="shrink-0" />
              Show stations in {countryTyped.name}
            </button>
          )}
          <div
            className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]"
            role="group"
            aria-label="Genre"
          >
            {GENRES.map((g) => (
              <button
                key={g}
                aria-pressed={tag === g}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[12.5px] capitalize ${tag === g ? 'bg-ink text-surface' : 'bg-tile text-muted hover:text-ink'}`}
                onClick={() => setTag(tag === g ? '' : g)}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
      )}

      {empty ? (
        <p className="m-auto max-w-xs px-4 py-8 text-center text-[14px] leading-snug text-muted">
          {empty}
        </p>
      ) : (
        <ul className="mt-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {list!.map((s) => (
            <StationRow
              key={s.id}
              station={s}
              current={s.id === state.station?.id}
              sounding={sounding}
              favourite={favourites.has(s.id)}
              // The list a station is picked from is what Next and Previous then step through.
              onPlay={() => radio.play(s, list!)}
            />
          ))}
        </ul>
      )}
      <p className="px-2 pt-2 text-[12px] text-muted">
        Stations from{' '}
        <button
          className="hover:text-ink hover:underline"
          onClick={() => void window.api.openExternal('https://www.radio-browser.info')}
        >
          radio-browser.info
        </button>
        , a free community directory
        {state.libraries.some((l) => l.enabled) && ', and from the libraries in the settings'}.
      </p>
    </section>
  )
}

/** `children` are drawn over the screen: the app's panels, when it is in the app's window. */
export default function RadioScreen(props: {
  windowed?: boolean
  children?: React.ReactNode
}): React.JSX.Element | null {
  const state = useRadio((s) => s.state)
  if (!state) return null
  return (
    <Screen state={state} windowed={props.windowed ?? false}>
      {props.children}
    </Screen>
  )
}

function Screen({
  state,
  windowed,
  children
}: {
  state: RadioState
  windowed: boolean
  children?: React.ReactNode
}): React.JSX.Element {
  const p = usePlayer(state)
  const skin = findSkin(state.skin)
  const [settings, setSettings] = useState(false)
  const homepage = state.station?.homepage
  // The chevron minimises to the usual small placement; this is the way to the other one.
  const other =
    state.dock === 'side'
      ? ({ mode: 'mini', label: 'Move the radio to a bar along the bottom' } as const)
      : ({ mode: 'side', label: 'Dock the radio in the bottom left corner' } as const)

  return (
    <main className="relative flex min-h-0 min-w-0 flex-col">
      {/* In its own window the header leaves room for the macOS window buttons. */}
      <header
        className={`drag flex h-14 shrink-0 items-center gap-2 pr-4 ${windowed ? 'pl-[76px]' : 'pl-5'}`}
      >
        {!windowed && (
          <button
            className={headerButton}
            aria-label="Minimise the radio"
            title={
              state.dock === 'side'
                ? 'Minimise to the bottom left corner'
                : 'Minimise to a bar along the bottom'
            }
            onClick={() => radio.setMode(state.dock)}
          >
            <ChevronDown size={16} />
          </button>
        )}
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold">Radio</h1>
        <select
          className={`${field} shrink-0`}
          aria-label="Skin"
          title="Skin"
          value={skin.id}
          onChange={(e) => radio.setSkin(e.target.value)}
        >
          {SKINS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <label
          className={`${field} flex shrink-0 items-center gap-1.5 ${state.sleepAt ? 'text-accent' : ''}`}
          title="Sleep timer: stop the station after a while"
        >
          <Moon size={15} className="shrink-0" />
          <select
            className="max-w-24 min-w-0 bg-transparent outline-none"
            aria-label="Sleep timer"
            value=""
            onChange={(e) => void window.api.radio.sleep(Number(e.target.value))}
          >
            <option value="" disabled hidden>
              {state.sleepAt ? `Stops ${clock(state.sleepAt)}` : 'Sleep'}
            </option>
            {SLEEP_CHOICES.map((m) => (
              <option key={m} value={m}>
                Stop in {m} minutes
              </option>
            ))}
            {state.sleepAt && <option value={0}>Cancel the timer</option>}
          </select>
        </label>
        <button
          className={`${headerButton} ${settings ? 'bg-ink! text-surface!' : ''}`}
          aria-label="Radio settings"
          aria-pressed={settings}
          title="Settings: your stations and their stream addresses"
          onClick={() => setSettings(!settings)}
        >
          <Settings2 size={16} />
        </button>
        {windowed ? (
          <>
            <button
              className={`${headerButton} ${state.onTop ? 'text-accent' : ''}`}
              aria-pressed={state.onTop}
              aria-label="Keep this window above others"
              title="Keep above other windows"
              onClick={() => void window.api.radio.update({ onTop: !state.onTop })}
            >
              <Pin size={16} />
            </button>
            <button
              className={headerButton}
              aria-label="Move the radio back into FireAI"
              title="Move back into FireAI"
              onClick={() => radio.setMode(state.dock)}
            >
              <PanelBottomClose size={16} />
            </button>
          </>
        ) : (
          <>
            <button
              className={headerButton}
              aria-label={other.label}
              title={other.label}
              onClick={() => radio.setMode(other.mode)}
            >
              {other.mode === 'side' ? <PanelLeft size={16} /> : <PanelBottom size={16} />}
            </button>
            <button
              className={headerButton}
              aria-label="Move the radio to its own window"
              title="Move to its own window"
              onClick={() => radio.setMode('window')}
            >
              <PictureInPicture2 size={16} />
            </button>
            <button
              className={headerButton}
              aria-label="Close the radio"
              title="Close the radio"
              onClick={() => radio.setMode('closed')}
            >
              <X size={16} />
            </button>
          </>
        )}
      </header>
      <div className="@container flex min-h-0 flex-1 flex-col">
        {/* Side by side when there is room; otherwise the player sits above the list. */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 px-4 pb-4 @3xl:flex-row">
          <section
            className="relative h-[23rem] min-w-0 shrink-0 overflow-hidden rounded-[var(--radius-card)] shadow-card @3xl:order-2 @3xl:h-auto @3xl:flex-[1.15] @3xl:shrink"
            aria-label="Player"
          >
            <skin.Player {...p} />
            {homepage && (
              <button
                className="absolute top-3 right-3 rounded-full p-2 text-white opacity-70 mix-blend-difference hover:opacity-100"
                aria-label="Open the station's website"
                title="Open the station's website"
                onClick={() => void window.api.openExternal(homepage)}
              >
                <ExternalLink size={15} />
              </button>
            )}
          </section>
          {settings ? (
            <RadioSettings state={state} windowed={windowed} onClose={() => setSettings(false)} />
          ) : (
            <Stations state={state} />
          )}
        </div>
      </div>
      {children}
    </main>
  )
}
