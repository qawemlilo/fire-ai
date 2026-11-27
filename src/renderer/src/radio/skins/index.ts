import '../radio.css'
import { onAir } from './OnAir'
import { studio } from './Studio'
import { tuner } from './Tuner'
import type { RadioSkin } from './types'

/** Every skin, in the order the picker lists them. The first is the one a new install wears. */
export const SKINS: RadioSkin[] = [studio, tuner, onAir]

/** The skin with this id, or the first one if it is gone (a skin removed since it was chosen). */
export const findSkin = (id: string | undefined): RadioSkin =>
  SKINS.find((s) => s.id === id) ?? SKINS[0]

/** The colours a skin gives the bar and the corner player, as the CSS variables they read. */
export function barStyle(skinId: string): React.CSSProperties | undefined {
  const bar = findSkin(skinId).bar
  return bar
    ? ({
        '--rs-bar-bg': bar.background,
        '--rs-bar-ink': bar.ink,
        '--rs-bar-muted': bar.muted,
        '--rs-bar-accent': bar.accent
      } as React.CSSProperties)
    : undefined
}
