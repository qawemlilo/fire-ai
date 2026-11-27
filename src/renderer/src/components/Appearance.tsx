import { useEffect, useRef, useState } from 'react'
import { Check, Download, ImagePlus, LoaderCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  BUILT_IN_THEMES,
  DEFAULT_THEME_ID,
  findTheme,
  MAX_CUSTOM_THEMES,
  themeBackground,
  type Theme
} from '../../../shared/themes'
import { DEFAULT_LANDING_LAYOUT } from '../../../shared/landing'
import type { Settings, ThemeChoice, Wallpaper } from '../../../shared/types'
import { useApp } from '../store'
import { wallpaperThumbUrl } from '../theme'

// The Appearance part of Settings: the colour theme, themes of the user's own, and the wallpaper.

const input =
  'w-full rounded-md border border-line bg-raised px-2.5 py-1.5 text-[13px] outline-none focus:border-accent selectable'
const button =
  'inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-3 py-1.5 text-[13px] hover:border-muted disabled:opacity-50'

const message = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/** The original theme as it looks in light and in dark, for its tile and as a starting point. */
const ORIGINAL: Record<'light' | 'dark', Theme> = {
  light: {
    id: DEFAULT_THEME_ID,
    name: 'FireAI',
    dark: false,
    background: ['#e3ebf8', '#b3c7e8', '#8b95a6'],
    surface: '#f3f6fb',
    ink: '#131a24',
    accent: '#1f4fd1',
    fire: '#f2622a'
  },
  dark: {
    id: DEFAULT_THEME_ID,
    name: 'FireAI',
    dark: true,
    background: ['#2b3a59', '#18233b', '#0a0e17'],
    surface: '#161e2e',
    ink: '#eef2f8',
    accent: '#a3bcff',
    fire: '#ff7a45'
  }
}

const tile = (selected: boolean): string =>
  `relative block w-full overflow-hidden rounded-lg border-2 ${selected ? 'border-accent' : 'border-transparent hover:border-line'}`

/** A small picture of a theme: its background, a panel on it, its text and its two colours. */
function Swatch({ theme }: { theme: Theme }): React.JSX.Element {
  return (
    <span
      className="flex h-14 items-center justify-center"
      style={{ background: themeBackground(theme) }}
      aria-hidden
    >
      <span
        className="flex h-8 w-[72%] items-center gap-1.5 rounded-md px-2 shadow-sm"
        style={{ background: theme.surface }}
      >
        <span className="h-1.5 flex-1 rounded-full" style={{ background: theme.ink }} />
        <span className="size-2.5 rounded-full" style={{ background: theme.accent }} />
        <span className="size-2.5 rounded-full" style={{ background: theme.fire }} />
      </span>
    </span>
  )
}

function ColourField(props: {
  label: string
  value: string
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <input
        type="color"
        className="h-7 w-9 shrink-0 rounded border border-line bg-raised p-0.5"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.label}
    </label>
  )
}

/** Changes one custom theme. Every change shows in the window straight away. */
function ThemeEditor(props: {
  theme: Theme
  onChange: (theme: Theme) => void
  onDelete: () => void
  onDone: () => void
}): React.JSX.Element {
  const { theme, onChange } = props
  const [name, setName] = useState(theme.name)
  const set = (patch: Partial<Theme>): void => onChange({ ...theme, ...patch })
  const first = theme.background[0]
  const last = theme.background[theme.background.length - 1]

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <div className="flex items-center gap-2">
        <input
          className={input}
          aria-label="Theme name"
          maxLength={40}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            if (e.target.value.trim()) set({ name: e.target.value })
          }}
        />
        <div
          className="flex shrink-0 rounded-md border border-line bg-raised p-0.5"
          role="radiogroup"
          aria-label="Light or dark"
        >
          {[false, true].map((dark) => (
            <button
              key={String(dark)}
              role="radio"
              aria-checked={theme.dark === dark}
              className={`rounded px-3 py-1 text-[13px] ${theme.dark === dark ? 'bg-ink text-surface' : 'text-muted hover:text-ink'}`}
              onClick={() => set({ dark })}
            >
              {dark ? 'Dark' : 'Light'}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        <ColourField
          label="Background, centre"
          value={first}
          onChange={(v) => set({ background: [v, last] })}
        />
        <ColourField
          label="Background, edges"
          value={last}
          onChange={(v) => set({ background: [first, v] })}
        />
        <ColourField label="Panels" value={theme.surface} onChange={(v) => set({ surface: v })} />
        <ColourField label="Text" value={theme.ink} onChange={(v) => set({ ink: v })} />
        <ColourField label="Links" value={theme.accent} onChange={(v) => set({ accent: v })} />
        <ColourField label="Highlights" value={theme.fire} onChange={(v) => set({ fire: v })} />
      </div>
      <p className="text-xs leading-snug text-muted">
        Light themes want dark text and dark themes light text. Cards and message bubbles are
        frosted glass over the background, lighter or darker to match.
      </p>
      <div className="flex gap-2">
        <button className={button} onClick={props.onDelete}>
          <Trash2 size={13} /> Delete theme
        </button>
        <span className="flex-1" />
        <button
          className="rounded-md bg-ink px-3 py-1.5 text-[13px] font-semibold text-surface hover:opacity-90"
          onClick={props.onDone}
        >
          Done
        </button>
      </div>
    </div>
  )
}

function Themes(props: {
  settings: Settings
  update: (patch: Partial<Settings>) => Promise<void>
}): React.JSX.Element {
  const { settings, update } = props
  const setSettings = useApp((s) => s.setSettings)
  const [editing, setEditing] = useState<string | null>(null)
  const edited = settings.customThemes.find((t) => t.id === editing)

  // Dragging in a colour picker changes a theme many times a second. The window follows at
  // once; the settings file is written when the changes pause.
  const unsaved = useRef<Theme[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const flush = (): void => {
    clearTimeout(timer.current)
    if (unsaved.current) void window.api.settings.update({ customThemes: unsaved.current })
    unsaved.current = null
  }
  useEffect(() => flush, [])

  const change = (theme: Theme): void => {
    const now = useApp.getState().settings
    if (!now) return
    const customThemes = now.customThemes.map((t) => (t.id === theme.id ? theme : t))
    setSettings({ ...now, customThemes })
    unsaved.current = customThemes
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 300)
  }

  const pick = (id: string): void => {
    flush()
    if (id !== editing) setEditing(null)
    void update({ themeId: id })
  }

  /** A new theme starts as a copy of the one in use, so there is something to change. */
  const create = async (): Promise<void> => {
    flush()
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    const from =
      findTheme(settings.themeId, settings.customThemes) ?? ORIGINAL[dark ? 'dark' : 'light']
    const id = `custom-${Date.now().toString(36)}`
    const theme: Theme = {
      ...from,
      id,
      name: 'My theme',
      background: [from.background[0], from.background[from.background.length - 1]]
    }
    await update({ customThemes: [...settings.customThemes, theme], themeId: id })
    setEditing(id)
  }

  const remove = (id: string): void => {
    unsaved.current = null
    clearTimeout(timer.current)
    setEditing(null)
    void update({ customThemes: settings.customThemes.filter((t) => t.id !== id) })
  }

  const original =
    ORIGINAL[
      settings.theme === 'system'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches &&
          settings.themeId === DEFAULT_THEME_ID
          ? 'dark'
          : 'light'
        : settings.theme
    ]
  const themes = [original, ...BUILT_IN_THEMES, ...settings.customThemes]

  return (
    <div className="flex flex-col gap-3">
      <span className="text-[13px] font-medium">Theme</span>
      <div className="grid grid-cols-5 gap-2.5" role="radiogroup" aria-label="Theme">
        {themes.map((t) => {
          const selected = settings.themeId === t.id
          const custom = t.id.startsWith('custom-')
          return (
            <div key={t.id} className="group relative">
              <button
                role="radio"
                aria-checked={selected}
                className={tile(selected)}
                onClick={() => pick(t.id)}
              >
                <Swatch theme={t} />
                <span className="block truncate bg-raised px-2 py-1 text-left text-xs">
                  {t.name}
                </span>
              </button>
              {custom && (
                <button
                  className="absolute top-1.5 right-1.5 rounded bg-surface p-1 text-muted opacity-0 shadow group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
                  aria-label={`Edit the theme ${t.name}`}
                  onClick={() => {
                    if (!selected) pick(t.id)
                    setEditing(t.id)
                  }}
                >
                  <Pencil size={12} />
                </button>
              )}
            </div>
          )
        })}
        {settings.customThemes.length < MAX_CUSTOM_THEMES && (
          <button
            className="flex min-h-[84px] flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-line text-xs text-muted hover:border-muted hover:text-ink"
            onClick={() => void create()}
          >
            <Plus size={16} />
            New theme
          </button>
        )}
      </div>

      {settings.themeId === DEFAULT_THEME_ID && (
        <div
          className="flex w-fit rounded-md border border-line bg-raised p-0.5"
          role="radiogroup"
          aria-label="Light or dark"
        >
          {(['system', 'light', 'dark'] as ThemeChoice[]).map((t) => (
            <button
              key={t}
              role="radio"
              aria-checked={settings.theme === t}
              className={`rounded px-3 py-1 text-[13px] ${settings.theme === t ? 'bg-ink text-surface' : 'text-muted hover:text-ink'}`}
              onClick={() => void update({ theme: t })}
            >
              {t === 'system' ? 'Match system' : t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      )}

      {edited && (
        <ThemeEditor
          key={edited.id}
          theme={edited}
          onChange={change}
          onDelete={() => remove(edited.id)}
          onDone={() => {
            flush()
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function Wallpapers(props: {
  settings: Settings
  update: (patch: Partial<Settings>) => Promise<void>
}): React.JSX.Element {
  const { settings, update } = props
  const setSettings = useApp((s) => s.setSettings)
  const [all, setAll] = useState<Wallpaper[]>([])
  const [library, setLibrary] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [dim, setDim] = useState(settings.wallpaperDim)

  useEffect(() => {
    void window.api.wallpapers.list().then(setAll)
  }, [])

  const attempt = async (action: () => Promise<void>): Promise<void> => {
    setError('')
    try {
      await action()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(null)
    }
  }

  /** Uses a picture as the wallpaper, downloading it first if it is not here yet. */
  const use = (w: Wallpaper): Promise<void> =>
    attempt(async () => {
      if (!w.installed) {
        setBusy(w.file)
        setAll(await window.api.wallpapers.install(w.file))
      }
      await update({ wallpaper: w.file })
    })

  const add = (): Promise<void> =>
    attempt(async () => {
      const file = await window.api.wallpapers.add()
      if (!file) return
      setAll(await window.api.wallpapers.list())
      await update({ wallpaper: file })
    })

  const remove = (w: Wallpaper): Promise<void> =>
    attempt(async () => {
      setSettings(await window.api.wallpapers.remove(w.file))
      setAll(await window.api.wallpapers.list())
    })

  const installed = all.filter((w) => w.installed)
  const toDownload = all.filter((w) => !w.own && !w.installed)

  const picture = (w: Wallpaper): React.JSX.Element => {
    const selected = settings.wallpaper === w.file
    return (
      <div key={w.file} className="group relative">
        <button
          role="radio"
          aria-checked={selected}
          aria-label={w.installed ? w.name : `Download ${w.name}`}
          className={tile(selected)}
          disabled={busy !== null}
          onClick={() => void use(w)}
        >
          <img
            src={wallpaperThumbUrl(w.file)}
            alt=""
            loading="lazy"
            className="block aspect-[8/5] w-full bg-tile object-cover"
          />
          {!w.installed && (
            <span className="absolute top-1.5 left-1.5 rounded bg-surface p-1 text-ink shadow">
              {busy === w.file ? (
                <LoaderCircle size={12} className="animate-spin" />
              ) : (
                <Download size={12} />
              )}
            </span>
          )}
          {selected && (
            <span className="absolute top-1.5 left-1.5 rounded bg-accent p-1 text-surface shadow">
              <Check size={12} />
            </span>
          )}
          <span className="block bg-raised px-2 py-1 text-left">
            <span className="block truncate text-xs">{w.name}</span>
            {w.author && <span className="block truncate text-[11px] text-muted">{w.author}</span>}
          </span>
        </button>
        {w.installed && (
          <button
            className="absolute top-1.5 right-1.5 rounded bg-surface p-1 text-muted opacity-0 shadow group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
            aria-label={`Remove ${w.name}`}
            onClick={() => void remove(w)}
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <span className="flex items-baseline text-[13px] font-medium">
        <span className="flex-1">Wallpaper</span>
        <button className={button} disabled={busy !== null} onClick={() => void add()}>
          <ImagePlus size={13} /> Choose a picture…
        </button>
      </span>

      <div className="grid grid-cols-5 gap-2.5" role="radiogroup" aria-label="Wallpaper">
        <button
          role="radio"
          aria-checked={!settings.wallpaper}
          className={tile(!settings.wallpaper)}
          onClick={() => void update({ wallpaper: '' })}
        >
          <span
            className="block aspect-[8/5] w-full"
            style={{ background: 'var(--sky)' }}
            aria-hidden
          />
          <span className="block bg-raised px-2 py-1 text-left">
            <span className="block truncate text-xs">None</span>
            <span className="block truncate text-[11px] text-muted">Theme background</span>
          </span>
        </button>
        {installed.map(picture)}
      </div>

      {settings.wallpaper && (
        <label className="flex items-center gap-3 text-[13px]">
          <span className="shrink-0">Soften</span>
          <input
            type="range"
            min={0}
            max={80}
            step={5}
            className="flex-1 accent-(--accent)"
            value={dim}
            onChange={(e) => {
              const wallpaperDim = Number(e.target.value)
              setDim(wallpaperDim)
              // Follow the slider at once; save when it is let go.
              const now = useApp.getState().settings
              if (now) setSettings({ ...now, wallpaperDim })
            }}
            onPointerUp={() => void update({ wallpaperDim: dim })}
            onKeyUp={() => void update({ wallpaperDim: dim })}
          />
          <span className="w-9 shrink-0 text-right text-xs text-muted tabular-nums">{dim}%</span>
        </label>
      )}

      {error && <p className="text-xs text-bad">{error}</p>}

      {toDownload.length > 0 && (
        <div className="flex flex-col gap-2">
          <button
            className="w-fit text-[13px] font-medium text-accent hover:underline"
            aria-expanded={library}
            onClick={() => setLibrary(!library)}
          >
            {library ? 'Hide the library' : `Browse the library (${toDownload.length} more)`}
          </button>
          {library && (
            <>
              <div className="grid grid-cols-5 gap-2.5">{toDownload.map(picture)}</div>
              <p className="text-xs leading-snug text-muted">
                Free photographs from Unsplash, served by Lorem Picsum. Click one to download it and
                use it. Downloaded pictures are kept on this Mac.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** When the landing screen (the clock, headlines, calendar and weather) covers the window. */
function LandingScreen(props: {
  settings: Settings
  update: (patch: Partial<Settings>) => Promise<void>
}): React.JSX.Element {
  const { settings, update } = props
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-[13px] font-medium">Landing screen</h3>
      <label className="flex items-start gap-2.5 text-[13px]">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-[var(--fire)]"
          checked={settings.landingOnLaunch}
          onChange={(e) => void update({ landingOnLaunch: e.target.checked })}
        />
        <span>
          <span className="font-medium">Show it when FireAI opens</span>
          <span className="mt-0.5 block text-xs leading-snug text-muted">
            The time, today’s headlines, your calendar and the weather, before the app itself.
          </span>
        </span>
      </label>
      <label className="flex items-center gap-3 text-[13px]">
        <span className="shrink-0">Show it again when the app has not been used for</span>
        <select
          className={`${input} w-auto`}
          value={settings.landingIdleMinutes}
          onChange={(e) => void update({ landingIdleMinutes: Number(e.target.value) })}
        >
          <option value={1}>1 minute</option>
          <option value={5}>5 minutes</option>
          <option value={15}>15 minutes</option>
          <option value={30}>30 minutes</option>
          <option value={0}>Never</option>
        </select>
      </label>
      <div className="flex items-center gap-3 text-[13px]">
        <span className="min-w-0 flex-1 text-xs leading-snug text-muted">
          On the landing screen, drag a card by the grip in its corner to move it, and drag the gap
          between two cards or two rows to resize them.
        </span>
        <button
          className="pill shrink-0 py-1.5 text-[13px]"
          disabled={
            JSON.stringify(settings.landingLayout) === JSON.stringify(DEFAULT_LANDING_LAYOUT)
          }
          onClick={() => void update({ landingLayout: DEFAULT_LANDING_LAYOUT })}
        >
          Reset the layout
        </button>
      </div>
    </div>
  )
}

export default function Appearance(props: {
  settings: Settings
  update: (patch: Partial<Settings>) => Promise<void>
}): React.JSX.Element {
  return (
    <>
      <Themes {...props} />
      <Wallpapers {...props} />
      <LandingScreen {...props} />
    </>
  )
}
