import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  BookPlus,
  CloudUpload,
  Download,
  Folder,
  FolderPlus,
  Paperclip,
  TriangleAlert,
  X
} from 'lucide-react'
import type { DriveFolder, EmailAttachment, FeedCard, LibraryFolder } from '../../../shared/types'
import { useApp } from '../store'
import { openLibraryAt } from '../library'

const message = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}

const MY_DRIVE: DriveFolder = { id: 'root', name: 'My Drive' }

/** Where the last attachment was saved, as the folders from My Drive down to it. */
const LAST_FOLDER = 'drive.saveFolder'

function lastPath(): DriveFolder[] {
  try {
    const path: unknown = JSON.parse(localStorage.getItem(LAST_FOLDER) ?? '[]')
    if (!Array.isArray(path)) return []
    return path
      .filter((f) => typeof f?.id === 'string' && typeof f?.name === 'string')
      .map((f) => ({ id: f.id, name: f.name }))
  } catch {
    return []
  }
}

/**
 * Picks the Google Drive folder to save a file in: walk down from My Drive, or make a new
 * folder where you are. It opens where the last file was saved.
 */
export function FolderPicker(props: {
  /** What is being saved, shown under the title. */
  fileName: string
  onClose: () => void
  onPick: (folder: DriveFolder) => void
}): React.JSX.Element {
  const { fileName, onClose, onPick } = props
  /** The folders from My Drive down to the one being shown. */
  const [path, setPath] = useState<DriveFolder[]>(lastPath)
  const here = path.at(-1) ?? MY_DRIVE
  /** What the open folder holds, or why that could not be loaded, with the folder it is about. */
  const [loaded, setLoaded] = useState<{ of: string; folders?: DriveFolder[]; error?: string }>()
  const [reload, setReload] = useState(0)
  /** The name being typed for a new folder; null when none is being made. */
  const [naming, setNaming] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  const contents = loaded?.of === here.id ? loaded : undefined

  useEffect(() => {
    let stale = false
    window.api.drive
      .folders(here.id === MY_DRIVE.id ? undefined : here.id)
      .then((folders) => !stale && setLoaded({ of: here.id, folders }))
      .catch((err) => !stale && setLoaded({ of: here.id, error: message(err) }))
    return () => {
      stale = true
    }
  }, [here.id, reload])

  useEffect(() => {
    panel.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const go = (to: DriveFolder[]): void => {
    setPath(to)
    setNaming(null)
    setCreateError('')
  }

  const create = async (): Promise<void> => {
    const name = naming?.trim()
    if (!name || creating) return
    setCreating(true)
    setCreateError('')
    try {
      const made = await window.api.drive.createFolder(
        name,
        here.id === MY_DRIVE.id ? undefined : here.id
      )
      // Step into it, so "Save here" puts the file in the folder just made.
      go([...path, made])
    } catch (err) {
      setCreateError(message(err))
    } finally {
      setCreating(false)
    }
  }

  const pick = (): void => {
    try {
      localStorage.setItem(LAST_FOLDER, JSON.stringify(path))
    } catch {
      // Only a convenience; saving the file does not depend on it.
    }
    onPick(here)
  }

  return (
    <div
      className="no-drag fixed inset-0 z-30 grid place-items-center bg-black/40 p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Save to Google Drive"
        tabIndex={-1}
        className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl outline-none"
      >
        <header className="flex items-start gap-3 border-b border-line px-6 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Save to Google Drive</h2>
            <p className="truncate text-[13px] text-muted" title={fileName}>
              {fileName}
            </p>
          </div>
          <button
            className="rounded p-1 text-muted hover:text-ink"
            onClick={onClose}
            aria-label="Cancel saving to Google Drive"
          >
            <X size={17} />
          </button>
        </header>

        <nav
          aria-label="Folder path"
          className="flex flex-wrap items-center gap-x-0.5 gap-y-1 px-5 pt-3 text-[13.5px]"
        >
          {[MY_DRIVE, ...path].map((f, i) => {
            const last = i === path.length
            return (
              <span key={f.id} className="flex min-w-0 items-center gap-0.5">
                {i > 0 && <ChevronRight size={14} className="shrink-0 text-muted" />}
                <button
                  className={`max-w-44 truncate rounded px-1.5 py-0.5 ${last ? 'font-semibold' : 'text-muted hover:text-ink'}`}
                  aria-current={last ? 'location' : undefined}
                  disabled={last}
                  onClick={() => go(path.slice(0, i))}
                >
                  {f.name}
                </button>
              </span>
            )
          })}
        </nav>

        <div className="min-h-40 flex-1 overflow-y-auto px-3 py-2" aria-live="polite">
          {!contents ? (
            <p className="px-3 py-2 text-[14px] text-muted">Loading folders…</p>
          ) : contents.error ? (
            <div className="px-3 py-2 text-[14px]">
              <p className="flex gap-2">
                <TriangleAlert size={16} className="mt-0.5 shrink-0 text-bad" />
                <span className="selectable">{contents.error}</span>
              </p>
              <div className="mt-3 flex gap-2">
                <button className="pill" onClick={() => setReload(reload + 1)}>
                  Try again
                </button>
                {path.length > 0 && (
                  <button className="pill" onClick={() => go([])}>
                    Go to My Drive
                  </button>
                )}
              </div>
            </div>
          ) : contents.folders!.length === 0 ? (
            <p className="px-3 py-2 text-[14px] text-muted">No folders in here.</p>
          ) : (
            <ul>
              {contents.folders!.map((f) => (
                <li key={f.id}>
                  <button
                    className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[14.5px] hover:bg-line/60"
                    onClick={() => go([...path, f])}
                  >
                    <Folder size={16} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <ChevronRight size={15} className="shrink-0 text-muted" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-line px-5 py-3">
          {naming === null ? (
            <button
              className="flex items-center gap-2 rounded-full px-2 py-1 text-[14px] font-medium text-accent hover:underline disabled:opacity-45"
              disabled={!contents?.folders}
              onClick={() => setNaming('')}
            >
              <FolderPlus size={16} />
              New folder in {here.name}
            </button>
          ) : (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void create()
              }}
            >
              <input
                className="min-w-0 flex-1 rounded-full bg-raised px-3.5 py-1.5 text-[14px] outline-none focus:ring-1 focus:ring-[var(--fire)]"
                value={naming}
                maxLength={200}
                autoFocus
                placeholder="Folder name"
                aria-label={`Name of the new folder in ${here.name}`}
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  // Closes the name box only, not the whole picker.
                  e.stopPropagation()
                  e.nativeEvent.stopImmediatePropagation()
                  setNaming(null)
                }}
              />
              <button type="submit" className="pill" disabled={!naming.trim() || creating}>
                {creating ? 'Creating…' : 'Create'}
              </button>
              <button type="button" className="pill" onClick={() => setNaming(null)}>
                Cancel
              </button>
            </form>
          )}
          {createError && <p className="selectable mt-2 text-[13px] text-bad">{createError}</p>}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button className="pill" onClick={onClose}>
            Cancel
          </button>
          <button className="pill pill-dark max-w-64" disabled={!contents?.folders} onClick={pick}>
            <span className="truncate">Save in {here.name}</span>
          </button>
        </footer>
      </div>
    </div>
  )
}

type Progress =
  | { kind: 'working'; text: string }
  | { kind: 'downloaded'; path: string }
  | { kind: 'in-drive'; folder: string; url: string }
  | { kind: 'in-knowledge'; projectId: string; project: string }
  | { kind: 'in-files'; folder: LibraryFolder }
  | { kind: 'failed'; text: string }

const action =
  'flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-medium hover:bg-line/60 disabled:opacity-45'

const item =
  'flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[14px] hover:bg-line/60 disabled:opacity-40'

function AttachmentRow(props: {
  cardId: string
  file: EmailAttachment
  /** The project the card is filed under, whose knowledge base the file can be saved to. */
  project?: { id: string; title: string }
  /** Whether there are projects at all; without any, saving to a knowledge base is not offered. */
  hasProjects: boolean
}): React.JSX.Element {
  const { cardId, file, project, hasProjects } = props
  const openProject = useApp((s) => s.openProject)
  const driveConnected = useApp((s) => s.accounts?.google.connected ?? false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [picking, setPicking] = useState(false)
  /** The user's folders in the Files tab, while the Save to menu is open. */
  const [folders, setFolders] = useState<LibraryFolder[] | null>(null)
  const working = progress?.kind === 'working'

  const chooseFolder = async (): Promise<void> => {
    if (folders) return setFolders(null)
    setProgress(null)
    try {
      const top = await window.api.library.list('')
      setFolders(top.folders.filter((f) => f.kind === 'folder'))
    } catch (err) {
      setProgress({ kind: 'failed', text: message(err) })
    }
  }

  const saveInFolder = async (folder: LibraryFolder): Promise<void> => {
    setFolders(null)
    setProgress({ kind: 'working', text: `Saving to ${folder.name}…` })
    try {
      await window.api.attachments.saveToFiles(cardId, file.id, folder.path)
      setProgress({ kind: 'in-files', folder })
    } catch (err) {
      setProgress({ kind: 'failed', text: message(err) })
    }
  }

  const download = async (): Promise<void> => {
    setProgress({ kind: 'working', text: 'Downloading…' })
    try {
      setProgress({
        kind: 'downloaded',
        path: await window.api.attachments.download(cardId, file.id)
      })
    } catch (err) {
      setProgress({ kind: 'failed', text: message(err) })
    }
  }

  const saveTo = async (folder: DriveFolder): Promise<void> => {
    setPicking(false)
    setProgress({ kind: 'working', text: `Saving to ${folder.name}…` })
    try {
      const { url } = await window.api.attachments.saveToDrive(cardId, file.id, folder.id)
      setProgress({ kind: 'in-drive', folder: folder.name, url })
    } catch (err) {
      setProgress({ kind: 'failed', text: message(err) })
    }
  }

  const keep = async (): Promise<void> => {
    if (!project) return
    setProgress({ kind: 'working', text: `Saving to the knowledge base of ${project.title}…` })
    try {
      await window.api.attachments.saveToKnowledge(cardId, file.id, project.id)
      setProgress({ kind: 'in-knowledge', projectId: project.id, project: project.title })
    } catch (err) {
      setProgress({ kind: 'failed', text: message(err) })
    }
  }

  /** Puts the menu away and does what was picked from it. */
  const choose = (act: () => unknown): void => {
    setFolders(null)
    void act()
  }

  return (
    <li className="relative rounded-[var(--radius-tile)] bg-tile py-1.5 pr-1.5 pl-3.5">
      <div className="flex flex-wrap items-center justify-end gap-x-1 gap-y-0.5">
        <span className="flex min-w-40 flex-1 items-center gap-2">
          <Paperclip size={14} className="shrink-0 text-muted" />
          <span className="selectable min-w-0 truncate text-[14px]" title={file.name}>
            {file.name}
          </span>
          {file.size > 0 && (
            <span className="shrink-0 text-[12.5px] text-muted">{sizeText(file.size)}</span>
          )}
        </span>
        <button
          className={action}
          disabled={working}
          aria-haspopup="menu"
          aria-expanded={folders !== null}
          aria-label={`Save ${file.name} to`}
          onClick={() => void chooseFolder()}
        >
          <Download size={14} />
          Save to
          <ChevronDown size={14} />
        </button>
      </div>
      {folders && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setFolders(null)} />
          <div
            role="menu"
            aria-label={`Where to save ${file.name}`}
            className="absolute top-10 right-1.5 z-20 max-h-80 w-64 overflow-y-auto rounded-[18px] bg-surface p-1.5 shadow-card"
            onKeyDown={(e) => e.key === 'Escape' && setFolders(null)}
          >
            <button role="menuitem" autoFocus className={item} onClick={() => choose(download)}>
              <Download size={15} className="shrink-0 text-muted" />
              Downloads
            </button>
            <button
              role="menuitem"
              className={item}
              disabled={!driveConnected}
              title={driveConnected ? undefined : 'Connect Google in Settings first'}
              onClick={() => choose(() => setPicking(true))}
            >
              <CloudUpload size={15} className="shrink-0 text-muted" />
              Google Drive…
            </button>
            {hasProjects && (
              <button
                role="menuitem"
                className={item}
                disabled={!project}
                title={project ? undefined : 'Choose a project for this update first'}
                onClick={() => choose(keep)}
              >
                <BookPlus size={15} className="shrink-0 text-muted" />
                <span className="truncate">
                  {project ? `${project.title} knowledge base` : 'Knowledge base'}
                </span>
              </button>
            )}
            <p className="mt-1 border-t border-line px-3 pt-2 pb-1 text-[12px] font-semibold tracking-wide text-muted uppercase">
              Files
            </p>
            {folders.length === 0 && (
              <p className="px-3 pb-2 text-[13px] text-muted">
                No folders yet. Make one in the Files tab.
              </p>
            )}
            {folders.map((folder) => (
              <button
                key={folder.path}
                role="menuitem"
                className={item}
                onClick={() => void saveInFolder(folder)}
              >
                <Folder size={15} className="shrink-0 text-accent" />
                <span className="truncate">{folder.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {progress && (
        <p className="mt-0.5 mb-1 pr-2 pl-[22px] text-[13px] text-muted" aria-live="polite">
          {progress.kind === 'working' && progress.text}
          {progress.kind === 'downloaded' && (
            <>
              Saved to Downloads.{' '}
              <button
                className="font-medium text-accent hover:underline"
                onClick={() => void window.api.attachments.reveal(progress.path)}
              >
                Show in folder
              </button>
            </>
          )}
          {progress.kind === 'in-drive' && (
            <>
              Saved to {progress.folder}.{' '}
              <button
                className="font-medium text-accent hover:underline"
                onClick={() => void window.api.openExternal(progress.url)}
              >
                Open in Drive
              </button>
            </>
          )}
          {progress.kind === 'in-knowledge' && (
            <>
              Saved to the knowledge base of {progress.project}.{' '}
              <button
                className="font-medium text-accent hover:underline"
                onClick={() => void openProject(progress.projectId, 'knowledge')}
              >
                Open knowledge base
              </button>
            </>
          )}
          {progress.kind === 'in-files' && (
            <>
              Saved to {progress.folder.name}.{' '}
              <button
                className="font-medium text-accent hover:underline"
                onClick={() => openLibraryAt(progress.folder.path, progress.folder.name)}
              >
                Show in Files
              </button>
            </>
          )}
          {progress.kind === 'failed' && (
            <span className="selectable text-bad">Could not save it: {progress.text}</span>
          )}
        </p>
      )}
      {picking && (
        <FolderPicker fileName={file.name} onClose={() => setPicking(false)} onPick={saveTo} />
      )}
    </li>
  )
}

/**
 * The files attached to an email, each with a Save to menu: Downloads, a Google Drive folder,
 * the knowledge base of the project the card is filed under, or a folder of the Files tab.
 */
export default function Attachments({ card }: { card: FeedCard }): React.JSX.Element | null {
  const projects = useApp((s) => s.projects)
  if (!card.attachments?.length) return null
  const filed = projects.find((p) => p.id === card.projectId)
  const project = filed && { id: filed.id, title: filed.title }
  return (
    <ul
      className="mt-3 flex flex-col gap-1.5"
      aria-label={`Attachments: ${card.attachments.length}`}
    >
      {card.attachments.map((file) => (
        <AttachmentRow
          key={file.id}
          cardId={card.id}
          file={file}
          project={project}
          hasProjects={projects.length > 0}
        />
      ))}
    </ul>
  )
}
