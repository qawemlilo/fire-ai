import { useEffect, useState } from 'react'
import {
  ChevronRight,
  FileText,
  Folder,
  FolderPlus,
  Mail,
  Pencil,
  Trash2,
  TriangleAlert,
  Upload
} from 'lucide-react'
import type { LibraryFile, LibraryFolder, LibraryListing } from '../../../shared/types'
import { problem, size, when } from '../files'
import { ago, useMinute } from '../glance'
import { type Crumb, useLibrary } from '../library'
import { useApp } from '../store'

// The Files tab: every file the app keeps itself, as folders. The top level lists Projects and
// the user's own folders (Invoices, Receipts, whatever they add); Projects holds a folder for
// each project, with its knowledge base and the files on its tickets. A file saved from an
// email says which email.

const iconButton = 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-40'
const input =
  'min-w-0 flex-[1_1_120px] rounded-full bg-tile px-4 py-2 text-[14.5px] outline-none placeholder:text-muted focus:bg-bubble'

/** Names a new folder, or renames one. */
function FolderForm(props: {
  folder?: LibraryFolder
  onDone: () => void
  className?: string
}): React.JSX.Element {
  const [name, setName] = useState(props.folder?.name ?? '')
  const [error, setError] = useState('')
  const save = (e: React.FormEvent): void => {
    e.preventDefault()
    const work = props.folder
      ? window.api.library.renameFolder(props.folder.path, name)
      : window.api.library.addFolder(name)
    work.then(props.onDone).catch((err) => setError(problem(err)))
  }
  return (
    <form
      className={`flex flex-wrap items-center gap-2 ${props.className ?? ''}`}
      onSubmit={save}
      onKeyDown={(e) => e.key === 'Escape' && props.onDone()}
    >
      <input
        value={name}
        autoFocus
        maxLength={60}
        aria-label={props.folder ? `New name for ${props.folder.name}` : 'Name for the new folder'}
        placeholder="Folder name"
        className={input}
        onChange={(e) => {
          setName(e.target.value)
          setError('')
        }}
      />
      <button type="submit" className="pill pill-dark shrink-0" disabled={!name.trim()}>
        {props.folder ? 'Rename' : 'Create'}
      </button>
      <button type="button" className="pill shrink-0" onClick={props.onDone}>
        Cancel
      </button>
      {error && (
        <p role="alert" className="w-full pl-4 text-[13.5px] text-bad">
          {error}
        </p>
      )}
    </form>
  )
}

function FolderRow(props: {
  folder: LibraryFolder
  onOpen: () => void
  onError: (text: string) => void
}): React.JSX.Element {
  const { folder } = props
  const [renaming, setRenaming] = useState(false)
  if (renaming) {
    return (
      <li className="px-2 py-1.5">
        <FolderForm folder={folder} onDone={() => setRenaming(false)} />
      </li>
    )
  }
  const own = folder.kind === 'folder'
  return (
    <li className="group flex items-center gap-1 rounded-[12px] hover:bg-tile">
      <button
        className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5 text-left"
        onClick={props.onOpen}
      >
        <Folder size={18} className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{folder.name}</span>
        <span className="shrink-0 text-[12.5px] text-muted tabular-nums">
          {folder.files === 0 ? 'Empty' : `${folder.files} file${folder.files === 1 ? '' : 's'}`}
        </span>
        {!own && <ChevronRight size={16} className="mr-1 shrink-0 text-muted" />}
      </button>
      {own && (
        <>
          <button
            className={iconButton}
            aria-label={`Rename ${folder.name}`}
            title="Rename"
            onClick={() => setRenaming(true)}
          >
            <Pencil size={15} />
          </button>
          <button
            className={`${iconButton} mr-1 hover:text-bad`}
            aria-label={`Delete ${folder.name}`}
            title="Delete the folder"
            onClick={() => {
              const what = folder.files
                ? `Delete "${folder.name}" and the ${folder.files === 1 ? 'file' : `${folder.files} files`} in it? This cannot be undone.`
                : `Delete the folder "${folder.name}"?`
              if (window.confirm(what)) {
                window.api.library
                  .removeFolder(folder.path)
                  .catch((err) => props.onError(problem(err)))
              }
            }}
          >
            <Trash2 size={15} />
          </button>
        </>
      )}
    </li>
  )
}

/** What removing a file means, said before it is done. */
const removal = (f: LibraryFile): string =>
  f.kind === 'knowledge'
    ? `Remove "${f.name}" from the project’s knowledge base? The assistant will no longer be able to read it.`
    : f.kind === 'ticket'
      ? `Remove "${f.name}" from the ticket “${f.ticket}”?`
      : `Delete "${f.name}"? This cannot be undone.`

function FileRow(props: { file: LibraryFile; onError: (text: string) => void }): React.JSX.Element {
  const f = props.file
  const where =
    f.kind === 'knowledge' ? 'Knowledge base' : f.kind === 'ticket' ? `Ticket: ${f.ticket}` : ''
  return (
    <li className="flex items-start gap-1 rounded-[12px] hover:bg-tile">
      <div className="min-w-0 flex-1">
        <button
          className="flex w-full min-w-0 items-center gap-3 px-2 pt-2 pb-1.5 text-left"
          title="Open the file"
          onClick={() =>
            void window.api.library.open(f.kind, f.id).catch((err) => props.onError(problem(err)))
          }
        >
          <FileText size={17} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px]">{f.name}</span>
            <span className="block truncate text-[12.5px] text-muted">
              {size(f.bytes)} · {ago(f.addedAt)}
              {where && ` · ${where}`}
            </span>
          </span>
        </button>
        {f.email && (
          <p className="selectable flex items-start gap-1.5 pr-2 pb-2 pl-[41px] text-[12.5px] leading-snug text-muted">
            <Mail size={13} className="mt-[2px] shrink-0" />
            <span className="min-w-0">
              From the email <span className="text-ink">“{f.email.subject || 'No subject'}”</span>
              {f.email.from && ` from ${f.email.from}`}, {when(f.email.at)}
              {f.email.url && (
                <>
                  {' · '}
                  <button
                    className="text-accent hover:underline"
                    onClick={() => void window.api.openExternal(f.email!.url!)}
                  >
                    Open email
                  </button>
                </>
              )}
            </span>
          </p>
        )}
      </div>
      <button
        className={`${iconButton} mt-2 mr-1 hover:text-bad`}
        aria-label={`Delete ${f.name}`}
        title={f.kind === 'file' ? 'Delete' : 'Remove'}
        onClick={() => {
          if (window.confirm(removal(f))) {
            window.api.library.remove(f.kind, f.id).catch((err) => props.onError(problem(err)))
          }
        }}
      >
        <Trash2 size={15} />
      </button>
    </li>
  )
}

export default function Library(): React.JSX.Element {
  const trail = useLibrary((s) => s.trail)
  // Anything that changes the files tells the window to load its projects again.
  const projects = useApp((s) => s.projects)
  const openProject = useApp((s) => s.openProject)
  const here = trail[trail.length - 1]
  const path = here?.path ?? ''
  const [shown, setShown] = useState<{ path: string; listing: LibraryListing } | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [naming, setNaming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  useMinute()

  useEffect(() => {
    let current = true
    window.api.library
      .list(path)
      .then((listing) => current && setShown({ path, listing }))
      // The folder has gone, with its project or by being deleted: back to the top.
      .catch(() => current && path && useLibrary.setState({ trail: [] }))
    return () => {
      current = false
    }
  }, [path, projects])

  const go = (to: Crumb[]): void => {
    setProblems([])
    setNaming(false)
    useLibrary.setState({ trail: to })
  }
  const listing = shown?.path === path ? shown.listing : null
  const own = path.startsWith('folders/')
  const project = path.startsWith('projects/') ? path.slice(9) : ''

  /** Adds the files at these paths, or without paths the ones picked in a dialog. */
  const add = (paths?: string[]): void => {
    setBusy(true)
    setProblems([])
    window.api.library
      .addFiles(path, paths)
      .then((res) => setProblems(res.problems))
      .catch((err) => setProblems([problem(err)]))
      .finally(() => setBusy(false))
  }

  const empty = listing && listing.folders.length === 0 && listing.files.length === 0

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]"
      data-under-reader
      onDragOver={(e) => {
        if (!own || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!own || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(false)
        const paths = Array.from(e.dataTransfer.files)
          .map((f) => window.api.chat.droppedPath(f))
          .filter(Boolean)
        if (paths.length) add(paths)
      }}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4">
        <section className={`card p-5 ${over ? 'ring-2 ring-[var(--fire)]' : ''}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <nav
              aria-label="Folders"
              className="flex min-w-0 flex-1 items-center gap-1 text-[16px] font-medium"
            >
              {[{ path: '', name: 'Files' }, ...trail].map((crumb, i, all) =>
                i === all.length - 1 ? (
                  <h2 key={crumb.path} className="min-w-0 truncate" aria-current="page">
                    {crumb.name}
                  </h2>
                ) : (
                  <span key={crumb.path} className="flex shrink-0 items-center gap-1">
                    <button
                      className="max-w-40 truncate text-muted hover:text-ink"
                      onClick={() => go(trail.slice(0, i))}
                    >
                      {crumb.name}
                    </button>
                    <ChevronRight size={15} className="text-muted" />
                  </span>
                )
              )}
            </nav>
            {path === '' && !naming && (
              <button className="pill shrink-0" onClick={() => setNaming(true)}>
                <FolderPlus size={15} />
                New folder
              </button>
            )}
            {own && (
              <button className="pill pill-dark shrink-0" disabled={busy} onClick={() => add()}>
                <Upload size={15} />
                {busy ? 'Adding…' : 'Add files'}
              </button>
            )}
            {project && (
              <button className="pill shrink-0" onClick={() => void openProject(project)}>
                Open project
              </button>
            )}
          </div>
          <p className="mt-1 text-[13.5px] leading-snug text-muted">
            {path === ''
              ? 'The files FireAI keeps itself. Each is the app’s own copy, so it stays when the original is moved or deleted.'
              : path === 'projects'
                ? 'A folder for each project, holding its knowledge base and the files on its tickets.'
                : project
                  ? 'This project’s knowledge base and the files attached to its tickets.'
                  : 'Add files here, drop them in, or save them from an email with its Save to menu.'}
          </p>
          {naming && <FolderForm className="mt-4" onDone={() => setNaming(false)} />}
          {problems.length > 0 && (
            <ul
              className="selectable mt-4 flex flex-col gap-1 rounded-[14px] bg-tile px-3.5 py-2.5 text-[13.5px] leading-snug"
              role="alert"
            >
              {problems.map((p) => (
                <li key={p} className="flex gap-2">
                  <TriangleAlert size={15} className="mt-0.5 shrink-0 text-bad" />
                  {p}
                </li>
              ))}
            </ul>
          )}
          {empty && (
            <p className="mt-4 rounded-[14px] bg-tile px-3.5 py-6 text-center text-[14px] text-muted">
              {path === 'projects'
                ? 'There are no projects yet.'
                : project
                  ? 'This project has no files yet. Add some in its Knowledge tab, or attach them to a ticket.'
                  : 'No files yet. Add some, or drop them here.'}
            </p>
          )}
          {listing && !empty && (
            <ul className="mt-3 flex flex-col">
              {listing.folders.map((folder) => (
                <FolderRow
                  key={folder.path}
                  folder={folder}
                  onOpen={() => go([...trail, { path: folder.path, name: folder.name }])}
                  onError={(text) => setProblems([text])}
                />
              ))}
              {listing.files.map((file) => (
                <FileRow
                  key={`${file.kind}:${file.id}`}
                  file={file}
                  onError={(text) => setProblems([text])}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
