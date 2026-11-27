import { BUILT_IN_THEMES, findTheme, themeVars } from '../../shared/themes'
import type { Settings } from '../../shared/types'

/** Every variable a theme may set, so switching themes can clear the last one's. */
const THEME_VARS = Object.keys(themeVars(BUILT_IN_THEMES[0]))

export const wallpaperUrl = (file: string): string => `wallpaper://image/${file}`
export const wallpaperThumbUrl = (file: string): string => `wallpaper://thumb/${file}`

/**
 * Paints the window in the chosen theme and wallpaper by setting CSS variables on <html>,
 * over the ones in main.css. The original theme sets none. Light or dark is the main
 * process's side of the same settings.
 */
export function applyAppearance(settings: Settings): void {
  const style = document.documentElement.style
  const theme = findTheme(settings.themeId, settings.customThemes)
  const vars = theme ? themeVars(theme) : {}
  for (const name of THEME_VARS) {
    if (name in vars) style.setProperty(name, vars[name])
    else style.removeProperty(name)
  }
  if (settings.wallpaper) {
    // The theme's panel colour over the picture, so text on it stays readable.
    const veil = `color-mix(in srgb, var(--surface) ${settings.wallpaperDim}%, transparent)`
    style.setProperty(
      '--backdrop',
      `linear-gradient(${veil}, ${veil}), url("${wallpaperUrl(settings.wallpaper)}") center / cover no-repeat fixed`
    )
  } else style.removeProperty('--backdrop')
}
