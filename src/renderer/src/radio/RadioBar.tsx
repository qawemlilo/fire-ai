import { Maximize2, PanelLeft, PictureInPicture2, X } from 'lucide-react'
import type { RadioState } from '../../../shared/types'
import { barStyle } from './skins'
import { FavouriteButton, Scrubber, StationIcon, Transport, Volume } from './skins/parts'
import { radio, smallLine } from './store'
import Waves from './skins/Waves'
import { usePlayer } from './usePlayer'

/** The player put away as a bar along the whole bottom edge of the window. */
export default function RadioBar({ state }: { state: RadioState }): React.JSX.Element {
  const p = usePlayer(state)
  const s = state.station
  return (
    <section
      aria-label="Radio"
      className="rs-bar flex h-16 w-full shrink-0 items-center gap-4 px-4"
      style={barStyle(state.skin)}
    >
      <button
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
        title="Open the radio"
        onClick={() => radio.setMode('full')}
      >
        <StationIcon
          station={s}
          className="size-10 rounded-[10px] bg-[color-mix(in_srgb,currentColor_12%,transparent)]"
        />
        <span className="min-w-0">
          <span className="block truncate text-[14.5px] font-semibold">{s?.name ?? 'Radio'}</span>
          <span className="rs-bar-muted block truncate text-[12.5px]" role="status">
            {smallLine(p.status, s)}
          </span>
        </span>
      </button>
      {!s?.podcast && <Waves bars={14} className="rs-bar-muted h-7 w-20 shrink-0" />}
      <Transport
        p={p}
        size={17}
        button="rs-bar-key"
        main="grid size-10 place-items-center rounded-full bg-[var(--rs-bar-ink,var(--ink))] text-[var(--rs-bar-bg,var(--surface))] disabled:opacity-40"
      />
      {/* An episode's slider takes the room the buttons on the right would otherwise spread into. */}
      {s?.podcast && (
        <Scrubber className="min-w-40 flex-[1.4] [--rs-accent:var(--rs-bar-accent,var(--fire))]" />
      )}
      <div
        className={`flex min-w-0 items-center justify-end gap-1 ${s?.podcast ? 'shrink-0' : 'flex-1'}`}
      >
        <FavouriteButton p={p} className="rs-bar-key" />
        <Volume p={p} className={s?.podcast ? 'mx-2 w-24' : 'mx-2 w-32'} />
        <button
          className="rs-bar-key"
          aria-label="Open the radio"
          title="Open the radio"
          onClick={() => radio.setMode('full')}
        >
          <Maximize2 size={16} />
        </button>
        <button
          className="rs-bar-key"
          aria-label="Dock the radio in the bottom left corner"
          title="Dock in the bottom left corner"
          onClick={() => radio.setMode('side')}
        >
          <PanelLeft size={17} />
        </button>
        <button
          className="rs-bar-key"
          aria-label="Move the radio to its own window"
          title="Move to its own window"
          onClick={() => radio.setMode('window')}
        >
          <PictureInPicture2 size={17} />
        </button>
        <button
          className="rs-bar-key"
          aria-label="Close the radio"
          title="Close the radio"
          onClick={() => radio.setMode('closed')}
        >
          <X size={17} />
        </button>
      </div>
    </section>
  )
}
