import { useState } from 'react'
import {
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Star,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import type { RadioStation } from '../../../../shared/types'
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

/** Previous, play or stop, next. `button` styles the outer two, `main` the middle one. */
export function Transport(props: {
  p: SkinProps
  button: string
  main: string
  size?: number
}): React.JSX.Element {
  const { p, size = 20 } = props
  const sounding = p.status === 'playing' || p.status === 'loading'
  return (
    <div className="flex items-center gap-4">
      <button
        className={props.button}
        disabled={!p.canStep}
        aria-label="Previous station"
        title="Previous station"
        onClick={p.previous}
      >
        <SkipBack size={size} />
      </button>
      <button
        className={props.main}
        disabled={!p.station}
        aria-label={sounding ? 'Stop' : 'Play'}
        title={sounding ? 'Stop' : 'Play'}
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
      <button
        className={props.button}
        disabled={!p.canStep}
        aria-label="Next station"
        title="Next station"
        onClick={p.next}
      >
        <SkipForward size={size} />
      </button>
    </div>
  )
}

/** The star that keeps a station as a favourite. */
export function FavouriteButton(props: { p: SkinProps; className?: string }): React.JSX.Element {
  const { p } = props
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
