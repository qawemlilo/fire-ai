import { stationFacts, statusText } from '../store'
import { FavouriteButton, Scrubber, Transport, Volume } from './parts'
import type { RadioSkin } from './types'
import Waves from './Waves'

/** Where a station sits on the dial, 6 to 94 percent across: always the same place for the same station. */
function dialPlace(id: string): number {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return 6 + (h % 880) / 10
}

const BAND = [88, 92, 96, 100, 104, 108]

/** A hi-fi receiver: a lit dial whose needle travels to each station, over a dark faceplate. */
export const tuner: RadioSkin = {
  id: 'tuner',
  name: 'Tuner',
  bar: { background: '#211e1a', ink: '#f3e7cf', muted: '#a8997c', accent: '#ffb347' },
  Player(p) {
    const s = p.station
    const lit = p.status === 'playing'
    return (
      <div
        className="rs-skin rs-tuner flex h-full flex-col justify-center gap-5 p-6"
        data-lit={lit}
      >
        <div className="rs-tuner-dial" aria-hidden>
          <div className="rs-tuner-ticks" />
          <ol className="rs-tuner-band">
            {BAND.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ol>
          <div className="rs-tuner-needle" style={{ left: `${s ? dialPlace(s.id) : 50}%` }} />
        </div>
        <div className="rs-tuner-display">
          {s?.podcast ? (
            <Scrubber className="mb-3 h-10 w-full" />
          ) : (
            <Waves bars={36} className="mb-3 h-10 w-full text-[#ffb347]" />
          )}
          <h2 className="rs-title truncate font-medium">{s?.name ?? 'No station'}</h2>
          <p className="mt-0.5 truncate text-[13px] opacity-70">
            {s ? stationFacts(s) || 'Internet radio' : 'Pick one from the list'}
          </p>
          <p className="mt-2 text-[12.5px]" role="status">
            <span className="rs-tuner-lamp" data-status={p.status} />
            {statusText(p.status, Boolean(s), Boolean(s?.podcast))}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <Transport p={p} button="rs-tuner-key" main="rs-tuner-key rs-tuner-key-main" size={18} />
          <div className="flex min-w-40 flex-1 items-center gap-3">
            <FavouriteButton p={p} className="rs-tuner-key" />
            <Volume p={p} className="flex-1" />
          </div>
        </div>
      </div>
    )
  }
}
