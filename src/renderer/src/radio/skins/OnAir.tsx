import { stationFacts, statusText } from '../store'
import { FavouriteButton, Scrubber, Transport, Volume } from './parts'
import type { RadioSkin } from './types'
import Waves from './Waves'

/** A studio door: the sign above it lights while the station is sounding. */
export const onAir: RadioSkin = {
  id: 'on-air',
  name: 'On Air',
  bar: { background: '#0f3b33', ink: '#f6efe0', muted: '#a9bfae', accent: '#ff5347' },
  Player(p) {
    const s = p.station
    return (
      <div className="rs-skin rs-onair flex h-full flex-col justify-between gap-6 p-7">
        {/* The sign is the status: lit, warming up, or dark. The words say the same for a reader. */}
        <p className="rs-onair-sign" data-status={p.status} role="status">
          <span aria-hidden>{p.status === 'error' ? 'Off air' : 'On air'}</span>
          <span className="sr-only">{statusText(p.status, Boolean(s), Boolean(s?.podcast))}</span>
        </p>
        <div className="min-w-0">
          <h2 className="rs-onair-name">{s?.name ?? 'Pick a station'}</h2>
          <p className="mt-3 truncate text-[14px] text-[#c9a45c]">
            {s
              ? stationFacts(s) || 'Internet radio'
              : 'The list has thousands, from every country.'}
          </p>
          {p.status === 'error' && (
            <p className="mt-2 text-[13.5px] text-[#ffb3ac]">
              {statusText(p.status, true, Boolean(s?.podcast))}
            </p>
          )}
        </div>
        {s?.podcast ? (
          <Scrubber className="h-12 w-full shrink-0 text-[#c9a45c]" />
        ) : (
          <Waves bars={40} className="h-12 w-full shrink-0 text-[#c9a45c]" />
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <Transport p={p} button="rs-onair-key" main="rs-onair-key rs-onair-key-main" />
          <div className="flex min-w-40 flex-1 items-center gap-3">
            <FavouriteButton p={p} className="rs-onair-key" />
            <Volume p={p} className="flex-1" />
          </div>
        </div>
      </div>
    )
  }
}
