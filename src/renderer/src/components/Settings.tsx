import { createContext, useContext, useEffect, useState } from 'react'
import {
  AlarmClock,
  Bell,
  GitBranch,
  Globe,
  Hash,
  Mail,
  MapPin,
  Newspaper,
  Palette,
  Puzzle,
  Rss,
  Share2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X
} from 'lucide-react'
import type {
  DeviceCode,
  ModelList,
  NewsFeed,
  MutedOrigin,
  ProviderId,
  SecretKey,
  Settings as SettingsData
} from '../../../shared/types'
import { muteId } from '../../../shared/types'
import { useApp, webSearchVia } from '../store'
import Appearance from './Appearance'
import ExtensionSettings from './ExtensionSettings'

const PROVIDERS: { id: ProviderId; name: string }[] = [
  { id: 'anthropic', name: 'Anthropic (Claude)' },
  { id: 'openai', name: 'OpenAI' },
  { id: 'google', name: 'Google (Gemini)' },
  { id: 'deepseek', name: 'DeepSeek' },
  { id: 'ollama', name: 'Ollama (runs on this Mac)' }
]

const input =
  'w-full rounded-md border border-line bg-raised px-2.5 py-1.5 text-[13px] outline-none focus:border-accent selectable'
const button =
  'rounded-md border border-line bg-raised px-3 py-1.5 text-[13px] hover:border-muted disabled:opacity-50'
const primary =
  'rounded-md bg-ink px-3 py-1.5 text-[13px] font-semibold text-surface hover:opacity-90 disabled:opacity-50'

const MUTED_KINDS: Record<MutedOrigin['source'], string> = {
  gmail: 'Email sender',
  github: 'GitHub repository',
  calendar: 'Recurring event',
  draft: 'Drafts',
  reminder: 'Reminders'
}

const message = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/** Feeds the headlines card can hold, as the main process allows. */
const MAX_NEWS_FEEDS = 20

const FEED_KINDS: Record<NewsFeed['kind'], { icon: React.ReactNode; name: string }> = {
  source: { icon: <Rss size={13} />, name: 'Source' },
  topic: { icon: <Hash size={13} />, name: 'Topic' },
  location: { icon: <MapPin size={13} />, name: 'Place' }
}

/** What the thumbs up and down have taught the headlines, publisher by publisher. */
function NewsVotesList({ settings }: { settings: SettingsData }): React.JSX.Element {
  const setSettings = useApp((s) => s.setSettings)
  const reset = async (key?: string): Promise<void> =>
    setSettings(await window.api.news.resetVotes(key))
  const rows = Object.entries(settings.newsVotes.publishers)
    .map(([key, p]) => ({ key, ...p, net: p.up - p.down }))
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name))
  const count = (n: number): string => String(Math.round(n * 10) / 10)

  return (
    <div>
      <span className="mb-1 flex items-baseline text-[13px] font-medium">
        <span className="flex-1">Your votes</span>
        {rows.length > 0 && (
          <button
            className="text-xs font-normal text-muted hover:text-ink"
            onClick={() => void reset()}
          >
            Reset all
          </button>
        )}
      </span>
      <span className="mb-2 block text-xs leading-snug text-muted">
        Give a story a thumbs up or down to see more or less from its publisher. Older votes count
        for less over time.
      </span>
      {rows.length === 0 ? (
        <p className="text-[13px] text-muted">No votes yet.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((p) => (
            <li key={p.key} className="flex items-center gap-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-muted tabular-nums">
                <span className="flex items-center gap-0.5" title="Thumbs up">
                  <ThumbsUp size={12} /> {count(p.up)}
                </span>
                <span className="flex items-center gap-0.5" title="Thumbs down">
                  <ThumbsDown size={12} /> {count(p.down)}
                </span>
              </span>
              <span
                className={`w-12 shrink-0 text-xs font-medium ${p.net > 0 ? 'text-accent' : p.net < 0 ? 'text-bad' : 'text-muted'}`}
              >
                {p.net > 0 ? 'More' : p.net < 0 ? 'Less' : 'Even'}
              </span>
              <button
                className={button}
                aria-label={`Reset votes for ${p.name}`}
                onClick={() => void reset(p.key)}
              >
                Reset
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** What the headlines are made of: the feeds followed and the publishers left out. */
function NewsSettings(props: {
  settings: SettingsData
  update: (patch: Partial<SettingsData>) => Promise<void>
}): React.JSX.Element {
  const { settings, update } = props
  const feeds = settings.newsFeeds
  const [address, setAddress] = useState('')
  const [finding, setFinding] = useState(false)
  const [error, setError] = useState('')
  const [hide, setHide] = useState('')
  const [known, setKnown] = useState<string[]>([])
  const full = feeds.length >= MAX_NEWS_FEEDS

  useEffect(() => {
    void window.api.news.publishers().then(setKnown)
  }, [])

  const addSource = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!address.trim() || finding) return
    setFinding(true)
    setError('')
    try {
      const found = await window.api.news.findSource(address)
      if (feeds.some((f) => f.id === found.id)) {
        setError(`${found.name} is already one of your sources.`)
      } else {
        await update({ newsFeeds: [...feeds, found] })
        setAddress('')
      }
    } catch (err) {
      setError(message(err))
    } finally {
      setFinding(false)
    }
  }

  const hidePublisher = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!hide.trim()) return
    void update({ newsHidden: [...settings.newsHidden, hide] })
    setHide('')
  }

  return (
    <>
      <div>
        <span className="mb-1 block text-[13px] font-medium">Following</span>
        <span className="mb-2 block text-xs leading-snug text-muted">
          Each one is a feed in Your headlines, and its stories are mixed into “For you”. Topics and
          places can also be added from the card.
        </span>
        {feeds.length === 0 ? (
          <p className="text-[13px] text-muted">Nothing yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {feeds.map((f) => (
              <li key={f.id} className="flex items-center gap-2.5 text-[13px]">
                <span
                  className="shrink-0 text-muted"
                  role="img"
                  aria-label={FEED_KINDS[f.kind].name}
                  title={FEED_KINDS[f.kind].name}
                >
                  {FEED_KINDS[f.kind].icon}
                </span>
                <span className="min-w-0 flex-1 truncate" title={f.url}>
                  {f.name}
                  {f.url && (
                    <span className="text-muted">
                      {' '}
                      · {new URL(f.url).hostname.replace(/^www\./, '')}
                    </span>
                  )}
                </span>
                <button
                  className={button}
                  aria-label={`Remove ${f.name}`}
                  onClick={() => void update({ newsFeeds: feeds.filter((x) => x.id !== f.id) })}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={(e) => void addSource(e)}>
        <span className="mb-1 block text-[13px] font-medium">Add a source</span>
        <div className="flex gap-2">
          <input
            className={input}
            value={address}
            disabled={full}
            placeholder={
              full
                ? `You can follow up to ${MAX_NEWS_FEEDS}`
                : 'e.g. bbc.com/news or a feed address'
            }
            aria-label="Address of a news site or its feed"
            aria-invalid={Boolean(error) || undefined}
            onChange={(e) => {
              setAddress(e.target.value)
              setError('')
            }}
          />
          <button type="submit" className={primary} disabled={full || finding || !address.trim()}>
            {finding ? 'Looking…' : 'Add'}
          </button>
        </div>
        <span className={`mt-1 block text-xs leading-snug ${error ? 'text-bad' : 'text-muted'}`}>
          {error ||
            'A news site’s address is enough if it has an RSS or Atom feed. Its stories come straight from the site.'}
        </span>
      </form>

      <div>
        <span className="mb-1 block text-[13px] font-medium">Hidden publishers</span>
        <span className="mb-2 block text-xs leading-snug text-muted">
          Stories from these are left out of topics, places and “For you”.
        </span>
        {settings.newsHidden.length > 0 && (
          <ul className="mb-2 flex flex-col gap-1.5">
            {settings.newsHidden.map((h) => (
              <li key={h} className="flex items-center gap-2.5 text-[13px]">
                <span className="min-w-0 flex-1 truncate">{h}</span>
                <button
                  className={button}
                  aria-label={`Show stories from ${h} again`}
                  onClick={() =>
                    void update({ newsHidden: settings.newsHidden.filter((x) => x !== h) })
                  }
                >
                  Show again
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="flex gap-2" onSubmit={hidePublisher}>
          <input
            className={input}
            value={hide}
            list="news-publishers"
            placeholder="Publisher name, as it shows under a story"
            aria-label="Publisher to hide"
            onChange={(e) => setHide(e.target.value)}
          />
          <datalist id="news-publishers">
            {known
              .filter((k) => !settings.newsHidden.some((h) => h.toLowerCase() === k.toLowerCase()))
              .map((k) => (
                <option key={k} value={k} />
              ))}
          </datalist>
          <button type="submit" className={button} disabled={!hide.trim()}>
            Hide
          </button>
        </form>
      </div>

      <NewsVotesList settings={settings} />

      <label className="flex items-start gap-2.5 text-[13px]">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-[var(--fire)]"
          checked={settings.newsAuto}
          onChange={(e) => void update({ newsAuto: e.target.checked })}
        />
        <span>
          <span className="font-medium">Work out my places and interests</span>
          <span className="mt-0.5 block text-xs leading-snug text-muted">
            Adds them to “For you” from your saved weather places, chats and tasks, using your AI
            model.
          </span>
        </span>
      </label>
    </>
  )
}

const TABS = [
  { id: 'appearance', name: 'Appearance', icon: Palette },
  { id: 'model', name: 'AI model', icon: Sparkles },
  { id: 'updates', name: 'Updates', icon: Bell },
  { id: 'news', name: 'News', icon: Newspaper },
  { id: 'google', name: 'Google', icon: Mail },
  { id: 'github', name: 'GitHub', icon: GitBranch },
  { id: 'web', name: 'Web search', icon: Globe },
  { id: 'chrome', name: 'Chrome', icon: Puzzle },
  { id: 'email', name: 'Email reminders', icon: AlarmClock },
  { id: 'social', name: 'Social', icon: Share2 }
] as const

type TabId = (typeof TABS)[number]['id']

/** The tab that is open. A section draws itself only when it is its own. */
const OpenTab = createContext<TabId>('appearance')

function Section(props: {
  tab: TabId
  title: string
  children: React.ReactNode
}): React.JSX.Element | null {
  if (useContext(OpenTab) !== props.tab) return null
  return (
    <section
      role="tabpanel"
      id={`settings-panel-${props.tab}`}
      aria-labelledby={`settings-tab-${props.tab}`}
      className="px-7 py-6"
    >
      <h3 className="mb-4 text-[17px] font-semibold">{props.title}</h3>
      <div className="flex flex-col gap-3">{props.children}</div>
    </section>
  )
}

function Field(props: {
  label: string
  hint?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium">{props.label}</span>
      {props.children}
      {props.hint && (
        <span className="mt-1 block text-xs leading-snug text-muted">{props.hint}</span>
      )}
    </label>
  )
}

/** Text setting that saves when the field loses focus. */
function TextSetting(props: {
  label: string
  value: string
  placeholder?: string
  hint?: React.ReactNode
  onSave: (value: string) => void
}): React.JSX.Element {
  const [value, setValue] = useState(props.value)
  return (
    <Field label={props.label} hint={props.hint}>
      <input
        className={input}
        value={value}
        placeholder={props.placeholder}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => value.trim() !== props.value && props.onSave(value.trim())}
      />
    </Field>
  )
}

/** A key or token. It can be saved or replaced, never shown again. */
function SecretSetting(props: {
  label: string
  secret: SecretKey
  hint?: React.ReactNode
}): React.JSX.Element {
  const isSet = useApp((s) => s.settings!.secretsSet[props.secret])
  const setSettings = useApp((s) => s.setSettings)
  const setAccounts = useApp((s) => s.setAccounts)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async (next: string): Promise<void> => {
    setSaving(true)
    setError('')
    try {
      setSettings(await window.api.settings.setSecret(props.secret, next))
      setValue('')
    } catch (err) {
      setError(message(err))
      setSettings(await window.api.settings.get())
    } finally {
      setAccounts(await window.api.accounts.status())
      setSaving(false)
    }
  }

  return (
    <Field
      label={props.label}
      hint={error ? <span className="text-bad">{error}</span> : props.hint}
    >
      <span className="flex gap-2">
        <input
          className={input}
          type="password"
          value={value}
          placeholder={isSet ? 'Saved. Paste a new one to replace it' : 'Paste here'}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && value.trim() && void save(value)}
        />
        <button
          className={button}
          disabled={!value.trim() || saving}
          onClick={() => void save(value)}
        >
          Save
        </button>
        {isSet && (
          <button className={button} disabled={saving} onClick={() => void save('')}>
            Remove
          </button>
        )}
      </span>
    </Field>
  )
}

/** Sends a message through the mail server as it is now set up, and says how that went. */
function TestEmail(props: { ready: boolean }): React.JSX.Element {
  const [state, setState] = useState<{
    kind: 'idle' | 'sending' | 'sent' | 'failed'
    text?: string
  }>({ kind: 'idle' })
  const test = async (): Promise<void> => {
    setState({ kind: 'sending' })
    try {
      await window.api.settings.testEmail()
      setState({ kind: 'sent' })
    } catch (err) {
      setState({ kind: 'failed', text: message(err) })
    }
  }
  return (
    <div className="flex items-center gap-3">
      <button
        className={button}
        disabled={!props.ready || state.kind === 'sending'}
        onClick={() => void test()}
      >
        {state.kind === 'sending' ? 'Sending…' : 'Send a test email'}
      </button>
      <span className="selectable min-w-0 text-xs leading-snug" aria-live="polite">
        {state.kind === 'sent' && <span className="text-ok">Sent. Check your inbox.</span>}
        {state.kind === 'failed' && <span className="text-bad">{state.text}</span>}
        {state.kind === 'idle' && !props.ready && (
          <span className="text-muted">Needs the server and an address to send from.</span>
        )}
      </span>
    </div>
  )
}

/** The selected provider's models as a pick list, with the recommended one marked. */
function ModelPicker(props: {
  provider: ProviderId
  value: string
  onPick: (model: string) => void
}): React.JSX.Element {
  const [list, setList] = useState<ModelList | null>(null)
  const [custom, setCustom] = useState('')

  useEffect(() => {
    let current = true
    void window.api.settings.listModels(props.provider).then((l) => current && setList(l))
    return () => {
      current = false
    }
  }, [props.provider])

  // Recommended first; a saved model that is not in the list still shows, so it can be seen and kept.
  const options = list
    ? [
        ...list.models.filter((m) => m.id === list.recommended),
        ...list.models.filter((m) => m.id !== list.recommended),
        ...(props.value && !list.models.some((m) => m.id === props.value)
          ? [{ id: props.value, name: undefined }]
          : [])
      ]
    : []

  const applyCustom = (): void => {
    if (!custom.trim()) return
    props.onPick(custom.trim())
    setCustom('')
  }

  return (
    <div>
      <span id="model-label" className="mb-1 block text-[13px] font-medium">
        Model
      </span>
      {!list ? (
        <p className="py-2 text-[13px] text-muted">Loading models…</p>
      ) : (
        <>
          <div
            role="radiogroup"
            aria-labelledby="model-label"
            className="max-h-56 overflow-y-auto rounded-md border border-line bg-raised"
          >
            {options.length === 0 && (
              <p className="px-3 py-2 text-[13px] text-muted">No models to show.</p>
            )}
            {options.map((m) => {
              const selected = m.id === props.value
              const recommended = m.id === list.recommended
              return (
                <button
                  key={m.id}
                  role="radio"
                  aria-checked={selected}
                  onClick={() => props.onPick(m.id)}
                  className={`flex w-full items-center gap-2.5 border-b border-line px-3 py-1.5 text-left text-[13px] last:border-b-0 focus-visible:outline-offset-[-2px] ${
                    selected
                      ? 'bg-line'
                      : recommended
                        ? 'bg-ok/10 hover:bg-ok/15'
                        : 'hover:bg-line/40'
                  }`}
                >
                  <span
                    className={`grid size-3.5 shrink-0 place-items-center rounded-full border ${
                      selected ? 'border-accent' : 'border-muted'
                    }`}
                  >
                    {selected && <span className="size-1.5 rounded-full bg-accent" />}
                  </span>
                  <span className="selectable min-w-0 flex-1 truncate">
                    {m.id}
                    {m.name && m.name !== m.id && <span className="text-muted"> {m.name}</span>}
                  </span>
                  {recommended && (
                    <span className="shrink-0 rounded-full border border-ok/50 px-2 py-px text-xs font-medium text-ok">
                      Recommended
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {list.note && <p className="mt-1 text-xs leading-snug text-muted">{list.note}</p>}
          <div className="mt-2 flex gap-2">
            <input
              className={input}
              value={custom}
              spellCheck={false}
              aria-label="Another model name"
              placeholder="Or type another model name"
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyCustom()}
            />
            <button className={button} disabled={!custom.trim()} onClick={applyCustom}>
              Use
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function ConnectionRow(props: {
  name: string
  connected: boolean
  identity?: string
  canConnect: boolean
  onConnect: () => Promise<unknown>
  onDisconnect: () => Promise<unknown>
  waiting?: React.ReactNode
}): React.JSX.Element {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setWorking(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(message(err))
    } finally {
      setWorking(false)
    }
  }
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className={`size-2 rounded-full ${props.connected ? 'bg-ok' : 'bg-line'}`} />
        <span className="flex-1 text-[13px]">
          {props.connected
            ? `Connected${props.identity ? ` as ${props.identity}` : ''}`
            : 'Not connected'}
        </span>
        {props.connected ? (
          <button
            className={button}
            disabled={working}
            onClick={() => void run(props.onDisconnect)}
          >
            Disconnect {props.name}
          </button>
        ) : (
          <button
            className={primary}
            disabled={working || !props.canConnect}
            onClick={() => void run(props.onConnect)}
          >
            {working ? 'Waiting for sign-in…' : `Connect ${props.name}`}
          </button>
        )}
      </div>
      {working && props.waiting}
      {error && <p className="mt-2 text-xs text-bad">{error}</p>}
    </div>
  )
}

export default function Settings(): React.JSX.Element {
  const settings = useApp((s) => s.settings!)
  const accounts = useApp((s) => s.accounts)
  const setSettings = useApp((s) => s.setSettings)
  const setAccounts = useApp((s) => s.setAccounts)
  const close = useApp((s) => s.toggleSettings)
  const [deviceCode, setDeviceCode] = useState<DeviceCode | null>(null)
  const [tab, setTab] = useState<TabId>('appearance')

  /** Up and down move through the tabs, as in any tab list. */
  const onTabKey = (e: React.KeyboardEvent): void => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const at = TABS.findIndex((t) => t.id === tab)
    const next = TABS[(at + step + TABS.length) % TABS.length].id
    setTab(next)
    document.getElementById(`settings-tab-${next}`)?.focus()
  }

  const update = async (patch: Partial<SettingsData>): Promise<void> =>
    setSettings(await window.api.settings.update(patch))

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close(false)
    }
    window.addEventListener('keydown', onKey)
    const off = window.api.accounts.onDeviceCode(setDeviceCode)
    return () => {
      window.removeEventListener('keydown', onKey)
      off()
    }
  }, [close])

  const provider = settings.provider
  const providerName = PROVIDERS.find((p) => p.id === provider)?.name ?? provider

  return (
    <div
      className="no-drag fixed inset-0 z-30 grid place-items-center bg-black/40 p-6"
      onMouseDown={(e) => e.target === e.currentTarget && close(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="flex h-[760px] max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
      >
        <header className="flex items-center border-b border-line px-6 py-3">
          <h2 className="flex-1 text-[15px] font-semibold">Settings</h2>
          <button
            className="rounded p-1 text-muted hover:text-ink"
            onClick={() => close(false)}
            aria-label="Close settings"
          >
            <X size={17} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          <nav
            role="tablist"
            aria-label="Settings sections"
            aria-orientation="vertical"
            className="flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line p-3"
            onKeyDown={onTabKey}
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                id={`settings-tab-${t.id}`}
                role="tab"
                aria-selected={tab === t.id}
                aria-controls={`settings-panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13.5px] ${tab === t.id ? 'bg-ink font-semibold text-surface' : 'text-muted hover:bg-tile hover:text-ink'}`}
                onClick={() => setTab(t.id)}
              >
                <t.icon size={15} className="shrink-0" />
                {t.name}
              </button>
            ))}
          </nav>
          <OpenTab.Provider value={tab}>
            <div className="min-w-0 flex-1 overflow-y-auto">
              <Section tab="appearance" title="Appearance">
                <Appearance settings={settings} update={update} />
              </Section>

              <Section tab="model" title="AI model">
                <Field label="Provider">
                  <select
                    className={input}
                    value={provider}
                    onChange={(e) => void update({ provider: e.target.value as ProviderId })}
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <ModelPicker
                  // Reload the list when the provider, its key or the Ollama address changes.
                  key={`${provider}-${provider === 'ollama' ? settings.ollamaBaseUrl : settings.secretsSet[`apiKey.${provider}`]}`}
                  provider={provider}
                  value={settings.models[provider]}
                  onPick={(v) => void update({ models: { ...settings.models, [provider]: v } })}
                />
                {provider === 'ollama' ? (
                  <TextSetting
                    label="Ollama address"
                    value={settings.ollamaBaseUrl}
                    onSave={(v) => void update({ ollamaBaseUrl: v })}
                  />
                ) : (
                  <SecretSetting
                    key={`key-${provider}`}
                    label="API key"
                    secret={`apiKey.${provider}`}
                    hint="Stored encrypted in your macOS keychain. It is only sent to the provider."
                  />
                )}
              </Section>

              <Section tab="updates" title="Updates">
                <Field
                  label="Check for new mail, GitHub activity and upcoming events"
                  hint="New items appear as cards in the Updates tab. Needs Google or GitHub to be connected."
                >
                  <select
                    className={input}
                    value={settings.checkMinutes}
                    onChange={(e) => void update({ checkMinutes: Number(e.target.value) })}
                  >
                    <option value={1}>Every minute</option>
                    <option value={5}>Every 5 minutes</option>
                    <option value={15}>Every 15 minutes</option>
                    <option value={30}>Every 30 minutes</option>
                    <option value={0}>Never</option>
                  </select>
                </Field>
                <label className="flex items-start gap-2.5 text-[13px]">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-[var(--fire)]"
                    checked={settings.aiSummaries}
                    onChange={(e) => void update({ aiSummaries: e.target.checked })}
                  />
                  <span>
                    <span className="font-medium">Summarise new emails with AI</span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted">
                      Sends the text of each new email to your selected AI model and uses some of
                      its quota. When off, cards show Gmail’s own preview.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-[13px]">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-[var(--fire)]"
                    checked={settings.skipNewsletters}
                    onChange={(e) => void update({ skipNewsletters: e.target.checked })}
                  />
                  <span>
                    <span className="font-medium">Skip newsletters</span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted">
                      No cards for mail sent to a list of subscribers: newsletters, digests, mailing
                      lists and most automated notifications. They stay in Gmail untouched.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-[13px]">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-[var(--fire)]"
                    checked={settings.proactive && settings.aiSummaries}
                    disabled={!settings.aiSummaries}
                    onChange={(e) => void update({ proactive: e.target.checked })}
                  />
                  <span>
                    <span className="font-medium">Get a head start on new emails</span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted">
                      When an email is something your assistant can begin on, such as a shopping
                      list to price or a client’s problem to look into, it does the groundwork in a
                      chat of its own and the card tells you when it is ready. It only reads and
                      searches, and may add a shopping list here in the app; nothing is sent or
                      changed outside it. Uses more of your model’s quota, and needs email summaries
                      to be on.
                    </span>
                  </span>
                </label>
                {settings.mutedOrigins.length > 0 && (
                  <div>
                    <span className="mb-1 block text-[13px] font-medium">Muted</span>
                    <span className="mb-2 block text-xs leading-snug text-muted">
                      No update cards are fetched from these. Unmute one to get its cards again.
                    </span>
                    <ul className="flex flex-col gap-1.5">
                      {settings.mutedOrigins.map((m) => (
                        <li key={muteId(m)} className="flex items-center gap-2.5 text-[13px]">
                          <span
                            className="min-w-0 flex-1 truncate"
                            title={m.key.replace(/^\w+:/, '')}
                          >
                            <span className="text-muted">{MUTED_KINDS[m.source]} · </span>
                            {m.name}
                            {m.subject && (
                              <span className="text-muted"> · subject starts “{m.subject}”</span>
                            )}
                          </span>
                          <button
                            className={button}
                            aria-label={
                              m.subject
                                ? `Unmute ${m.name}, subject starts ${m.subject}`
                                : `Unmute ${m.name}`
                            }
                            onClick={() =>
                              void update({
                                mutedOrigins: settings.mutedOrigins.filter(
                                  (x) => muteId(x) !== muteId(m)
                                )
                              })
                            }
                          >
                            Unmute
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Section>

              <Section tab="news" title="News">
                <NewsSettings settings={settings} update={update} />
              </Section>

              <Section tab="google" title="Google: Gmail, Calendar, Drive">
                <TextSetting
                  label="OAuth client ID"
                  value={settings.googleClientId}
                  placeholder="…apps.googleusercontent.com"
                  hint="From a Google Cloud project you own: create an OAuth client of type “Desktop app”. The steps are in docs/setup.md."
                  onSave={(v) => void update({ googleClientId: v })}
                />
                <SecretSetting label="OAuth client secret" secret="google.clientSecret" />
                <ConnectionRow
                  name="Google"
                  connected={accounts?.google.connected ?? false}
                  identity={accounts?.google.email}
                  canConnect={
                    Boolean(settings.googleClientId) && settings.secretsSet['google.clientSecret']
                  }
                  onConnect={async () => setAccounts(await window.api.accounts.connectGoogle())}
                  onDisconnect={async () =>
                    setAccounts(await window.api.accounts.disconnect('google'))
                  }
                  waiting={
                    <p className="mt-2 text-xs text-muted">
                      Finish signing in in your browser, then come back here.
                    </p>
                  }
                />
              </Section>

              <Section tab="github" title="GitHub">
                {!accounts?.github.connected && (
                  <>
                    <SecretSetting
                      label="Personal access token"
                      secret="github.token"
                      hint="The quickest way: a token with access to your repositories, issues and pull requests."
                    />
                    <TextSetting
                      label="Or sign in with an OAuth app: client ID"
                      value={settings.githubClientId}
                      hint="A GitHub OAuth app with device flow enabled. Not needed if you pasted a token."
                      onSave={(v) => void update({ githubClientId: v })}
                    />
                  </>
                )}
                <ConnectionRow
                  name="GitHub"
                  connected={accounts?.github.connected ?? false}
                  identity={accounts?.github.login}
                  canConnect={Boolean(settings.githubClientId)}
                  onConnect={async () => {
                    setDeviceCode(null)
                    setAccounts(await window.api.accounts.connectGithub())
                    setSettings(await window.api.settings.get())
                  }}
                  onDisconnect={async () => {
                    setAccounts(await window.api.accounts.disconnect('github'))
                    setSettings(await window.api.settings.get())
                  }}
                  waiting={
                    deviceCode && (
                      <p className="mt-2 text-[13px]">
                        Enter the code{' '}
                        <strong className="selectable rounded bg-line px-1.5 py-0.5 tracking-wider">
                          {deviceCode.userCode}
                        </strong>{' '}
                        at{' '}
                        <button
                          className="text-accent hover:underline"
                          onClick={() => void window.api.openExternal(deviceCode.verificationUri)}
                        >
                          {deviceCode.verificationUri.replace('https://', '')}
                        </button>
                      </p>
                    )
                  }
                />
              </Section>

              <Section tab="web" title="Web search">
                <p className="text-[13px] leading-snug" aria-live="polite">
                  {
                    {
                      tavily: 'On. Your assistant searches the web with Tavily.',
                      provider: `On. Your assistant searches the web with ${providerName}’s own search, using your ${providerName} key. Each search is an extra request to your model.`,
                      off: `Off. ${providerName} has no web search of its own${settings.provider === 'deepseek' || settings.provider === 'ollama' ? '' : ' until its API key is added'}. Add a Tavily key below, or choose Anthropic, OpenAI or Google as the provider.`
                    }[webSearchVia(settings) ?? 'off']
                  }
                </p>
                <SecretSetting
                  label="Tavily API key (optional)"
                  secret="tavily"
                  hint="When set, searches go to Tavily instead. Needed for DeepSeek and Ollama. Get a key at tavily.com."
                />
              </Section>

              <Section tab="chrome" title="Save from Chrome">
                <ExtensionSettings />
              </Section>

              <Section tab="email" title="Email reminders">
                <p className="text-[13px] leading-snug text-muted">
                  Reminders you ask to get by email are sent through your own mail server (SMTP).
                  Your email provider lists these details under “SMTP” or “outgoing mail”; Gmail and
                  iCloud need an app password.
                </p>
                <div className="grid grid-cols-[1fr_6rem] gap-3">
                  <TextSetting
                    label="Server"
                    value={settings.smtpHost}
                    placeholder="smtp.example.com"
                    onSave={(v) => void update({ smtpHost: v })}
                  />
                  <TextSetting
                    label="Port"
                    value={String(settings.smtpPort)}
                    onSave={(v) => void update({ smtpPort: Number(v) })}
                  />
                </div>
                <p className="-mt-1 text-xs leading-snug text-muted">
                  Port 465 connects with TLS; any other port, usually 587, must upgrade to an
                  encrypted connection (STARTTLS) before anything is sent.
                </p>
                <TextSetting
                  label="Username"
                  value={settings.smtpUser}
                  placeholder="you@example.com"
                  hint="Usually your email address. Leave empty for a server that needs no sign-in."
                  onSave={(v) => void update({ smtpUser: v })}
                />
                <SecretSetting
                  label="Password"
                  secret="smtp.password"
                  hint="Stored encrypted in your macOS keychain. It is only sent to your mail server."
                />
                <TextSetting
                  label="Send from"
                  value={settings.smtpFrom}
                  placeholder={settings.smtpUser || 'you@example.com'}
                  hint="Leave empty to send from the username."
                  onSave={(v) => void update({ smtpFrom: v })}
                />
                <TextSetting
                  label="Send reminders to"
                  value={settings.reminderEmail}
                  placeholder={settings.smtpFrom || settings.smtpUser || 'you@example.com'}
                  hint="Leave empty to send them to the address they are sent from."
                  onSave={(v) => void update({ reminderEmail: v })}
                />
                <TestEmail ready={settings.emailReady} />
              </Section>

              <Section tab="social" title="X and Instagram">
                <p className="text-[13px] leading-snug text-muted">
                  Posts are written as draft cards in the chat for you to copy. Posting directly
                  from the app is planned but not built yet.
                </p>
              </Section>
            </div>
          </OpenTab.Provider>
        </div>
      </div>
    </div>
  )
}
