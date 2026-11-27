// Colour themes: the built-in ones, and how a theme turns into the CSS variables in main.css.
// Shared so the main process (which sets light or dark for the window) and the renderer
// (which paints the colours) agree on what each theme is.

export interface Theme {
  id: string
  name: string
  /** Whether this is a dark theme: light text on dark panels. */
  dark: boolean
  /** The window background, a glow from the first colour (centre) out to the last (edges). */
  background: string[]
  /** Dialogs, menus and inputs. */
  surface: string
  /** Text. */
  ink: string
  /** Links and focus rings. */
  accent: string
  /** Buttons and marks that ask for a decision. */
  fire: string
}

/** The original look. It has no fixed colours here: main.css holds its light and dark sets. */
export const DEFAULT_THEME_ID = 'fireai'

export const MAX_CUSTOM_THEMES = 30

export const BUILT_IN_THEMES: Theme[] = [
  {
    id: 'paper',
    name: 'Paper',
    dark: false,
    background: ['#fbf6ec', '#ecdfc6', '#d6c4a2'],
    surface: '#f8f3e8',
    ink: '#2a2118',
    accent: '#96490f',
    fire: '#d9541e'
  },
  {
    id: 'sakura',
    name: 'Sakura',
    dark: false,
    background: ['#fdeef2', '#f4c6d4', '#d7a0ba'],
    surface: '#fbf1f4',
    ink: '#33161f',
    accent: '#a81f57',
    fire: '#de3f76'
  },
  {
    id: 'meadow',
    name: 'Meadow',
    dark: false,
    background: ['#eef7e6', '#c3dfb4', '#8fb894'],
    surface: '#f2f7ee',
    ink: '#16261a',
    accent: '#17603a',
    fire: '#e2731a'
  },
  {
    id: 'lagoon',
    name: 'Lagoon',
    dark: false,
    background: ['#e4f6f5', '#a8dcda', '#74b3bf'],
    surface: '#eff8f8',
    ink: '#0f2529',
    accent: '#0a606c',
    fire: '#ee6c4d'
  },
  {
    id: 'sandstone',
    name: 'Sandstone',
    dark: false,
    background: ['#fbeadb', '#edc19c', '#c98f72'],
    surface: '#faf1e8',
    ink: '#2e1a10',
    accent: '#983a17',
    fire: '#d2452a'
  },
  {
    id: 'midnight',
    name: 'Midnight',
    dark: true,
    background: ['#1b2238', '#0c1020', '#05060c'],
    surface: '#11162a',
    ink: '#e8ecf8',
    accent: '#8fa8ff',
    fire: '#ff7a45'
  },
  {
    id: 'ember',
    name: 'Ember',
    dark: true,
    background: ['#4a1f14', '#26100c', '#120807'],
    surface: '#1f1210',
    ink: '#fbeee6',
    accent: '#ffb38a',
    fire: '#ff6a2b'
  },
  {
    id: 'forest',
    name: 'Forest',
    dark: true,
    background: ['#1f3d2e', '#10231a', '#08120d'],
    surface: '#12211a',
    ink: '#e9f5ec',
    accent: '#8fe0a8',
    fire: '#f5a524'
  },
  {
    id: 'aurora',
    name: 'Aurora',
    dark: true,
    background: ['#3a2a6b', '#1a1b45', '#0a1024'],
    surface: '#191a38',
    ink: '#eeeaff',
    accent: '#7fe3d0',
    fire: '#c48bff'
  },
  {
    id: 'graphite',
    name: 'Graphite',
    dark: true,
    background: ['#3a3d42', '#1f2124', '#111214'],
    surface: '#1c1e21',
    ink: '#f0f1f2',
    accent: '#9ecbff',
    fire: '#ff8a3d'
  }
]

const HEX = /^#[0-9a-f]{6}$/i
const isHex = (value: unknown): value is string => typeof value === 'string' && HEX.test(value)

/** The theme with this id, built in or custom; null for the original look and unknown ids. */
export function findTheme(id: string, custom: Theme[]): Theme | null {
  return BUILT_IN_THEMES.find((t) => t.id === id) ?? custom.find((t) => t.id === id) ?? null
}

/** Keeps only well-formed custom themes, so nothing odd from the window reaches the settings file. */
export function cleanThemes(input: unknown): Theme[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const out: Theme[] = []
  for (const t of input as Partial<Theme>[]) {
    if (typeof t?.id !== 'string' || !/^custom-[a-z0-9]{1,24}$/.test(t.id) || seen.has(t.id)) {
      continue
    }
    const background = Array.isArray(t.background) ? t.background.filter(isHex).slice(0, 4) : []
    if (background.length < 2 || ![t.surface, t.ink, t.accent, t.fire].every(isHex)) continue
    seen.add(t.id)
    out.push({
      id: t.id,
      name:
        String(t.name ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 40) || 'My theme',
      dark: Boolean(t.dark),
      background,
      surface: t.surface!,
      ink: t.ink!,
      accent: t.accent!,
      fire: t.fire!
    })
    if (out.length >= MAX_CUSTOM_THEMES) break
  }
  return out
}

/** Whether text on this colour should be dark, by how bright the colour is. */
function isBright(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45
}

export const themeBackground = (theme: Theme): string =>
  `radial-gradient(130% 90% at 50% 30%, ${theme.background.join(', ')})`

/**
 * The CSS variables a theme sets, over the ones in main.css. The glass panels, the status
 * colours and the weather colours are not here: they come from main.css by light or dark,
 * which the main process sets to match the theme.
 */
export function themeVars(theme: Theme): Record<string, string> {
  return {
    '--sky': themeBackground(theme),
    '--surface': theme.surface,
    '--raised': `color-mix(in srgb, ${theme.surface}, white ${theme.dark ? 8 : 70}%)`,
    '--ink': theme.ink,
    '--muted': `color-mix(in srgb, ${theme.ink} 64%, ${theme.surface})`,
    '--line': `color-mix(in srgb, ${theme.ink} 14%, transparent)`,
    '--accent': theme.accent,
    '--fire': theme.fire,
    '--fire-ink': isBright(theme.fire) ? '#1b0a02' : '#ffffff'
  }
}
