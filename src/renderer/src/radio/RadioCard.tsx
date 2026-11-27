import { useState } from 'react'
import { Moon, PictureInPicture2, Search, X } from 'lucide-react'
import type { RadioState, RadioStation } from '../../../shared/types'
import './radio.css'
import { FavouriteButton, StationIcon, Transport, Volume } from './skins/parts'
import type { SkinProps } from './skins/types'
import Waves from './skins/Waves'
import { radio, stationFacts, statusText, useRadio } from './store'
import { usePlayer } from './usePlayer'
import { useSearch } from './useSearch'

// The radio as a tile on the landing screen, beside the calendar and the weather: the station
// and what the sound is doing, the controls, the sleep timer, and the favourites, the recent
// stations and a search of the directory to pick another from. A short tile keeps the player
// and leaves out the moving bars and the lists (`landing-extra`).

const SLEEP_CHOICES = [15, 30, 60, 90]

const key =
  'grid shrink-0 place-items-center rounded-full p-1.5 hover:bg-tile hover:text-ink disabled:opacity-35'

const clock = (at: number): string =>
  new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

export default function RadioCard(props: {
  /** Tailwind classes that place the tile in the landing screen's grid. */
  className?: string
  /** Called when the full radio is opened, which means leaving the landing screen. */
  onOpen(): void
}): React.JSX.Element {
  const state = useRadio((s) => s.state)
  return (
    <section
      className={`landing-tile landing-radio card flex flex-col justify-between gap-3 ${props.className ?? ''}`}
      aria-label="Radio"
    >
      {state && <Card state={state} onOpen={props.onOpen} />}
    </section>
  )
}

function Card({ state, onOpen }: { state: RadioState; onOpen(): void }): React.JSX.Element {
  const player = usePlayer(state)
  const s = state.station
  // In its own window the player has the sound and the controls; this tile only says so.
  const away = state.mode === 'window'
  // A radio that was closed is put away small first, so that it is there to stop, and does not
  // take the right column, once the landing screen is gone.
  const wake = (): void => {
    if (state.mode === 'closed') radio.setMode(state.dock)
  }
  const waking = (act: () => void) => (): void => {
    wake()
    act()
  }
  const p: SkinProps = {
    ...player,
    toggle: waking(player.toggle),
    next: waking(player.next),
    previous: waking(player.previous)
  }
  const openFull = (): void => {
    radio.setMode('full')
    onOpen()
  }

  const status = away
    ? 'Playing in its own window'
    : !s
      ? 'Pick a station to start'
      : p.status === 'idle'
        ? stationFacts(s) || statusText(p.status, true)
        : statusText(p.status, true)
  const statusColour =
    away || !s
      ? 'text-muted'
      : p.status === 'error'
        ? 'text-bad'
        : p.status === 'playing'
          ? 'text-ok'
          : 'text-muted'

  return (
    <>
      <button
        className="flex min-w-0 shrink-0 items-center gap-3 text-left"
        title="Open the radio"
        onClick={openFull}
      >
        <StationIcon station={s} className="size-11 rounded-[11px] bg-tile text-[17px]" />
        <span className="min-w-0">
          <span className="block truncate text-[15.5px] font-semibold">{s?.name ?? 'Radio'}</span>
          <span
            className={`block truncate text-[12.5px] ${statusColour}`}
            role="status"
            title={status}
          >
            {status}
          </span>
        </span>
      </button>

      {away ? (
        <button
          className="pill self-start py-1.5 text-[13.5px]"
          onClick={() => radio.setMode(state.dock)}
        >
          Bring it back here
        </button>
      ) : (
        <>
          <Waves bars={24} className="landing-extra h-6 w-full shrink-0 text-ink opacity-60" />

          <div className="flex shrink-0 justify-center">
            {s ? (
              <Transport
                p={p}
                size={17}
                button="rounded-full p-2 text-ink hover:bg-tile disabled:opacity-35"
                main="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-surface hover:brightness-110 disabled:opacity-35"
              />
            ) : (
              <button className="pill py-1.5 text-[13.5px]" onClick={openFull}>
                Browse stations
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 text-muted">
            <FavouriteButton p={p} className={`${key} ${p.favourite ? 'text-fire' : ''}`} />
            <SleepTimer state={state} />
            <button
              className={`${key} @max-[15rem]:hidden`}
              aria-label="Move the radio to its own window"
              title="Move to its own window"
              onClick={() => radio.setMode('window')}
            >
              <PictureInPicture2 size={17} />
            </button>
            <Volume p={p} className="ml-1 min-w-0 flex-1 text-ink [--rs-accent:var(--ink)]" />
          </div>

          <Picker
            state={state}
            onPlay={(station, list) => {
              wake()
              radio.play(station, list)
            }}
          />
        </>
      )}
    </>
  )
}

/** The moon: stops the station after a while. It is a menu, drawn as a button. */
function SleepTimer({ state }: { state: RadioState }): React.JSX.Element {
  const label = state.sleepAt ? `Stops at ${clock(state.sleepAt)}` : 'Sleep timer'
  return (
    <label
      className={`${key} relative ${state.sleepAt ? 'text-accent' : ''} ${state.playing ? '' : 'opacity-35'}`}
      title={state.playing ? label : 'Sleep timer: play a station first'}
    >
      <Moon size={17} fill={state.sleepAt ? 'currentColor' : 'none'} aria-hidden />
      <select
        className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
        aria-label={label}
        disabled={!state.playing}
        value=""
        onChange={(e) => void window.api.radio.sleep(Number(e.target.value))}
      >
        <option value="" disabled>
          {label}
        </option>
        {state.sleepAt && <option value={0}>Cancel the timer</option>}
        {SLEEP_CHOICES.map((minutes) => (
          <option key={minutes} value={minutes}>
            Stop in {minutes} minutes
          </option>
        ))}
      </select>
    </label>
  )
}

type Tab = 'favourites' | 'recent' | 'search'
type Play = (station: RadioStation, list: RadioStation[]) => void

/** Stations to switch to: the favourites, the ones played lately, or a search of the directory. */
function Picker({ state, onPlay }: { state: RadioState; onPlay: Play }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>(state.favourites.length > 0 ? 'favourites' : 'recent')
  const [name, setName] = useState('')
  const tabs: [Tab, string][] = [
    ['favourites', 'Favourites'],
    ['recent', 'Recent']
  ]
  return (
    <div className="landing-extra flex min-h-0 flex-1 flex-col">
      {tab === 'search' ? (
        <label className="flex h-7 shrink-0 items-center gap-2 rounded-full bg-tile pr-1 pl-2.5 text-[13px]">
          <Search size={14} className="shrink-0 text-muted" aria-hidden />
          <input
            className="selectable min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
            type="text"
            placeholder="Search stations"
            aria-label="Search stations by name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              // Esc closes the search, not the landing screen.
              if (e.key !== 'Escape') return
              e.stopPropagation()
              e.nativeEvent.stopImmediatePropagation()
              setTab(state.favourites.length > 0 ? 'favourites' : 'recent')
            }}
          />
          <button
            className="shrink-0 rounded-full p-1 text-muted hover:text-ink"
            aria-label="Close the search"
            title="Close the search"
            onClick={() => setTab(state.favourites.length > 0 ? 'favourites' : 'recent')}
          >
            <X size={14} />
          </button>
        </label>
      ) : (
        <div className="flex h-7 shrink-0 items-center gap-0.5 overflow-hidden" role="tablist">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={`min-w-0 truncate rounded-full px-2.5 py-1 text-[12.5px] ${tab === id ? 'bg-tile font-medium text-ink' : 'text-muted hover:text-ink'}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
          <button
            className="ml-auto shrink-0 rounded-full p-1.5 text-muted hover:bg-tile hover:text-ink"
            aria-label="Search stations"
            title="Search stations"
            onClick={() => setTab('search')}
          >
            <Search size={14} />
          </button>
        </div>
      )}
      {tab === 'search' ? (
        <Found name={name.trim()} state={state} onPlay={onPlay} />
      ) : (
        <Rows
          list={tab === 'favourites' ? state.favourites : state.recent}
          empty={
            tab === 'favourites'
              ? 'Star a station to keep it here.'
              : 'Stations you play show up here.'
          }
          state={state}
          onPlay={onPlay}
        />
      )}
    </div>
  )
}

/** What the directory has for the name typed, in the country the full radio is narrowed to. */
function Found(props: { name: string; state: RadioState; onPlay: Play }): React.JSX.Element {
  const search = useSearch(props.name, '', props.state.country)
  if (search.error) {
    return (
      <p className="mt-2 px-1 text-[13px] leading-snug text-muted">
        {search.error}{' '}
        <button className="font-medium text-accent hover:underline" onClick={search.retry}>
          Try again
        </button>
      </p>
    )
  }
  return (
    <Rows
      list={search.stations}
      empty="No stations match."
      state={props.state}
      onPlay={props.onPlay}
    />
  )
}

function Rows(props: {
  /** Null while the stations are being found. */
  list: RadioStation[] | null
  empty: string
  state: RadioState
  onPlay: Play
}): React.JSX.Element {
  const { list, state } = props
  const sounding = useRadio((s) => s.status === 'playing')
  if (!list || list.length === 0) {
    return (
      <p className="mt-2 px-1 text-[13px] leading-snug text-muted">
        {list ? props.empty : 'Finding stations…'}
      </p>
    )
  }
  return (
    <ul className="mt-1.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
      {list.map((s) => {
        const current = s.id === state.station?.id
        return (
          <li key={s.id}>
            <button
              className={`flex w-full min-w-0 items-center gap-2.5 rounded-[12px] px-1.5 py-1 text-left ${current ? 'bg-tile' : 'hover:bg-tile/60'}`}
              aria-current={current}
              title={`Play ${s.name}`}
              // The list a station is picked from is what Next and Previous then step through.
              onClick={() => props.onPlay(s, list)}
            >
              <StationIcon station={s} className="size-7 rounded-[7px] bg-tile text-[12.5px]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{s.name}</span>
                <span className="block truncate text-[12px] text-muted">
                  {current && sounding ? 'On air now' : stationFacts(s) || 'Internet radio'}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
