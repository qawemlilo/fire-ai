import { app, nativeTheme } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { DEFAULT_LANDING_LAYOUT } from '../../shared/landing'
import { findTheme } from '../../shared/themes'
import type { SecretKey, Settings, SettingsView } from '../../shared/types'
import { record } from './db'
import { getSecret } from './secrets'
import { wallpaperInstalled } from '../wallpapers'

const isAddress = (text: string): boolean => /^[^\s@<>]+@[^\s@<>]+$/.test(text)

/** Where reminder emails go from and to, or null while the mail server is not filled in. */
export function emailRoute(): { from: string; to: string } | null {
  const s = getSettings()
  const from = s.smtpFrom || s.smtpUser
  const to = s.reminderEmail || from
  return s.smtpHost && isAddress(from) && isAddress(to) ? { from, to } : null
}

const defaults: Settings = {
  theme: 'system',
  themeId: 'fireai',
  customThemes: [],
  wallpaper: '',
  wallpaperDim: 30,
  landingOnLaunch: true,
  landingIdleMinutes: 5,
  landingLayout: DEFAULT_LANDING_LAYOUT,
  provider: 'anthropic',
  // Starting choices; Settings lists what each provider offers and any name can be typed in.
  models: {
    anthropic: 'claude-opus-5-5',
    openai: 'gpt-5',
    google: 'gemini-2.5-pro',
    deepseek: 'deepseek-chat',
    ollama: 'llama3.3'
  },
  ollamaBaseUrl: 'http://localhost:11434/v1',
  googleClientId: '',
  githubClientId: '',
  checkMinutes: 5,
  aiSummaries: true,
  proactive: true,
  skipNewsletters: true,
  weatherLocations: [],
  clockCities: [],
  newsFeeds: [],
  newsAuto: true,
  newsHidden: [],
  newsVotes: { publishers: {}, stories: {} },
  mutedOrigins: [],
  senderNames: {},
  smtpHost: '',
  smtpPort: 587,
  smtpUser: '',
  smtpFrom: '',
  reminderEmail: '',
  fileOpeners: {},
  // Fahrenheit where it is the everyday unit; Celsius everywhere else.
  weatherUnit: /-(US|BS|KY|LR|PW|FM|MH)\b/.test(Intl.DateTimeFormat().resolvedOptions().locale)
    ? 'fahrenheit'
    : 'celsius'
}

const SECRET_KEYS: SecretKey[] = [
  'apiKey.anthropic',
  'apiKey.openai',
  'apiKey.google',
  'apiKey.deepseek',
  'tavily',
  'google.clientSecret',
  'github.token',
  'smtp.password'
]

let cache: Settings | null = null
const file = (): string => join(app.getPath('userData'), 'settings.json')

export function getSettings(): Settings {
  if (cache) return cache
  let saved: Partial<Settings> = {}
  if (existsSync(file())) {
    try {
      saved = JSON.parse(readFileSync(file(), 'utf8'))
    } catch (err) {
      console.error('Could not read settings; using defaults.', err)
    }
  }
  cache = { ...defaults, ...saved, models: { ...defaults.models, ...saved.models } }
  return cache
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const current = getSettings()
  cache = { ...current, ...patch, models: { ...current.models, ...patch.models } }
  const before = current as unknown as Record<string, unknown>
  const changes = Object.entries(cache)
    .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]))
    .map(([key, to]) => ({ setting: key, from: before[key], to }))
  if (changes.length > 0) {
    record('settings.changed', `Changed ${changes.map((c) => c.setting).join(', ')}`, changes)
  }
  writeFileSync(file(), JSON.stringify(cache, null, 2))
  applyTheme()
  return cache
}

/**
 * Light or dark, which CSS reads through prefers-color-scheme. A colour theme is one or the
 * other by itself; the original theme follows the OS unless the user picked one.
 */
export function applyTheme(): void {
  const s = getSettings()
  const theme = findTheme(s.themeId, s.customThemes)
  nativeTheme.themeSource = theme ? (theme.dark ? 'dark' : 'light') : s.theme
}

export function settingsView(): SettingsView {
  const secretsSet = Object.fromEntries(
    SECRET_KEYS.map((k) => [k, Boolean(getSecret(k))])
  ) as Record<SecretKey, boolean>
  const settings = getSettings()
  return {
    ...settings,
    // A picture deleted from the folder by hand is no wallpaper any more.
    wallpaper: wallpaperInstalled(settings.wallpaper) ? settings.wallpaper : '',
    secretsSet,
    emailReady: Boolean(emailRoute())
  }
}

export function isSecretKey(key: string): key is SecretKey {
  return (SECRET_KEYS as string[]).includes(key)
}
