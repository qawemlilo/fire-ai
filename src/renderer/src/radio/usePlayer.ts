import { useMemo } from 'react'
import type { RadioState } from '../../../shared/types'
import { canStep, radio, useRadio } from './store'
import type { SkinProps } from './skins/types'

/** What a skin or the bar is handed: the station, what the sound is doing, and the controls. */
export function usePlayer(state: RadioState): SkinProps {
  const status = useRadio((s) => s.status)
  return useMemo(() => {
    const station = state.station
    return {
      station,
      status,
      favourite: Boolean(station && state.favourites.some((f) => f.id === station.id)),
      volume: state.volume,
      canStep: canStep(state),
      speed: state.speed,
      toggle: radio.toggle,
      next: () => radio.step(1),
      previous: () => radio.step(-1),
      toggleFavourite: () => station && radio.toggleFavourite(station),
      setVolume: radio.setVolume,
      skip: radio.skip,
      setSpeed: radio.setSpeed
    }
  }, [state, status])
}
