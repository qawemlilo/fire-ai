import { stationFacts, statusText } from '../store'
import { FavouriteButton, Scrubber, StationIcon, Transport, Volume } from './parts'
import type { RadioSkin } from './types'
import Waves from './Waves'

/** The plain skin: it wears the app's own theme, whichever that is. */
export const studio: RadioSkin = {
  id: 'studio',
  name: 'Studio',
  Player(p) {
    const s = p.station
    return (
      <div className="rs-skin flex h-full flex-col items-center justify-center gap-5 bg-glass p-6 text-center">
        <StationIcon
          station={s}
          className="rs-studio-art rounded-[22%] bg-tile text-[44px] shadow-card"
        />
        <div className="min-w-0 max-w-full">
          <h2 className="rs-title truncate font-semibold tracking-tight">
            {s?.name ?? 'Nothing tuned in'}
          </h2>
          {s && <p className="mt-1 truncate text-[14px] text-muted">{stationFacts(s)}</p>}
          <p
            className={`mt-2 text-[13.5px] ${p.status === 'error' ? 'text-bad' : p.status === 'playing' ? 'text-ok' : 'text-muted'}`}
            role="status"
          >
            {statusText(p.status, Boolean(s), Boolean(s?.podcast))}
          </p>
        </div>
        {s?.podcast ? (
          <Scrubber className="h-9 w-full max-w-96 text-ink [--rs-accent:var(--fire)]" />
        ) : (
          <Waves className="h-9 w-full max-w-64 text-ink opacity-70" />
        )}
        <Transport
          p={p}
          button="rounded-full p-3 text-ink hover:bg-tile disabled:opacity-35"
          main="grid size-16 place-items-center rounded-full bg-ink text-surface hover:brightness-110 disabled:opacity-35"
        />
        <div className="flex w-full max-w-72 items-center gap-3 text-ink [--rs-accent:var(--ink)]">
          <FavouriteButton
            p={p}
            className={`rounded-full p-2 hover:bg-tile disabled:opacity-35 ${p.favourite ? 'text-fire' : s?.podcast ? 'bg-tile text-ink' : 'text-muted'}`}
          />
          <Volume p={p} className="flex-1" />
        </div>
      </div>
    )
  }
}
