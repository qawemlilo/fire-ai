import { Maximize2, PanelBottom, PictureInPicture2, X } from 'lucide-react'
import type { RadioState } from '../../../shared/types'
import { barStyle } from './skins'
import { FavouriteButton, Scrubber, StationIcon, Transport, Volume } from './skins/parts'
import { radio, smallLine } from './store'
import Waves from './skins/Waves'
import { usePlayer } from './usePlayer'

/**
 * The player docked in the bottom left corner: it sits under the left column's cards and stays
 * put while they scroll. It wears the same colours as the bar (RadioSkin.bar).
 */
export default function RadioDock({ state }: { state: RadioState }): React.JSX.Element {
  const p = usePlayer(state)
  const s = state.station
  return (
    <section
      aria-label="Radio"
      className="rs-bar rs-dock mr-[26px] mb-4 ml-4 flex shrink-0 flex-col gap-3 p-4"
      style={barStyle(state.skin)}
    >
      <div className="flex items-center gap-3">
        <button
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          title="Open the radio"
          onClick={() => radio.setMode('full')}
        >
          <StationIcon
            station={s}
            className="size-11 rounded-[11px] bg-[color-mix(in_srgb,currentColor_12%,transparent)]"
          />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold">{s?.name ?? 'Radio'}</span>
            <span className="rs-bar-muted block truncate text-[12.5px]" role="status">
              {smallLine(p.status, s)}
            </span>
          </span>
        </button>
        <button
          className="rs-bar-key -mr-2 self-start"
          aria-label="Close the radio"
          title="Close the radio"
          onClick={() => radio.setMode('closed')}
        >
          <X size={16} />
        </button>
      </div>
      {s?.podcast && <Scrubber className="[--rs-accent:var(--rs-bar-accent,var(--fire))]" />}
      <div className="flex items-center">
        <Transport
          p={p}
          size={17}
          button="rs-bar-key"
          main="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--rs-bar-ink,var(--ink))] text-[var(--rs-bar-bg,var(--surface))] disabled:opacity-40"
        />
        {s?.podcast ? (
          <span className="flex-1" />
        ) : (
          <Waves bars={14} className="rs-bar-muted mx-3 h-7 min-w-0 flex-1" />
        )}
        <FavouriteButton p={p} className="rs-bar-key" />
      </div>
      <div className="flex items-center gap-1">
        <Volume p={p} className="mr-2 min-w-0 flex-1" />
        <button
          className="rs-bar-key"
          aria-label="Open the radio"
          title="Open the radio"
          onClick={() => radio.setMode('full')}
        >
          <Maximize2 size={15} />
        </button>
        <button
          className="rs-bar-key"
          aria-label="Move the radio to a bar along the bottom"
          title="Move to a bar along the bottom"
          onClick={() => radio.setMode('mini')}
        >
          <PanelBottom size={16} />
        </button>
        <button
          className="rs-bar-key"
          aria-label="Move the radio to its own window"
          title="Move to its own window"
          onClick={() => radio.setMode('window')}
        >
          <PictureInPicture2 size={16} />
        </button>
      </div>
    </section>
  )
}
