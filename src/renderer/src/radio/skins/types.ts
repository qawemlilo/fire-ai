import type { RadioStation } from '../../../../shared/types'
import type { RadioStatus } from '../store'

/**
 * Everything a skin is given: what is tuned in, what the sound is doing, and the controls.
 * What is tuned in may be a podcast episode (`station.podcast`). The parts in parts.tsx allow
 * for that themselves; a skin only swaps its moving bars for the `Scrubber` then.
 */
export interface SkinProps {
  station: RadioStation | null
  status: RadioStatus
  favourite: boolean
  /** 0 to 1. */
  volume: number
  /** Whether Next and Previous have anywhere to go. */
  canStep: boolean
  /** How fast a podcast episode plays; 1 is as recorded. A station always plays at 1. */
  speed: number
  toggle(): void
  next(): void
  previous(): void
  toggleFavourite(): void
  setVolume(volume: number): void
  /** Winds a podcast episode on, or back, by so many seconds. Nothing happens for a station. */
  skip(seconds: number): void
  setSpeed(speed: number): void
}

/**
 * A skin: one look for the player. To add one, write a file here that exports a `RadioSkin`
 * and list it in `SKINS` (index.ts). Nothing else needs to know about it.
 */
export interface RadioSkin {
  /** Remembered as the chosen skin, so it never changes once shipped. */
  id: string
  name: string
  /**
   * The colours of the bar along the bottom of the window while this skin is worn. Leave out
   * to follow the app's theme.
   */
  bar?: { background: string; ink: string; muted: string; accent: string }
  /** The player's face. It fills the space it is given, whatever the size. */
  Player(props: SkinProps): React.JSX.Element
}
