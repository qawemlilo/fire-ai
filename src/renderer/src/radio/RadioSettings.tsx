import { useState } from 'react'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type {
  RadioLibrary,
  RadioState,
  RadioStation,
  RadioStreamCheck
} from '../../../shared/types'
import { ago } from '../glance'
import { SKINS, findSkin } from './skins'
import { StationIcon } from './skins/parts'
import { countryName, radio } from './store'

// The radio's settings, shown in place of the station list: the libraries the station list is
// drawn from, which the user adds by address and updates; the user's own stations and the
// address each one's sound comes from; and how the player looks and behaves.

const input =
  'selectable h-9 w-full min-w-0 rounded-[10px] bg-tile px-3 text-[13.5px] text-ink outline-none placeholder:text-muted focus-visible:outline-2'
const iconButton = 'shrink-0 rounded-full p-2 text-muted hover:bg-tile hover:text-ink'

/** Electron puts its own words before the main process's message; the last sentence is ours. */
const reason = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).split('Error: ').pop() ?? ''

/** What the last save found when it asked the new address for sound. */
type Checked = { id: string; check: RadioStreamCheck }

/** The form for one station: a new one of the user's own, or a kept one being changed. */
function StationForm(props: {
  station?: RadioStation
  onSaved(saved: RadioStation, urlChanged: boolean): void
  onCancel(): void
}): React.JSX.Element {
  const { station } = props
  const [name, setName] = useState(station?.name ?? '')
  const [url, setUrl] = useState(station?.url ?? '')
  const [homepage, setHomepage] = useState(station?.homepage ?? '')
  const [favicon, setFavicon] = useState(station?.favicon ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const details = { name, url, homepage, favicon }
      const saved = station
        ? await window.api.radio.editStation(station.id, details)
        : await window.api.radio.addStation(details)
      props.onSaved(saved, saved.url !== station?.url)
    } catch (err) {
      setError(reason(err))
      setBusy(false)
    }
  }

  const row = 'flex flex-col gap-1 text-[12.5px] text-muted'
  return (
    <form className="flex flex-col gap-2.5 rounded-[14px] bg-tile/60 p-3" onSubmit={save}>
      <label className={row}>
        Name
        <input
          className={input}
          value={name}
          required
          maxLength={120}
          autoFocus
          placeholder="Station name"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className={row}>
        Stream address
        <input
          className={input}
          type="url"
          value={url}
          required
          placeholder="https://example.com/stream.mp3"
          onChange={(e) => setUrl(e.target.value)}
        />
        <span className="text-[12px] leading-snug">
          The address of the sound itself, or of a .m3u or .pls playlist that names it. Not the
          station’s web page.
        </span>
      </label>
      <label className={row}>
        Website (optional)
        <input
          className={input}
          type="url"
          value={homepage}
          placeholder="https://"
          onChange={(e) => setHomepage(e.target.value)}
        />
      </label>
      <label className={row}>
        Logo address (optional)
        <input
          className={input}
          type="url"
          value={favicon}
          placeholder="https://"
          onChange={(e) => setFavicon(e.target.value)}
        />
      </label>
      {error && (
        <p className="text-[13px] leading-snug text-bad" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="pill py-1.5 text-[13px]" onClick={props.onCancel}>
          Cancel
        </button>
        <button type="submit" className="pill pill-dark py-1.5 text-[13px]" disabled={busy}>
          {busy ? 'Saving…' : station ? 'Save' : 'Add station'}
        </button>
      </div>
    </form>
  )
}

/** The form that adds a library: its address, and optionally a name and a country. */
function LibraryForm(props: { onDone(): void }): React.JSX.Element {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [country, setCountry] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const add = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await window.api.radio.addLibrary({ url, name, country })
      props.onDone()
    } catch (err) {
      setError(reason(err))
      setBusy(false)
    }
  }

  const row = 'flex flex-col gap-1 text-[12.5px] text-muted'
  return (
    <form className="flex flex-col gap-2.5 rounded-[14px] bg-tile/60 p-3" onSubmit={add}>
      <label className={row}>
        Address
        <input
          className={input}
          type="url"
          value={url}
          required
          autoFocus
          placeholder="https://www.radiofeeds.co.uk/query.asp?genre=Hip+Hop"
          onChange={(e) => setUrl(e.target.value)}
        />
        <span className="text-[12px] leading-snug">
          A page that lists stations with links to their streams, a playlist (.m3u or .pls) or a
          list of stations as JSON.
        </span>
      </label>
      <div className="flex gap-2.5">
        <label className={`${row} min-w-0 flex-1`}>
          Name (optional)
          <input
            className={input}
            value={name}
            maxLength={80}
            placeholder="The page’s own title"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className={`${row} w-28 shrink-0`}>
          Country code
          <input
            className={input}
            value={country}
            maxLength={2}
            placeholder="GB"
            title="Two letters, such as GB. Its stations then show for that country only. Leave empty for stations from anywhere."
            onChange={(e) => setCountry(e.target.value.toUpperCase())}
          />
        </label>
      </div>
      {error && (
        <p className="text-[13px] leading-snug text-bad" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="pill py-1.5 text-[13px]" onClick={props.onDone}>
          Cancel
        </button>
        <button type="submit" className="pill pill-dark py-1.5 text-[13px]" disabled={busy}>
          {busy ? 'Reading the stations…' : 'Add library'}
        </button>
      </div>
    </form>
  )
}

/** The libraries the station list is drawn from: the directory, and the ones the user added. */
function Libraries({ libraries }: { libraries: RadioLibrary[] }): React.JSX.Element {
  const [adding, setAdding] = useState(false)
  /** Ids of the libraries being read again; `all` while every one is. */
  const [busy, setBusy] = useState<string[]>([])
  const during = (id: string, job: Promise<unknown>): void => {
    setBusy((now) => [...now, id])
    void job.catch(() => {}).then(() => setBusy((now) => now.filter((b) => b !== id)))
  }
  const facts = (l: RadioLibrary): string =>
    [
      `${l.count.toLocaleString()} station${l.count === 1 ? '' : 's'}`,
      l.country ? countryName(l.country) : 'Any country',
      l.updatedAt ? `updated ${ago(l.updatedAt)}` : 'not read yet'
    ].join(' · ')

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end justify-end gap-2">
        <div className="min-w-56 flex-1">
          <h3 className="text-[13.5px] font-medium">Station libraries</h3>
          <p className="mt-0.5 text-[12.5px] leading-snug text-muted">
            Where the station list comes from. Add a library by its address and its stations join
            the list; update one to read it again. You can also ask in the chat.
          </p>
        </div>
        <button
          className="pill shrink-0 py-1.5 text-[13px]"
          disabled={busy.length > 0 || !libraries.some((l) => l.enabled)}
          onClick={() => during('all', window.api.radio.refreshLibraries())}
        >
          <RefreshCw size={14} className={busy.includes('all') ? 'animate-spin' : ''} aria-hidden />
          Update all
        </button>
        {!adding && (
          <button className="pill shrink-0 py-1.5 text-[13px]" onClick={() => setAdding(true)}>
            <Plus size={15} aria-hidden />
            Add a library
          </button>
        )}
      </div>

      {adding && <LibraryForm onDone={() => setAdding(false)} />}

      <ul className="flex flex-col gap-0.5">
        <li className="flex items-center gap-3 px-2 py-1.5">
          <input type="checkbox" className="size-4 accent-[var(--fire)]" checked disabled />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-medium">Radio Browser</span>
            <span className="block truncate text-[12.5px] text-muted">
              radio-browser.info, the worldwide directory. Always on and always current.
            </span>
          </span>
        </li>
        {libraries.map((l) => {
          const reading = busy.includes(l.id) || busy.includes('all')
          return (
            <li key={l.id} className="rounded-[14px] hover:bg-tile/60">
              <div className="flex items-center gap-1 py-1.5 pr-1 pl-2">
                <input
                  type="checkbox"
                  className="mr-2 size-4 shrink-0 accent-[var(--fire)]"
                  checked={l.enabled}
                  aria-label={`Use ${l.name}`}
                  title={l.enabled ? 'Switch off: leave its stations out' : 'Switch on'}
                  onChange={(e) =>
                    void window.api.radio.editLibrary(l.id, { enabled: e.target.checked })
                  }
                />
                <span className={`min-w-0 flex-1 ${l.enabled ? '' : 'opacity-55'}`}>
                  <span className="block truncate text-[14.5px] font-medium">{l.name}</span>
                  <span className="block truncate text-[12.5px] text-muted" title={l.url}>
                    {l.url}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted">{facts(l)}</span>
                </span>
                <button
                  className={iconButton}
                  disabled={reading}
                  aria-label={`Update ${l.name}`}
                  title="Update: read its stations again"
                  onClick={() => during(l.id, window.api.radio.refreshLibrary(l.id))}
                >
                  <RefreshCw size={15} className={reading ? 'animate-spin' : ''} />
                </button>
                <button
                  className={iconButton}
                  aria-label={`Remove ${l.name}`}
                  title="Remove this library. Stations you kept from it stay."
                  onClick={() => void window.api.radio.removeLibrary(l.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              {l.error && (
                <p className="px-2 pb-2 text-[12.5px] leading-snug text-bad" role="status">
                  Could not be updated, so its earlier stations are still used. {l.error}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default function RadioSettings(props: {
  state: RadioState
  /** Whether this is the player's own window, which is the only one that can stay on top. */
  windowed: boolean
  onClose(): void
}): React.JSX.Element {
  const { state } = props
  /** The id of the station being changed, `new` while one is being added, or nothing. */
  const [editing, setEditing] = useState<string | null>(null)
  const [checked, setChecked] = useState<Checked | null>(null)

  const saved = (station: RadioStation, urlChanged: boolean): void => {
    setEditing(null)
    setChecked(null)
    if (!urlChanged) return
    // Saved either way; this only says whether the address answers with sound.
    void window.api.radio
      .checkStream(station.url)
      .then((check) => setChecked({ id: station.id, check }))
  }

  return (
    <section
      className="card flex min-h-0 min-w-0 flex-1 flex-col p-3 @3xl:order-1"
      aria-label="Radio settings"
    >
      <div className="flex items-center gap-2 px-1">
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">Radio settings</h2>
        <button className="pill py-1.5 text-[13px]" onClick={props.onClose}>
          Done
        </button>
      </div>

      <div className="mt-3 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-1 pb-1">
        <Libraries libraries={state.libraries} />

        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-[13.5px] font-medium">Your stations</h3>
              <p className="mt-0.5 text-[12.5px] leading-snug text-muted">
                The stations you keep and where each one’s sound comes from. Change an address when
                a station moves its stream, or add a station of your own by its address. You can
                also ask in the chat.
              </p>
            </div>
            {editing !== 'new' && (
              <button
                className="pill shrink-0 py-1.5 text-[13px]"
                onClick={() => setEditing('new')}
              >
                <Plus size={15} aria-hidden />
                Add a station
              </button>
            )}
          </div>

          {editing === 'new' && <StationForm onSaved={saved} onCancel={() => setEditing(null)} />}

          {state.favourites.length === 0 && editing !== 'new' ? (
            <p className="py-3 text-[13.5px] leading-snug text-muted">
              No stations yet. Star one in the station list, or add one here.
            </p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {state.favourites.map((s) =>
                editing === s.id ? (
                  <li key={s.id}>
                    <StationForm station={s} onSaved={saved} onCancel={() => setEditing(null)} />
                  </li>
                ) : (
                  <li key={s.id} className="rounded-[14px] hover:bg-tile/60">
                    <div className="flex items-center gap-1 pr-1">
                      <button
                        className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left"
                        title={`Play ${s.name}`}
                        onClick={() => radio.play(s, state.favourites)}
                      >
                        <StationIcon
                          station={s}
                          className="size-9 rounded-[9px] bg-tile text-[15px]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14.5px] font-medium">{s.name}</span>
                          <span className="block truncate text-[12.5px] text-muted">{s.url}</span>
                        </span>
                      </button>
                      <button
                        className={iconButton}
                        aria-label={`Change ${s.name}`}
                        title="Change the name or the stream address"
                        onClick={() => setEditing(s.id)}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        className={iconButton}
                        aria-label={`Remove ${s.name}`}
                        title="Remove from your stations"
                        onClick={() => void window.api.radio.removeStation(s.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    {checked?.id === s.id && (
                      <p
                        className={`px-2 pb-2 text-[12.5px] leading-snug ${checked.check.ok ? 'text-ok' : 'text-bad'}`}
                        role="status"
                      >
                        {checked.check.ok
                          ? 'Saved. The address answers with sound.'
                          : `Saved, but the address did not check out. ${checked.check.reason}`}
                      </p>
                    )}
                  </li>
                )
              )}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          <h3 className="text-[13.5px] font-medium">Player</h3>
          <label className="flex items-center gap-3 text-[13.5px]">
            <span className="min-w-0 flex-1">Skin</span>
            <select
              className="h-9 shrink-0 rounded-[10px] bg-tile px-3 text-[13.5px] text-ink outline-none focus-visible:outline-2"
              value={findSkin(state.skin).id}
              onChange={(e) => radio.setSkin(e.target.value)}
            >
              {SKINS.map((skin) => (
                <option key={skin.id} value={skin.id}>
                  {skin.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2.5 text-[13.5px]">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--fire)]"
              checked={state.onTop}
              onChange={(e) => void window.api.radio.update({ onTop: e.target.checked })}
            />
            <span>
              Keep the radio’s own window above other windows
              {!props.windowed && (
                <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">
                  For when the radio is moved to a window of its own.
                </span>
              )}
            </span>
          </label>
          <div className="flex items-center gap-3 text-[13.5px]">
            <span className="min-w-0 flex-1">
              Recent stations
              <span className="mt-0.5 block text-[12.5px] text-muted">
                {state.recent.length === 0
                  ? 'None remembered.'
                  : `${state.recent.length} remembered.`}
              </span>
            </span>
            <button
              className="pill shrink-0 py-1.5 text-[13px]"
              disabled={state.recent.length === 0}
              onClick={() => void window.api.radio.clearRecent()}
            >
              Clear
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
