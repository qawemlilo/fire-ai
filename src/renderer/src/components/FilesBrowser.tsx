import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  File as FileIcon,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Link2,
  PenLine,
  Plus,
  Save,
  Trash2,
  TriangleAlert,
  Undo2
} from 'lucide-react'
import {
  FILE_PERMISSIONS,
  type FileContent,
  type FileEntry,
  type FileOp,
  type FilePermission,
  type NewFileOp
} from '../../../shared/types'
import {
  appName,
  endingOf,
  isRule,
  joinPath,
  nameOf,
  parentOf,
  PERMISSION_LABELS,
  problem,
  ruleFor,
  short,
  size,
  useFolder,
  useStagedBySource,
  useTree,
  when
} from '../files'
import { useApp } from '../store'

// The Files tab: the shared folders as a tree on the left, and on the right whatever is
// picked in it. A file shows its text, which can be edited, or its picture; a folder shows
// what it holds. Moving, renaming and deleting only stage the change.

/** What a dragged row of the tree carries: its path. */
const DRAG = 'application/x-fireai-file'

const iconButton = 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-40'

/** Stages changes and says what came of it. */
type Stage = (ops: NewFileOp[]) => Promise<void>

/**
 * Makes something a place to drop a dragged file or folder: dropping stages its move into
 * `folder`. Nothing is taken where new things may not be made, or when it is already there.
 */
function useDropInto(
  folder: string | null,
  allowed: boolean,
  stage: Stage
): {
  over: boolean
  handlers: Pick<React.DOMAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>
} {
  const [over, setOver] = useState(false)
  const takes = (e: React.DragEvent): boolean =>
    Boolean(folder) && allowed && e.dataTransfer.types.includes(DRAG)
  return {
    over,
    handlers: {
      onDragOver: (e) => {
        if (!takes(e)) return
        e.preventDefault()
        // The innermost folder under the pointer takes it, not the one it sits in.
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      },
      onDrop: (e) => {
        if (!takes(e)) return
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        const source = e.dataTransfer.getData(DRAG)
        // Dropped onto itself, or where it already is.
        if (!source || source === folder || parentOf(source) === folder) return
        void stage([{ kind: 'move', source, dest: joinPath(folder!, nameOf(source)) }]).catch(
          () => {}
        )
      }
    }
  }
}

/** What dragging a row of the tree or of a folder's list starts. */
const dragStart =
  (path: string) =>
  (e: React.DragEvent): void => {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData(DRAG, path)
  }

function StagedMark({ op }: { op: FileOp }): React.JSX.Element {
  const label =
    op.kind === 'delete'
      ? 'Staged to be deleted'
      : op.kind === 'move'
        ? `Staged to move to ${short(op.dest ?? '')}`
        : 'Staged to be made'
  return (
    <span className="shrink-0 text-fire" title={label} aria-label={label}>
      {op.kind === 'delete' ? <Trash2 size={13} /> : <ArrowRight size={13} />}
    </span>
  )
}

function Row(props: {
  entry: FileEntry
  depth: number
  root?: boolean
  hidden: boolean
  stage: Stage
}): React.JSX.Element {
  const { entry, depth } = props
  const folder = entry.type === 'folder'
  const open = useTree((s) => folder && s.open.has(entry.path))
  const toggle = useTree((s) => s.toggle)
  const selected = useApp((s) => s.fileSelected?.path === entry.path)
  const select = useApp((s) => s.selectFile)
  const op = useStagedBySource().get(entry.path)
  const drop = useDropInto(
    folder ? entry.path : null,
    entry.permissions.includes('create'),
    props.stage
  )
  const over = drop.over
  const Icon = folder ? (open ? FolderOpen : Folder) : entry.type === 'link' ? Link2 : FileIcon

  return (
    <li>
      <button
        className={`flex w-full items-center gap-1.5 rounded-[10px] py-1 pr-2 text-left text-[14px] ${selected ? 'bg-bubble shadow-card' : 'hover:bg-tile'} ${over ? 'outline-2 outline-accent' : ''}`}
        style={{ paddingLeft: 6 + depth * 14 }}
        title={props.root ? entry.path : undefined}
        aria-expanded={folder ? open : undefined}
        aria-current={selected}
        draggable={!props.root && entry.permissions.includes('move')}
        onDragStart={dragStart(entry.path)}
        {...drop.handlers}
        onClick={() => {
          select({ path: entry.path, folder })
          if (folder) toggle(entry.path)
        }}
      >
        <ChevronRight
          size={13}
          className={`shrink-0 text-muted transition-transform ${folder ? '' : 'invisible'} ${open ? 'rotate-90' : ''}`}
        />
        <Icon size={15} className={`shrink-0 ${folder ? 'text-accent' : 'text-muted'}`} />
        <span
          className={`min-w-0 flex-1 truncate ${op?.kind === 'delete' ? 'text-muted line-through' : ''}`}
        >
          {entry.name}
        </span>
        {op && <StagedMark op={op} />}
      </button>
      {open && (
        <Children path={entry.path} depth={depth + 1} hidden={props.hidden} stage={props.stage} />
      )}
    </li>
  )
}

function Children(props: {
  path: string
  depth: number
  hidden: boolean
  stage: Stage
}): React.JSX.Element {
  const { entries, error } = useFolder(props.path)
  const pad = { paddingLeft: 6 + props.depth * 14 + 19 }
  if (error) {
    return (
      <p className="py-1 pr-2 text-[13px] leading-snug text-bad" style={pad}>
        {error}
      </p>
    )
  }
  if (!entries)
    return (
      <p className="py-1 text-[13px] text-muted" style={pad}>
        Reading…
      </p>
    )
  const shown = entries.filter((e) => props.hidden || !e.name.startsWith('.'))
  if (!shown.length)
    return (
      <p className="py-1 text-[13px] text-muted" style={pad}>
        Empty
      </p>
    )
  return (
    <ul>
      {shown.map((e) => (
        <Row key={e.path} entry={e} depth={props.depth} hidden={props.hidden} stage={props.stage} />
      ))}
    </ul>
  )
}

/** A one-line question: a new name, or where to move something. */
function Ask(props: {
  label: string
  initial: string
  submit: string
  /** Offers a folder picker beside the box. */
  choose?: boolean
  onSubmit: (value: string) => Promise<void>
  onCancel: () => void
}): React.JSX.Element {
  const [value, setValue] = useState(props.initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const send = (e: React.FormEvent): void => {
    e.preventDefault()
    setBusy(true)
    props
      .onSubmit(value.trim())
      .catch((err) => setError(problem(err)))
      .finally(() => setBusy(false))
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={send}
      onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}
    >
      <input
        value={value}
        autoFocus
        spellCheck={false}
        aria-label={props.label}
        placeholder={props.label}
        className="min-w-0 flex-[1_1_200px] rounded-full bg-tile px-4 py-2 text-[14px] outline-none placeholder:text-muted focus:bg-bubble"
        onFocus={(e) => {
          // A new name starts with the part before the extension picked out.
          const dot = props.choose ? -1 : e.target.value.lastIndexOf('.')
          if (dot > 0) e.target.setSelectionRange(0, dot)
        }}
        onChange={(e) => {
          setValue(e.target.value)
          setError('')
        }}
      />
      {props.choose && (
        <button
          type="button"
          className="pill shrink-0"
          onClick={() =>
            void window.api.files.chooseFolder(value.trim() || undefined).then((folder) => {
              if (folder) setValue(folder)
            })
          }
        >
          <FolderSearch size={15} />
          Choose
        </button>
      )}
      <button type="submit" className="pill pill-dark shrink-0" disabled={!value.trim() || busy}>
        {props.submit}
      </button>
      <button type="button" className="pill shrink-0" onClick={props.onCancel}>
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

/** What may be done with the thing picked, as switches. Changing one gives it rules of its own. */
function AccessChips({ path }: { path: string }): React.JSX.Element | null {
  const grants = useApp((s) => s.fileGrants)
  const [error, setError] = useState('')
  const rule = ruleFor(path, grants)
  if (!rule) return null
  const own = rule.path === path
  const set = (permissions: FilePermission[]): void => {
    setError('')
    window.api.files.setAccess(path, permissions).catch((err) => setError(problem(err)))
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {FILE_PERMISSIONS.map((p) => {
        const on = rule.permissions.includes(p)
        return (
          <button
            key={p}
            role="switch"
            aria-checked={on}
            title={`${PERMISSION_LABELS[p].means}. Click to ${on ? 'stop allowing' : 'allow'} it here.`}
            className={`rounded-full px-2.5 py-1 text-[12.5px] font-medium ${on ? 'bg-ink text-surface' : 'bg-tile text-muted line-through'}`}
            onClick={() =>
              set(on ? rule.permissions.filter((x) => x !== p) : [...rule.permissions, p])
            }
          >
            {PERMISSION_LABELS[p].name}
          </button>
        )
      })}
      <span className="pl-1 text-[12.5px] text-muted">
        {own ? (isRule(rule, grants) ? 'Rules of its own.' : '') : `As in ${short(rule.path)}.`}
      </span>
      {own && isRule(rule, grants) && (
        <button
          className="text-[12.5px] font-medium text-accent hover:underline"
          onClick={() =>
            void window.api.files.removeGrant(rule.id).catch((err) => setError(problem(err)))
          }
        >
          Use the folder’s rules
        </button>
      )}
      {error && (
        <p role="alert" className="w-full text-[13px] text-bad">
          {error}
        </p>
      )}
    </div>
  )
}

/** Name, path, permissions and actions of the thing picked, above its content. */
function ItemBar(props: {
  path: string
  folder: boolean
  permissions: FilePermission[]
  meta: string
  stage: Stage
  children?: React.ReactNode
}): React.JSX.Element {
  const { path, folder, permissions } = props
  const grants = useApp((s) => s.fileGrants)
  const select = useApp((s) => s.selectFile)
  const setTab = useApp((s) => s.setFilesTab)
  const expand = useTree((s) => s.expand)
  const op = useStagedBySource().get(path)
  const [asking, setAsking] = useState<'rename' | 'move' | 'file' | 'folder' | null>(null)
  const [busy, setBusy] = useState(false)
  const [openError, setOpenError] = useState('')
  /** The app picked for this kind of file, if one was. */
  const opener = useApp((s) =>
    folder ? undefined : s.settings?.fileOpeners[endingOf(nameOf(path))]
  )
  // A folder shared as it stands stays where it is; it is unshared under Access instead.
  const shared = grants.some((g) => g.path === path && !isRule(g, grants))
  const can = (p: FilePermission): boolean => permissions.includes(p) && !(shared && p !== 'create')
  const why = (p: FilePermission, doing: string): string =>
    shared && p !== 'create'
      ? 'This is shared as it stands. Stop sharing it under Access first.'
      : permissions.includes(p)
        ? doing
        : `${PERMISSION_LABELS[p].name} is not allowed here`

  const make = async (name: string, kind: 'file' | 'folder'): Promise<void> => {
    const made = await window.api.files.create(path, name, kind)
    expand(path)
    select({ path: made, folder: kind === 'folder' })
    setAsking(null)
  }
  const decide = (confirm: boolean): void => {
    if (!op) return
    setBusy(true)
    void (confirm ? window.api.files.apply([op.id]) : window.api.files.discard([op.id])).finally(
      () => setBusy(false)
    )
  }

  return (
    <header className="flex shrink-0 flex-col gap-2.5 border-b border-line px-5 pt-4 pb-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="selectable truncate text-[17px] font-semibold">{nameOf(path)}</h2>
          <p className="selectable truncate text-[12.5px] text-muted" title={path}>
            {short(parentOf(path))} · {props.meta}
          </p>
        </div>
        {props.children}
        {!folder && (
          <button
            className={iconButton}
            aria-label={opener ? `Open in ${appName(opener)}` : 'Open in its app'}
            title={
              opener
                ? `Open in ${appName(opener)}`
                : 'Open in its usual app. Pick another under Settings.'
            }
            onClick={() => {
              setOpenError('')
              window.api.files.open(path).catch((err) => setOpenError(problem(err)))
            }}
          >
            <ExternalLink size={16} />
          </button>
        )}
        <button
          className={iconButton}
          aria-label="Show in the Finder"
          title="Show in the Finder"
          onClick={() => void window.api.files.reveal(path)}
        >
          <FolderSearch size={16} />
        </button>
      </div>
      {openError && (
        <p role="alert" className="text-[13.5px] text-bad">
          {openError}
        </p>
      )}
      <AccessChips path={path} />
      {op ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-tile)] bg-tile px-4 py-2.5 text-[14px]">
          <TriangleAlert size={15} className="shrink-0 text-fire" />
          <span className="min-w-0 flex-1 break-words">
            {op.kind === 'delete'
              ? 'Staged to be moved to the Trash.'
              : parentOf(op.dest ?? '') === parentOf(path)
                ? `Staged to be renamed ${nameOf(op.dest ?? '')}.`
                : `Staged to move to ${short(parentOf(op.dest ?? ''))}.`}{' '}
            {op.status === 'failed' ? (
              <span className="text-bad">{op.error}</span>
            ) : (
              'Nothing happens until you confirm.'
            )}
          </span>
          <button className="pill pill-fire" disabled={busy} onClick={() => decide(true)}>
            Confirm
          </button>
          <button className="pill" disabled={busy} onClick={() => decide(false)}>
            Discard
          </button>
        </div>
      ) : asking === 'rename' ? (
        <Ask
          label="New name"
          initial={nameOf(path)}
          submit="Stage rename"
          onCancel={() => setAsking(null)}
          onSubmit={async (name) => {
            if (name.includes('/')) throw new Error('A name has no slashes.')
            await props.stage([
              { kind: 'move', source: path, dest: joinPath(parentOf(path), name) }
            ])
            setAsking(null)
          }}
        />
      ) : asking === 'move' ? (
        <Ask
          label="Folder to move it to"
          initial={parentOf(path)}
          submit="Stage move"
          choose
          onCancel={() => setAsking(null)}
          onSubmit={async (to) => {
            await props.stage([{ kind: 'move', source: path, dest: joinPath(to, nameOf(path)) }])
            setAsking(null)
          }}
        />
      ) : asking ? (
        <Ask
          label={asking === 'file' ? 'Name of the new file' : 'Name of the new folder'}
          initial=""
          submit="Create"
          onCancel={() => setAsking(null)}
          onSubmit={(name) => make(name, asking)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {folder && (
            <>
              <button
                className="pill"
                disabled={!can('create')}
                title={why('create', 'Make an empty file here')}
                onClick={() => setAsking('file')}
              >
                <FilePlus size={15} />
                New file
              </button>
              <button
                className="pill"
                disabled={!can('create')}
                title={why('create', 'Make a folder here')}
                onClick={() => setAsking('folder')}
              >
                <FolderPlus size={15} />
                New folder
              </button>
            </>
          )}
          <button
            className="pill"
            disabled={!can('move')}
            title={why('move', 'Staged until you confirm')}
            onClick={() => setAsking('rename')}
          >
            <PenLine size={15} />
            Rename
          </button>
          <button
            className="pill"
            disabled={!can('move')}
            title={why('move', 'Staged until you confirm')}
            onClick={() => setAsking('move')}
          >
            <ArrowRight size={15} />
            Move
          </button>
          <button
            className="pill"
            disabled={!can('delete')}
            title={why('delete', 'Staged until you confirm; then it goes to the Trash')}
            onClick={() => void props.stage([{ kind: 'delete', source: path }]).catch(() => {})}
          >
            <Trash2 size={15} />
            Delete
          </button>
          {shared && (
            <button className="pill" onClick={() => setTab('access')}>
              Access
            </button>
          )}
        </div>
      )}
    </header>
  )
}

function FileDetail({ path, stage }: { path: string; stage: Stage }): React.JSX.Element {
  const version = useApp((s) => s.filesVersion)
  const [state, setState] = useState<{
    file: FileContent | null
    /** The text as edited, or null while it is as on disk. */
    draft: string | null
    error: string
  }>({ file: null, draft: null, error: '' })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const { file, draft, error } = state
  const dirty = draft !== null && draft !== file?.text

  useEffect(() => {
    let current = true
    window.api.files
      .read(path)
      .then((read) => {
        if (!current) return
        // Unsaved edits are kept, along with the file as it was read, so that saving them
        // over something changed since is noticed.
        setState((s) =>
          s.draft !== null && s.file && s.draft !== s.file.text
            ? s
            : { file: read, draft: null, error: '' }
        )
      })
      .catch((err) => current && setState({ file: null, draft: null, error: problem(err) }))
    return () => {
      current = false
    }
  }, [path, version])

  const save = (): void => {
    if (!file || draft === null) return
    setSaving(true)
    setSaveError('')
    window.api.files
      .write(path, draft, file.modifiedAt)
      .then((saved) => setState({ file: saved, draft: null, error: '' }))
      .catch((err) => setSaveError(problem(err)))
      .finally(() => setSaving(false))
  }
  const reload = (): void => {
    setSaveError('')
    window.api.files
      .read(path)
      .then((read) => setState({ file: read, draft: null, error: '' }))
      .catch((err) => setState({ file: null, draft: null, error: problem(err) }))
  }

  if (error)
    return <p className="m-auto max-w-md px-6 text-center text-[15px] text-muted">{error}</p>
  if (!file) return <p className="m-auto text-[15px] text-muted">Reading…</p>
  const editable = file.permissions.includes('edit')
  return (
    <>
      <ItemBar
        path={path}
        folder={false}
        permissions={file.permissions}
        meta={`${size(file.bytes)} · changed ${when(file.modifiedAt)}`}
        stage={stage}
      >
        {dirty && (
          <>
            <button className="pill shrink-0" disabled={saving} onClick={reload}>
              <Undo2 size={15} />
              Revert
            </button>
            <button className="pill pill-dark shrink-0" disabled={saving} onClick={save}>
              <Save size={15} />
              Save
            </button>
          </>
        )}
      </ItemBar>
      {saveError && (
        <p role="alert" className="shrink-0 px-5 pt-2 text-[13.5px] text-bad">
          {saveError}
        </p>
      )}
      {file.kind === 'text' ? (
        <textarea
          className="selectable min-h-0 flex-1 resize-none bg-transparent px-5 py-4 font-mono text-[13px] leading-relaxed outline-none"
          value={draft ?? file.text ?? ''}
          readOnly={!editable}
          spellCheck={false}
          aria-label={`Content of ${file.name}`}
          title={editable ? undefined : 'Edit is not allowed here'}
          onChange={(e) => setState((s) => ({ ...s, draft: e.target.value }))}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 's') {
              e.preventDefault()
              if (dirty) save()
            }
          }}
        />
      ) : file.kind === 'image' ? (
        <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-5">
          <img src={file.image} alt={file.name} className="max-h-full max-w-full rounded-[12px]" />
        </div>
      ) : (
        <p className="m-auto max-w-md px-6 text-center text-[15px] text-muted">{file.note}</p>
      )}
    </>
  )
}

function FolderDetail({ path, stage }: { path: string; stage: Stage }): React.JSX.Element {
  const grants = useApp((s) => s.fileGrants)
  const select = useApp((s) => s.selectFile)
  const expand = useTree((s) => s.expand)
  const { entries, error } = useFolder(path)
  const staged = useStagedBySource()
  const permissions = ruleFor(path, grants)?.permissions ?? []
  const count = entries?.length
  // Anything dragged here, from the tree or from this list, is staged to move into the folder.
  const drop = useDropInto(path, permissions.includes('create'), stage)
  return (
    <>
      <ItemBar
        path={path}
        folder
        permissions={permissions}
        meta={count === undefined ? 'Folder' : `${count} item${count === 1 ? '' : 's'}`}
        stage={stage}
      />
      <div
        className={`relative min-h-0 flex-1 overflow-y-auto px-3 py-2 ${drop.over ? 'rounded-b-[var(--radius-card)] bg-tile outline-2 -outline-offset-2 outline-accent' : ''}`}
        {...drop.handlers}
      >
        {drop.over && (
          <p className="pointer-events-none sticky top-0 z-10 mx-auto mb-1 w-fit rounded-full bg-ink px-3 py-1 text-[12.5px] font-medium text-surface">
            Drop to stage a move into {nameOf(path)}
          </p>
        )}
        {error ? (
          <p className="px-2 py-2 text-[14px] text-bad">{error}</p>
        ) : !entries ? (
          <p className="px-2 py-2 text-[14px] text-muted">Reading…</p>
        ) : entries.length === 0 ? (
          <p className="px-2 py-2 text-[14px] text-muted">This folder is empty.</p>
        ) : (
          <ul>
            {entries.map((e) => (
              <ListRow
                key={e.path}
                entry={e}
                op={staged.get(e.path)}
                stage={stage}
                onPick={() => {
                  expand(path)
                  if (e.type === 'folder') expand(e.path)
                  select({ path: e.path, folder: e.type === 'folder' })
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

/** One thing in a folder's list. It can be dragged, and a folder takes what is dropped on it. */
function ListRow(props: {
  entry: FileEntry
  op: FileOp | undefined
  stage: Stage
  onPick: () => void
}): React.JSX.Element {
  const { entry: e, op } = props
  const drop = useDropInto(
    e.type === 'folder' ? e.path : null,
    e.permissions.includes('create'),
    props.stage
  )
  return (
    <li>
      <button
        className={`flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left text-[14px] hover:bg-tile ${drop.over ? 'bg-bubble outline-2 outline-accent' : ''}`}
        draggable={e.permissions.includes('move')}
        onDragStart={dragStart(e.path)}
        {...drop.handlers}
        onClick={props.onPick}
      >
        {e.type === 'folder' ? (
          <Folder size={15} className="shrink-0 text-accent" />
        ) : e.type === 'link' ? (
          <Link2 size={15} className="shrink-0 text-muted" />
        ) : (
          <FileIcon size={15} className="shrink-0 text-muted" />
        )}
        <span
          className={`min-w-0 flex-1 truncate ${op?.kind === 'delete' ? 'text-muted line-through' : ''}`}
        >
          {e.name}
        </span>
        {op && <StagedMark op={op} />}
        <span className="w-16 shrink-0 text-right text-[12.5px] text-muted tabular-nums">
          {e.bytes !== undefined ? size(e.bytes) : ''}
        </span>
        <span className="w-24 shrink-0 text-right text-[12.5px] text-muted">
          {e.modifiedAt ? when(e.modifiedAt) : ''}
        </span>
      </button>
    </li>
  )
}

function readHidden(): boolean {
  try {
    return localStorage.getItem('files.hidden') === '1'
  } catch {
    return false
  }
}

export default function FilesBrowser(): React.JSX.Element {
  const grants = useApp((s) => s.fileGrants)
  const selected = useApp((s) => s.fileSelected)
  const setTab = useApp((s) => s.setFilesTab)
  const [hidden, setHidden] = useState(readHidden)
  /** What came of the last staging: a line under the tree. */
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null)
  // The tree starts at what is shared as it stands; rules inside those show within them.
  const roots = grants.filter((g) => !isRule(g, grants) && g.permissions.includes('read'))

  // The first time My Computer is opened it shows the first shared folder: unfolded in the
  // tree, with what it holds listed beside it. After that, whatever was last picked stays.
  const first = roots.find((g) => g.folder !== false)?.path
  useEffect(() => {
    if (!first || useApp.getState().fileSelected) return
    useApp.getState().selectFile({ path: first, folder: true })
    useTree.getState().expand(first)
  }, [first])

  const stage: Stage = async (ops) => {
    const result = await window.api.files.stage(ops)
    // A refusal of the only change asked for is the answer to whoever asked.
    if (!result.staged && result.problems.length) {
      setNotice({ text: result.problems[0], bad: true })
      throw new Error(result.problems[0])
    }
    setNotice({
      text: `Staged. ${result.problems[0] ?? 'Nothing changes until you confirm it.'}`,
      bad: false
    })
  }
  const toggleHidden = (): void => {
    setHidden(!hidden)
    try {
      localStorage.setItem('files.hidden', hidden ? '0' : '1')
    } catch {
      // Without storage the choice holds until the app is closed.
    }
  }

  if (grants.length === 0) {
    return (
      <div className="m-auto max-w-md px-6 text-center" data-under-reader>
        <h2 className="text-[22px] font-semibold tracking-tight">Nothing is shared yet</h2>
        <p className="mt-2 text-[15px] leading-normal text-muted">
          My Computer and the assistant reach only the folders you share, and do there only what you
          allow.
        </p>
        <button className="pill pill-dark mt-5" onClick={() => setTab('access')}>
          <Plus size={15} />
          Share a folder
        </button>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 gap-3 px-5 pt-2 pb-4" data-under-reader>
      <nav className="card flex w-[38%] max-w-[340px] min-w-[220px] shrink-0 flex-col overflow-hidden">
        <div className="flex shrink-0 items-center gap-1 px-4 pt-3 pb-1">
          <h2 className="flex-1 text-[13px] font-medium text-muted">Shared with FireAI</h2>
          <button
            className={iconButton}
            aria-pressed={hidden}
            aria-label="Show hidden files"
            title={hidden ? 'Hide files whose names start with a dot' : 'Show hidden files'}
            onClick={toggleHidden}
          >
            {hidden ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
          <button
            className={iconButton}
            aria-label="Share another folder"
            title="Share another folder"
            onClick={() => setTab('access')}
          >
            <Plus size={16} />
          </button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {roots.map((g) => (
            <Row
              key={g.path}
              root
              depth={0}
              hidden={hidden}
              stage={(ops) => stage(ops).catch(() => {})}
              entry={{
                name: nameOf(g.path),
                path: g.path,
                type: g.folder === false ? 'file' : 'folder',
                permissions: g.permissions
              }}
            />
          ))}
          {roots.length === 0 && (
            <p className="px-2 py-2 text-[13.5px] leading-snug text-muted">
              Nothing shared may be read. Allow Read under Access to see it here.
            </p>
          )}
        </ul>
        {notice && (
          <p
            role="status"
            className={`shrink-0 border-t border-line px-4 py-2.5 text-[13px] leading-snug ${notice.bad ? 'text-bad' : 'text-muted'}`}
          >
            {notice.text}{' '}
            {!notice.bad && (
              <button
                className="font-medium text-accent hover:underline"
                onClick={() => setTab('staged')}
              >
                Review
              </button>
            )}
          </p>
        )}
      </nav>
      <section className="card flex min-w-0 flex-1 flex-col overflow-hidden">
        {!selected ? (
          <p className="m-auto max-w-sm px-6 text-center text-[15px] leading-normal text-muted">
            Pick a file to read or edit it, or a folder to see what it holds. Drag something onto a
            folder to stage a move.
          </p>
        ) : selected.folder ? (
          <FolderDetail key={selected.path} path={selected.path} stage={stage} />
        ) : (
          <FileDetail key={selected.path} path={selected.path} stage={stage} />
        )}
      </section>
    </div>
  )
}
