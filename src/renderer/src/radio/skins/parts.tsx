import { useState } from 'react'
import {
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Star,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import type { RadioStation } from '../../../../shared/types'
import { clock } from '../podcastStore'
import { radio, SKIP_BACK, SKIP_FORWARD, SPEEDS, useRadio } from '../store'
import type { SkinProps } from './types'

// Pieces any skin may use, so a new skin is mostly layout and colour. None is required.

/** Stations whose logo could not be fetched, so no part of the window asks for it again. */
const noLogo = new Set<string>()

/** The station's logo, or its initial when it has none or the logo cannot be fetched. */
export function StationIcon(props: {
  station: RadioStation | null
  className?: string
}): React.JSX.Element {
  const s = props.station
  // Counts failures only to draw again; which logos failed is remembered in `noLogo`.
  const [, setFailures] = useState(0)
  const box = `grid shrink-0 place-items-center overflow-hidden ${props.className ?? ''}`
  if (s?.favicon && !noLogo.has(s.id)) {
    return (
      <span className={box}>
        <img
          src={`radio://icon/${s.id}`}
          alt=""
          className="size-full object-contain"
          draggable={false}
          onError={() => {
            noLogo.add(s.id)
            setFailures((n) => n + 1)
          }}
        />
      </span>
    )
  }
  return (
    <span className={box} aria-hidden>
      <span className="font-semibold opacity-70">
        {s?.name.trim().charAt(0).toUpperCase() || '♪'}
      </span>
    </span>
  )
}

/** A button that winds an episode: a turning arrow around the number of seconds. */
function Wind(props: {
  p: SkinProps
  by: number
  className: string
  size: number
}): React.JSX.Element {
  const back = props.by < 0
  const label = `${back ? 'Back' : 'Forward'} ${Math.abs(props.by)} seconds`
  const Arrow = back ? RotateCcw : RotateCw
  return (
    <button
      className={props.className}
      aria-label={label}
      title={label}
      onClick={() => props.p.skip(props.by)}
    >
      <span className="relative grid place-items-center">
        <Arrow size={props.size * 1.25} strokeWidth={1.6} />
        <span className="absolute text-[9px] leading-none font-bold" aria-hidden>
          {Math.abs(props.by)}
        </span>
      </span>
    </button>
  )
}

/**
 * Previous, play or stop, next. `button` styles the outer two, `main` the middle one. For a
 * podcast episode, buttons that wind back and on sit either side of the middle one, unless
 * `plain` says there is no room for them.
 */
export function Transport(props: {
  p: SkinProps
  button: string
  main: string
  size?: number
  plain?: boolean
}): React.JSX.Element {
  const { p, size = 20 } = props
  const sounding = p.status === 'playing' || p.status === 'loading'
  const episode = Boolean(p.station?.podcast)
  const what = episode ? 'episode' : 'station'
  const winds = episode && !props.plain
  const stop = episode ? 'Pause' : 'Stop'
  return (
    <div className={`flex items-center ${winds ? 'gap-2' : 'gap-4'}`}>
      <button
        className={props.button}
        disabled={!p.canStep}
        aria-label={`Previous ${what}`}
        title={`Previous ${what}`}
        onClick={p.previous}
      >
        <SkipBack size={size} />
      </button>
      {winds && <Wind p={p} by={-SKIP_BACK} className={props.button} size={size} />}
      <button
        className={props.main}
        disabled={!p.station}
        aria-label={sounding ? stop : 'Play'}
        title={sounding ? stop : 'Play'}
        onClick={p.toggle}
      >
        {p.status === 'loading' ? (
          <Loader2 size={size * 1.3} className="animate-spin" />
        ) : sounding ? (
          <Pause size={size * 1.3} />
        ) : (
          <Play size={size * 1.3} className="translate-x-[1px]" />
        )}
      </button>
      {winds && <Wind p={p} by={SKIP_FORWARD} className={props.button} size={size} />}
      <button
        className={props.button}
        disabled={!p.canStep}
        aria-label={`Next ${what}`}
        title={`Next ${what}`}
        onClick={p.next}
      >
        <SkipForward size={size} />
      </button>
    </div>
  )
}

/** How fast an episode plays. Each click moves to the next speed, and round again. */
export function SpeedButton(props: { p: SkinProps; className?: string }): React.JSX.Element {
  const { speed, setSpeed } = props.p
  const at = SPEEDS.indexOf(speed)
  const next = SPEEDS[(at + 1) % SPEEDS.length]
  return (
    <button
      className={props.className}
      aria-label={`Speed: ${speed} times. Change to ${next} times`}
      title={`Playing at ${speed}×. Click for ${next}×`}
      onClick={() => setSpeed(next)}
    >
      <span className="block min-w-[2.1em] text-center text-[13px] leading-[18px] font-semibold tabular-nums">
        {speed}×
      </span>
    </button>
  )
}

/**
 * The star that keeps a station as a favourite. A podcast episode has no star (its show is
 * followed instead), so in its place stands the button for how fast the episode plays.
 */
export function FavouriteButton(props: { p: SkinProps; className?: string }): React.JSX.Element {
  const { p } = props
  if (p.station?.podcast) return <SpeedButton p={p} className={props.className} />
  return (
    <button
      className={props.className}
      disabled={!p.station}
      aria-pressed={p.favourite}
      aria-label={p.favourite ? 'Remove from favourites' : 'Add to favourites'}
      title={p.favourite ? 'Remove from favourites' : 'Add to favourites'}
      onClick={p.toggleFavourite}
    >
      <Star size={18} fill={p.favourite ? 'currentColor' : 'none'} />
    </button>
  )
}

/** A volume slider. Its colour is the text colour around it; `--rs-accent` sets the filled part. */
export function Volume(props: { p: SkinProps; className?: string }): React.JSX.Element {
  const { volume, setVolume } = props.p
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  return (
    <label className={`flex items-center gap-2 ${props.className ?? ''}`}>
      <Icon size={17} className="shrink-0 opacity-70" />
      <input
        type="range"
        className="rs-volume min-w-0 flex-1"
        min={0}
        max={1}
        step={0.02}
        value={volume}
        aria-label="Volume"
        onChange={(e) => setVolume(Number(e.target.value))}
      />
    </label>
  )
}

/**
 * Where the player is in a podcast episode: the time gone, a slider to wind with, and the time
 * left. Like the volume slider it takes the text colour around it, and `--rs-accent` fills it.
 * A skin shows it in place of its moving bars while an episode is tuned in.
 */
export function Scrubber(props: { className?: string }): React.JSX.Element {
  const time = useRadio((s) => s.time)
  const duration = useRadio((s) => s.duration)
  // While the slider is held, it shows where it would go; letting go winds there, once.
  const [held, setHeld] = useState<number | null>(null)
  const at = Math.min(held ?? time, duration || Infinity)
  const letGo = (): void => {
    if (held === null) return
    radio.seek(held)
    setHeld(null)
  }
  return (
    <div
      className={`flex items-center gap-2.5 text-[12.5px] tabular-nums ${props.className ?? ''}`}
    >
      <span className="shrink-0 opacity-80">{clock(at)}</span>
      <input
        type="range"
        className="rs-volume rs-scrub min-w-0 flex-1"
        style={
          { '--rs-at': duration > 0 ? `${(at / duration) * 100}%` : '0%' } as React.CSSProperties
        }
        min={0}
        max={duration || 1}
        step={1}
        value={at}
        disabled={duration <= 0}
        aria-label="Place in the episode"
        aria-valuetext={
          duration > 0 ? `${clock(at)} of ${clock(duration)}` : 'The length is not known yet'
        }
        onChange={(e) => setHeld(Number(e.target.value))}
        onPointerUp={letGo}
        onKeyUp={letGo}
        onBlur={letGo}
      />
      <span className="shrink-0 opacity-80">
        {duration > 0 ? `-${clock(duration - at)}` : '--:--'}
      </span>
    </div>
  )
}
