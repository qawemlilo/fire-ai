import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronRight,
  Download,
  Folder,
  FolderInput,
  FolderPlus,
  Globe,
  Newspaper,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X
} from 'lucide-react'
import type { Bookmark, ChromeProfile } from '../../../shared/types'
import { DROP_RING, dragSource, useFolderDrop } from '../bookmarkDrag'
import { useApp } from '../store'
import NewFolderForm from './NewFolderForm'

// Every bookmark, opened from the Bookmarks card in the left column. Like the story reader it is
// a panel over the updates and chat column. Bookmarks sit in folders that nest, as in a browser:
// they can be searched, added, renamed, moved and removed here, and Chrome's can be copied in.
// A row moves to another folder from the list of folders on it, or by dragging it onto a
// folder, or onto a folder in the path above the list.

const iconButton = 'rounded-full p-2 text-muted hover:bg-line hover:text-ink'
const field =
  'min-w-0 rounded-full bg-tile px-4 py-2 text-[14.5px] outline-none placeholder:text-muted focus:bg-bubble'

/** Rows drawn at once; a folder or search with more says so. */
const MAX_ROWS = 300

const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** The message of a failed call to the main process, without Electron's prefix. */
const reason = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

/** The folders a bookmark is inside, outermost first. */
function trail(b: Bookmark | undefined, byId: Map<string, Bookmark>): Bookmark[] {
  const folders: Bookmark[] = []
  for (
    let at = b;
    at && folders.length < 50;
    at = at.parentId ? byId.get(at.parentId) : undefined
  ) {
    folders.unshift(at)
  }
  return folders
}

/** A folder's id with the ids of everything inside it. */
function within(id: string, all: Bookmark[]): Set<string> {
  const ids = new Set([id])
  // Bookmarks are not ordered parent first, so sweep until nothing more is found.
  for (let grew = true; grew;) {
    grew = false
    for (const b of all) {
      if (b.parentId && ids.has(b.parentId) && !ids.has(b.id)) {
        ids.add(b.id)
        grew = true
      }
    }
  }
  return ids
}

/** A folder something can be moved into, named by its whole path. */
interface Place {
  id: string
  path: string
}

/** Every folder, in the order of their paths. */
const allPlaces = (all: Bookmark[], byId: Map<string, Bookmark>): Place[] =>
  all
    .filter((f) => f.kind === 'folder')
    .map((f) => ({
      id: f.id,
      path: trail(f, byId)
        .map((x) => x.title)
        .join(' / ')
    }))
    .sort((a, z) => a.path.localeCompare(z.path))

/** The folders one bookmark may go into: a folder can go anywhere but inside itself. */
function placesFor(b: Bookmark, places: Place[]): Place[] {
  if (b.kind !== 'folder') return places
  const inside = within(b.id, useApp.getState().bookmarks)
  return places.filter((p) => !inside.has(p.id))
}

type ImportState =
  | { step: 'idle' }
  | { step: 'working' }
  | { step: 'choose'; profiles: ChromeProfile[] }
  | { step: 'done'; text: string }
  | { step: 'failed'; text: string }

/** Copying bookmarks in from Chrome: finds its profiles, asks which if there are several. */
function useChromeImport(): {
  state: ImportState
  start: () => void
  pick: (...profiles: ChromeProfile[]) => void
  dismiss: () => void
} {
  const [state, setState] = useState<ImportState>({ step: 'idle' })

  /** Brings in one profile, or several one after another. */
  const pick = (...profiles: ChromeProfile[]): void => {
    setState({ step: 'working' })
    const total = { added: 0, folders: 0, skipped: 0 }
    profiles
      .reduce(
        (before, profile) =>
          before
            .then(() => window.api.bookmarks.importChrome(profile.id))
            .then((r) => {
              total.added += r.added
              total.folders += r.folders
              total.skipped += r.skipped
            }),
        Promise.resolve()
      )
      .then(() => {
        const brought =
          total.added === 0
            ? 'Everything in Chrome is already here.'
            : `Imported ${count(total.added, 'bookmark')}${total.folders > 0 ? ` and ${count(total.folders, 'folder')}` : ''} from Chrome.`
        const left =
          total.added > 0 && total.skipped > 0
            ? ` ${total.skipped} left out: already here, or not web pages.`
            : ''
        setState({ step: 'done', text: brought + left })
      })
      .catch((err) => setState({ step: 'failed', text: reason(err) }))
  }

  const start = (): void => {
    setState({ step: 'working' })
    window.api.bookmarks
      .chromeProfiles()
      .then((profiles) => {
        if (profiles.length === 0) {
          setState({ step: 'failed', text: 'No Chrome bookmarks were found on this computer.' })
        } else if (profiles.length === 1) pick(profiles[0])
        else setState({ step: 'choose', profiles })
      })
      .catch((err) => setState({ step: 'failed', text: reason(err) }))
  }

  return { state, start, pick, dismiss: () => setState({ step: 'idle' }) }
}

function ImportStatus(props: {
  state: ImportState
  pick: (...profiles: ChromeProfile[]) => void
  dismiss: () => void
}): React.JSX.Element | null {
  const { state } = props
  if (state.step === 'idle') return null
  return (
    <div
      role="status"
      className="mb-4 flex items-start gap-3 rounded-[var(--radius-tile)] bg-tile px-4 py-3 text-[14.5px]"
    >
      <div className="min-w-0 flex-1">
        {state.step === 'working' && (
          <span className="text-muted">Reading Chrome’s bookmarks…</span>
        )}
        {state.step === 'done' && state.text}
        {state.step === 'failed' && <span className="text-bad">{state.text}</span>}
        {state.step === 'choose' && (
          <>
            <p>Chrome has several profiles. Which one’s bookmarks?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="pill pill-dark" onClick={() => props.pick(...state.profiles)}>
                All of them
              </button>
              {state.profiles.map((p) => (
                <button key={p.id} className="pill" onClick={() => props.pick(p)}>
                  {p.name}
                  <span className="text-muted">{p.count}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {state.step !== 'working' && (
        <button
          className="shrink-0 rounded-full p-1 text-muted hover:text-ink"
          aria-label="Dismiss"
          onClick={props.dismiss}
        >
          <X size={15} />
        </button>
      )}
    </div>
  )
}

/** Renaming, re-addressing and moving one bookmark or folder. */
function EditRow(props: {
  bookmark: Bookmark
  places: Place[]
  onDone: () => void
}): React.JSX.Element {
  const { bookmark: b } = props
  const [title, setTitle] = useState(b.title)
  const [url, setUrl] = useState(b.url ?? '')
  const [parent, setParent] = useState(b.parentId ?? '')
  const [error, setError] = useState('')

  const places = placesFor(b, props.places)

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    try {
      await window.api.bookmarks.update(b.id, {
        title,
        ...(b.kind === 'link' ? { url } : {}),
        ...(parent !== (b.parentId ?? '') ? { parentId: parent || null } : {})
      })
      props.onDone()
    } catch (err) {
      setError(reason(err))
    }
  }

  return (
    <li className="rounded-[var(--radius-tile)] bg-tile p-3">
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => void save(e)}
        onKeyDown={(e) => {
          // Escape here puts the form away, not the whole panel.
          if (e.key === 'Escape') {
            e.stopPropagation()
            e.nativeEvent.stopImmediatePropagation()
            props.onDone()
          }
        }}
      >
        <input
          value={title}
          autoFocus
          required
          maxLength={300}
          aria-label="Name"
          placeholder="Name"
          className={`${field} bg-surface`}
          onChange={(e) => setTitle(e.target.value)}
        />
        {b.kind === 'link' && (
          <input
            value={url}
            required
            aria-label="Address"
            placeholder="Address"
            className={`${field} bg-surface`}
            onChange={(e) => setUrl(e.target.value)}
          />
        )}
        <label className="flex items-center gap-2 pl-4 text-[13.5px] text-muted">
          Folder
          <select
            value={parent}
            className="min-w-0 flex-1 rounded-full bg-surface px-3 py-2 text-[14px] text-ink outline-none"
            onChange={(e) => setParent(e.target.value)}
          >
            <option value="">Bookmarks (top level)</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.path}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="pl-4 text-[13.5px] text-bad">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button type="submit" className="pill pill-dark">
            <Check size={15} className="shrink-0" />
            Save
          </button>
          <button type="button" className="pill" onClick={props.onDone}>
            Cancel
          </button>
        </div>
      </form>
    </li>
  )
}

function Row(props: {
  bookmark: Bookmark
  /** What the folder holds, or where a search result is filed. */
  note: string
  places: Place[]
  onEdit: () => void
}): React.JSX.Element {
  const { bookmark: b } = props
  const openFolder = useApp((s) => s.openBookmarks)
  const visit = useApp((s) => s.visitBookmark)
  const folder = b.kind === 'folder'
  const { over, drop } = useFolderDrop(folder ? b.id : undefined)

  const move = (to: string): void => {
    if (to === (b.parentId ?? '')) return
    window.api.bookmarks
      .update(b.id, { parentId: to || null })
      .catch((err: unknown) => window.alert(reason(err)))
  }

  const remove = (): void => {
    const all = useApp.getState().bookmarks
    const held = folder ? within(b.id, all).size - 1 : 0
    if (
      held > 0 &&
      !window.confirm(`Delete the folder "${b.title}" and the ${count(held, 'bookmark')} in it?`)
    ) {
      return
    }
    void window.api.bookmarks.remove(b.id)
  }

  return (
    <li
      className={`group flex items-center gap-1 rounded-[var(--radius-tile)] bg-tile pr-2 hover:bg-bubble ${over ? DROP_RING : ''}`}
      {...dragSource(b)}
      {...drop}
    >
      <button
        className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left"
        title={folder ? 'Open this folder' : b.story ? 'Read the story' : b.url}
        onClick={() => (folder ? openFolder(b.id) : visit(b))}
      >
        <span className="shrink-0 text-muted">
          {folder ? <Folder size={17} /> : b.story ? <Newspaper size={17} /> : <Globe size={17} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-snug">{b.title}</span>
          <span className="block truncate text-[13px] text-muted">{props.note}</span>
        </span>
        {folder && <ChevronRight size={16} className="shrink-0 text-muted" />}
      </button>
      {/* The icon is what shows; the list over it is the system's own menu of folders. */}
      <label
        className="relative shrink-0 rounded-full p-1.5 text-muted opacity-0 group-hover:opacity-100 focus-within:opacity-100 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-(--accent) hover:text-ink"
        title="Move to a folder"
      >
        <FolderInput size={14} />
        <select
          aria-label={`Move to a folder: ${b.title}`}
          value={b.parentId ?? ''}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          onChange={(e) => move(e.target.value)}
        >
          <option value="">Bookmarks (top level)</option>
          {placesFor(b, props.places).map((p) => (
            <option key={p.id} value={p.id}>
              {p.path}
            </option>
          ))}
        </select>
      </label>
      <button
        className="shrink-0 rounded-full p-1.5 text-muted opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
        aria-label={`Edit: ${b.title}`}
        title="Rename or move"
        onClick={props.onEdit}
      >
        <Pencil size={14} />
      </button>
      <button
        className="shrink-0 rounded-full p-1.5 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
        aria-label={`Delete: ${b.title}`}
        title="Delete"
        onClick={remove}
      >
        <Trash2 size={14} />
      </button>
    </li>
  )
}

/** Saving a page by its address in the folder being shown. */
function AddForms({ folderId }: { folderId?: string }): React.JSX.Element {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')

  const add = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    try {
      await window.api.bookmarks.add({ url, title, parentId: folderId })
      setUrl('')
      setTitle('')
      setError('')
    } catch (err) {
      setError(reason(err))
    }
  }

  return (
    <div className="mt-5 border-t border-line pt-4">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => void add(e)}>
        <input
          value={url}
          aria-label="Address of a page to bookmark"
          placeholder="Address, e.g. example.com"
          className={`${field} flex-[2_1_200px]`}
          onChange={(e) => {
            setUrl(e.target.value)
            setError('')
          }}
        />
        <input
          value={title}
          maxLength={300}
          aria-label="Name for the bookmark"
          placeholder="Name (optional)"
          className={`${field} flex-[1_1_140px]`}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" className="pill pill-dark shrink-0" disabled={!url.trim()}>
          <Plus size={15} className="shrink-0" />
          Add
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[13.5px] text-bad">
          {error}
        </p>
      )}
    </div>
  )
}

/** One step of the path above the list. A bookmark dropped on it moves to that folder. */
function Crumb(props: {
  /** The folder it stands for; none is the top level. */
  folder?: Bookmark
  current: boolean
}): React.JSX.Element {
  const openFolder = useApp((s) => s.openBookmarks)
  const { over, drop } = useFolderDrop(props.folder?.id ?? null)
  return (
    <button
      className={`truncate rounded-full px-1.5 ${props.current ? 'font-semibold' : 'text-muted hover:text-ink'} ${over ? DROP_RING : ''}`}
      aria-current={props.current ? 'page' : undefined}
      onClick={() => openFolder(props.folder?.id)}
      {...drop}
    >
      {props.folder?.title ?? 'Bookmarks'}
    </button>
  )
}

function Panel({ folderId }: { folderId?: string }): React.JSX.Element {
  const close = useApp((s) => s.closeBookmarks)
  const all = useApp((s) => s.bookmarks)
  const chrome = useChromeImport()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [closing, setClosing] = useState(false)
  // True once the panel has finished sliding in and fully covers what is under it.
  const [settled, setSettled] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panel.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      // Escape in a box being typed in belongs to that box.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
      setClosing(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const byId = useMemo(() => new Map(all.map((b) => [b.id, b])), [all])
  const places = useMemo(() => allPlaces(all, byId), [all, byId])
  // How many things each folder holds directly.
  const sizes = useMemo(() => {
    const held = new Map<string, number>()
    for (const b of all) if (b.parentId) held.set(b.parentId, (held.get(b.parentId) ?? 0) + 1)
    return held
  }, [all])

  // A folder deleted while open leaves the top level showing.
  const folder = folderId ? byId.get(folderId) : undefined
  const crumbs = trail(folder, byId)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const searching = words.length > 0

  const found = searching
    ? all.filter((b) => {
        const text = `${b.title} ${b.url ?? ''} ${b.source ?? ''}`.toLowerCase()
        return words.every((w) => text.includes(w))
      })
    : all
        .filter((b) => (b.parentId ?? undefined) === folder?.id)
        // Folders first, each kind in its saved order.
        .sort((a, z) => Number(z.kind === 'folder') - Number(a.kind === 'folder'))
  const rows = found.slice(0, MAX_ROWS)

  const note = (b: Bookmark): string => {
    const where = searching
      ? trail(b.parentId ? byId.get(b.parentId) : undefined, byId)
          .map((f) => f.title)
          .join(' / ')
      : ''
    const what =
      b.kind === 'folder'
        ? count(sizes.get(b.id) ?? 0, 'item')
        : [b.source, host(b.url ?? '')].filter(Boolean).join(' · ')
    return [what, where && `in ${where}`].filter(Boolean).join(' · ')
  }

  const links = all.filter((b) => b.kind === 'link').length

  return (
    // Starts below the header so the tabs and window buttons stay in reach.
    <div className="no-drag absolute inset-x-0 top-14 bottom-0 z-[5] overflow-hidden px-3 pb-3">
      <div
        ref={panel}
        role="dialog"
        aria-label="Bookmarks"
        tabIndex={-1}
        data-closing={closing || undefined}
        data-reader-settled={(settled && !closing) || undefined}
        className="reader flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card outline-none"
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return
          if (closing) close()
          else setSettled(true)
        }}
      >
        <header className="flex shrink-0 items-center gap-2 py-2.5 pr-3 pl-8">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13.5px] font-medium text-muted">
            <Star size={15} className="shrink-0" />
            Bookmarks
            {links > 0 && <span className="font-normal">· {links}</span>}
          </span>
          <button
            className="pill shrink-0"
            title={`Make a folder in ${folder?.title ?? 'Bookmarks'}`}
            aria-pressed={naming}
            onClick={() => {
              // The new folder goes in the folder on show, so leave any search first.
              setQuery('')
              setNaming(true)
            }}
          >
            <FolderPlus size={15} className="shrink-0" />
            New folder
          </button>
          <button
            className="pill shrink-0"
            title="Copy your bookmarks in from Google Chrome; Chrome’s own are left as they are"
            disabled={chrome.state.step === 'working'}
            onClick={chrome.start}
          >
            <Download size={15} className="shrink-0" />
            Import from Chrome
          </button>
          <button
            className={iconButton}
            aria-label="Close the bookmarks"
            title="Close (Esc)"
            onClick={() => setClosing(true)}
          >
            <X size={18} />
          </button>
        </header>

        <div className="reader-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[68ch] px-8 pt-2 pb-14">
            <ImportStatus state={chrome.state} pick={chrome.pick} dismiss={chrome.dismiss} />

            <label className="flex items-center gap-2.5 rounded-full bg-tile px-4 py-2.5 focus-within:bg-bubble">
              <Search size={16} className="shrink-0 text-muted" />
              <input
                type="search"
                value={query}
                aria-label="Search bookmarks"
                placeholder="Search bookmarks"
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Escape clears a search before it closes the panel.
                  if (e.key === 'Escape' && query) setQuery('')
                  else if (e.key === 'Escape') setClosing(true)
                }}
              />
            </label>

            {searching ? (
              <p className="mt-5 mb-2 text-[13.5px] text-muted">
                {found.length === 0
                  ? 'Nothing matches.'
                  : found.length === 1
                    ? '1 match'
                    : `${found.length} matches`}
              </p>
            ) : (
              <nav
                aria-label="Folder"
                className="mt-5 mb-2 -ml-1.5 flex flex-wrap items-center gap-1 text-[15px]"
              >
                <Crumb current={crumbs.length === 0} />
                {crumbs.map((f, n) => (
                  <span key={f.id} className="flex min-w-0 items-center gap-1">
                    <ChevronRight size={14} className="shrink-0 text-muted" />
                    <Crumb folder={f} current={n === crumbs.length - 1} />
                  </span>
                ))}
              </nav>
            )}

            {naming && !searching && (
              <NewFolderForm
                key={folder?.id ?? ''}
                parentId={folder?.id}
                className="mb-3"
                onDone={() => setNaming(false)}
              />
            )}
            {!searching && rows.length === 0 && (
              <p className="py-3 text-[15px] text-muted">
                {all.length === 0
                  ? 'No bookmarks yet. Star a news story to keep it, add a page below, or import your bookmarks from Chrome.'
                  : 'This folder is empty.'}
              </p>
            )}
            <ul className="flex flex-col gap-1.5">
              {rows.map((b) =>
                editing === b.id ? (
                  <EditRow
                    key={b.id}
                    bookmark={b}
                    places={places}
                    onDone={() => setEditing(null)}
                  />
                ) : (
                  <Row
                    key={b.id}
                    bookmark={b}
                    note={note(b)}
                    places={places}
                    onEdit={() => setEditing(b.id)}
                  />
                )
              )}
            </ul>
            {found.length > rows.length && (
              <p className="mt-3 text-[13.5px] text-muted">
                Showing the first {rows.length} of {found.length}. Search to narrow them down.
              </p>
            )}

            {!searching && <AddForms key={folder?.id ?? ''} folderId={folder?.id} />}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function BookmarksPanel(): React.JSX.Element | null {
  const open = useApp((s) => s.bookmarksOpen)
  return open && <Panel folderId={open.folderId} />
}
