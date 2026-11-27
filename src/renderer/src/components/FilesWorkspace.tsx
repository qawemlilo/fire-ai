import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  File as FileIcon,
  Folder,
  FolderPlus,
  Plus,
  Settings as SettingsIcon,
  Trash2,
  TriangleAlert,
  X
} from 'lucide-react'
import {
  FILE_PERMISSIONS,
  type ApplyResult,
  type FileGrant,
  type FileOp,
  type FilePermission
} from '../../../shared/types'
import { isRule, nameOf, parentOf, PERMISSION_LABELS, problem, short } from '../files'
import { type FilesTab, useApp } from '../store'
import { Composer, Item, Panels, type Row } from './Chat'
import FilesBrowser from './FilesBrowser'
import FilesScripts from './FilesScripts'
import FilesSettings from './FilesSettings'

// The file manager, which takes the right column while it is open: the shared folders as a
// tree, the changes staged for confirmation, the scripts, a chat with the assistant, and
// what is shared and allowed.

const scroller = 'flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]'
const column = 'mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4'
const headerButton = 'no-drag rounded-full bg-glass p-2.5 text-ink backdrop-blur-xl hover:bg-bubble'
const iconButton = 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-40'

const KINDS: Record<FileOp['kind'], { icon: React.ReactNode; verb: string }> = {
  move: { icon: <ArrowRight size={15} />, verb: 'Move' },
  delete: { icon: <Trash2 size={15} />, verb: 'Delete' },
  copy: { icon: <Copy size={15} />, verb: 'Copy' },
  mkdir: { icon: <FolderPlus size={15} />, verb: 'New folder' }
}

/** How many changes of one group are drawn before "and more". */
const SHOWN = 150

/** Changes staged together, or all of the user's own. */
interface Group {
  key: string
  title: string
  ops: FileOp[]
}

function groupsOf(ops: FileOp[]): Group[] {
  const groups = new Map<string, Group>()
  for (const op of ops) {
    const key = op.batch ?? op.origin
    const who =
      op.origin === 'script' ? 'Script' : op.origin === 'assistant' ? 'The assistant' : 'You'
    const group = groups.get(key) ?? {
      key,
      title: op.note ? `${who}: ${op.note}` : who,
      ops: []
    }
    group.ops.push(op)
    groups.set(key, group)
  }
  return [...groups.values()]
}

/** A rename says so; a move names where it goes. */
function Change({ op }: { op: FileOp }): React.JSX.Element {
  const source = short(op.source)
  if (!op.dest) return <span className="break-all">{source}</span>
  const dest = short(op.dest)
  const cut = source.lastIndexOf('/')
  const sameFolder =
    op.kind === 'move' && source.slice(0, cut) === dest.slice(0, dest.lastIndexOf('/'))
  return (
    <span className="break-all">
      {source}
      <span className="text-muted"> {sameFolder ? 'renamed' : 'to'} </span>
      {sameFolder ? dest.slice(cut + 1) : dest}
    </span>
  )
}

function Staged(): React.JSX.Element {
  const ops = useApp((s) => s.fileOps)
  const groups = useMemo(() => groupsOf(ops), [ops])
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<ApplyResult | null>(null)
  const [error, setError] = useState('')
  const deletions = ops.filter((o) => o.kind === 'delete').length

  const act = (work: Promise<ApplyResult | void>): void => {
    setBusy(true)
    setError('')
    setOutcome(null)
    work
      .then((res) => res && setOutcome(res))
      .catch((err) => setError(problem(err)))
      .finally(() => setBusy(false))
  }
  const confirm = (which: FileOp[]): void => act(window.api.files.apply(which.map((o) => o.id)))
  const discard = (which: FileOp[]): void => act(window.api.files.discard(which.map((o) => o.id)))

  return (
    <div className={scroller} data-under-reader>
      <div className={column}>
        {outcome && (
          <p role="status" className="rounded-[var(--radius-tile)] bg-tile px-4 py-2.5 text-[14px]">
            {outcome.done} change{outcome.done === 1 ? '' : 's'} carried out.
            {outcome.failed > 0 && (
              <span className="text-bad">
                {' '}
                {outcome.failed} could not be; {outcome.failed === 1 ? 'it is' : 'they are'} still
                listed below with the reason.
              </span>
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        {ops.length === 0 ? (
          <p className="px-1 text-[14.5px] leading-normal text-muted">
            Nothing is staged. Every move, rename and delete waits here until you confirm it,
            whether you asked for it, the assistant did, or a script found it. So does everything a
            script does.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-[1_1_220px] text-[14.5px] leading-normal text-muted">
                {ops.length} change{ops.length === 1 ? '' : 's'} waiting. Nothing has happened yet.
                {deletions > 0 && ' Deleted things go to the Trash.'}
              </p>
              <button className="pill" disabled={busy} onClick={() => discard(ops)}>
                Discard all
              </button>
              <button className="pill pill-fire" disabled={busy} onClick={() => confirm(ops)}>
                <TriangleAlert size={15} />
                {busy ? 'Working…' : `Confirm all ${ops.length}`}
              </button>
            </div>
            {groups.map((g) => (
              <section key={g.key} className="card p-5">
                <header className="mb-2 flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                    {g.title}
                    <span className="pl-2 text-[13px] font-normal text-muted tabular-nums">
                      {g.ops.length}
                    </span>
                  </h3>
                  {groups.length > 1 && (
                    <>
                      <button className="pill" disabled={busy} onClick={() => discard(g.ops)}>
                        Discard
                      </button>
                      <button
                        className="pill pill-dark"
                        disabled={busy}
                        onClick={() => confirm(g.ops)}
                      >
                        Confirm {g.ops.length}
                      </button>
                    </>
                  )}
                </header>
                <ul className="flex flex-col">
                  {g.ops.slice(0, SHOWN).map((op) => (
                    <li
                      key={op.id}
                      className="flex items-start gap-2.5 border-t border-line py-2 text-[14px] first:border-t-0"
                    >
                      <span
                        className={`mt-0.5 shrink-0 ${op.kind === 'delete' ? 'text-bad' : 'text-muted'}`}
                        title={KINDS[op.kind].verb}
                      >
                        {KINDS[op.kind].icon}
                      </span>
                      <div className="selectable min-w-0 flex-1 leading-snug">
                        <span className="font-medium">{KINDS[op.kind].verb} </span>
                        <Change op={op} />
                        {op.status === 'failed' && (
                          <p className="mt-0.5 text-[13px] text-bad">Not done: {op.error}</p>
                        )}
                      </div>
                      <button
                        className={iconButton}
                        disabled={busy}
                        aria-label={`Confirm: ${KINDS[op.kind].verb} ${op.source}`}
                        title={op.status === 'failed' ? 'Try again' : 'Confirm this one'}
                        onClick={() => confirm([op])}
                      >
                        <Check size={16} />
                      </button>
                      <button
                        className={iconButton}
                        disabled={busy}
                        aria-label={`Discard: ${KINDS[op.kind].verb} ${op.source}`}
                        title="Discard this one"
                        onClick={() => discard([op])}
                      >
                        <X size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
                {g.ops.length > SHOWN && (
                  <p className="border-t border-line pt-2 text-[13.5px] text-muted">
                    And {g.ops.length - SHOWN} more like these.
                  </p>
                )}
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

function GrantRow({ grant, rule }: { grant: FileGrant; rule: boolean }): React.JSX.Element {
  const [error, setError] = useState('')
  const set = (p: FilePermission, on: boolean): void => {
    setError('')
    window.api.files
      .setAccess(
        grant.path,
        on ? [...grant.permissions, p] : grant.permissions.filter((x) => x !== p)
      )
      .catch((err) => setError(problem(err)))
  }
  return (
    <li className={`card flex flex-col gap-3 p-5 ${rule ? 'ml-6' : ''}`}>
      <div className="flex items-center gap-2.5">
        {grant.folder === false ? (
          <FileIcon size={17} className="shrink-0 text-muted" />
        ) : (
          <Folder size={17} className="shrink-0 text-accent" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="selectable truncate text-[15px] font-semibold" title={grant.path}>
            {nameOf(grant.path)}
          </h3>
          <p className="selectable truncate text-[12.5px] text-muted" title={grant.path}>
            In {short(parentOf(grant.path))}
          </p>
          <p className="text-[12.5px] text-muted">
            {grant.folder === undefined
              ? 'Nothing is there any more.'
              : rule
                ? 'Rules of its own, inside a shared folder.'
                : grant.folder
                  ? 'Shared, with everything in it.'
                  : 'Shared file.'}
          </p>
        </div>
        <button
          className="pill shrink-0"
          title={
            rule ? 'It follows the folder it is in again' : 'Nothing here can be reached any more'
          }
          onClick={() =>
            void window.api.files.removeGrant(grant.id).catch((err) => setError(problem(err)))
          }
        >
          {rule ? 'Remove rule' : 'Stop sharing'}
        </button>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {FILE_PERMISSIONS.map((p) => (
          <label
            key={p}
            className="flex items-center gap-2 text-[14px]"
            title={PERMISSION_LABELS[p].means}
          >
            <input
              type="checkbox"
              checked={grant.permissions.includes(p)}
              onChange={(e) => set(p, e.target.checked)}
            />
            {PERMISSION_LABELS[p].name}
          </label>
        ))}
      </div>
      {grant.permissions.length === 0 && (
        <p className="text-[13px] text-muted">
          Nothing is allowed: it is hidden from My Computer and the assistant.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13.5px] text-bad">
          {error}
        </p>
      )}
    </li>
  )
}

function Access(): React.JSX.Element {
  const grants = useApp((s) => s.fileGrants)
  const [error, setError] = useState('')
  return (
    <div className={scroller} data-under-reader>
      <div className={column}>
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-[1_1_260px] text-[14.5px] leading-normal text-muted">
            My Computer, its scripts and the assistant reach only what is shared here, and do only
            what is ticked. A new share can be read and nothing more.
          </p>
          <button
            className="pill pill-dark"
            onClick={() => {
              setError('')
              window.api.files.addGrant().catch((err) => setError(problem(err)))
            }}
          >
            <Plus size={15} />
            Share a folder
          </button>
        </div>
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        {grants.length > 0 && (
          <ul className="flex flex-col gap-3">
            {grants.map((g) => (
              <GrantRow key={g.id} grant={g} rule={isRule(g, grants)} />
            ))}
          </ul>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-1 text-[13.5px] leading-snug">
          {FILE_PERMISSIONS.map((p) => (
            <div key={p} className="contents">
              <dt className="font-medium">{PERMISSION_LABELS[p].name}</dt>
              <dd className="text-muted">{PERMISSION_LABELS[p].means}.</dd>
            </div>
          ))}
        </dl>
        <p className="px-1 text-[13.5px] leading-snug text-muted">
          To give one folder or file inside a share different rules, pick it under Files and change
          its switches there. Whatever is allowed, a move, rename or delete is only staged until you
          confirm it, and a delete goes to the Trash.
        </p>
      </div>
    </div>
  )
}

function FilesChat(): React.JSX.Element {
  const items = useApp((s) => s.items)
  const activeId = useApp((s) => s.activeId)
  const busy = useApp((s) => (s.activeId ? s.busy.has(s.activeId) : false))
  const suggestion = useApp((s) => s.suggestion)
  const suggest = useApp((s) => s.suggest)
  const newChat = useApp((s) => s.newChat)
  const setTab = useApp((s) => s.setFilesTab)
  const openSettings = useApp((s) => s.toggleSettings)
  const shared = useApp((s) => s.fileGrants.length > 0)
  const staged = useApp((s) => s.fileOps.length)
  const hasModel = useApp((s) => {
    const p = s.settings!.provider
    return p === 'ollama' || s.settings!.secretsSet[`apiKey.${p}`]
  })
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const mentionable = useMemo<Row[]>(() => items.map((item) => ({ key: item.id, item })), [items])

  // Follow new output unless the user has scrolled up to read.
  useLayoutEffect(() => {
    const el = box.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [items])
  useLayoutEffect(() => {
    pinned.current = true
    const el = box.current
    if (el) el.scrollTop = el.scrollHeight
  }, [activeId])

  const last = items[items.length - 1]
  const thinking =
    busy && last?.kind !== 'assistant' && !(last?.kind === 'tool' && last.status !== 'done')
  const prompts = [
    'What is taking up the most space in ',
    'Tidy my Downloads folder: suggest folders and stage the moves',
    'Find files I have not touched in a year in ',
    'Write a script that every week moves PDFs older than a month from Downloads into Documents/Archive by year'
  ]

  return (
    <>
      {(items.length > 0 || staged > 0) && (
        <div
          data-under-reader
          className="mx-auto flex w-full max-w-3xl items-center gap-2 px-6 pt-3"
        >
          {staged > 0 && (
            <button className="pill pill-fire" onClick={() => setTab('staged')}>
              <TriangleAlert size={15} />
              {staged} staged change{staged === 1 ? '' : 's'} to confirm
            </button>
          )}
          <span className="flex-1" />
          {items.length > 0 && (
            <button className="pill" onClick={newChat}>
              <Plus size={15} />
              New chat
            </button>
          )}
        </div>
      )}
      <div
        ref={box}
        data-under-reader
        className={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {items.length === 0 ? (
          <div className="m-auto w-full max-w-xl px-6">
            <h2 className="text-[28px] leading-tight font-semibold tracking-tight">
              What should happen to your files?
            </h2>
            {!hasModel ? (
              <p className="mt-3 text-[16px] text-muted">
                Add an AI provider key to start.{' '}
                <button className="text-accent hover:underline" onClick={() => openSettings(true)}>
                  Open Settings
                </button>
              </p>
            ) : !shared ? (
              <p className="mt-3 text-[16px] leading-normal text-muted">
                The assistant can only reach folders you share.{' '}
                <button className="text-accent hover:underline" onClick={() => setTab('access')}>
                  Share a folder
                </button>
              </p>
            ) : (
              <>
                <p className="mt-2 text-[15px] leading-normal text-muted">
                  The assistant can look through what you shared, write scripts and stage changes.
                  It cannot move or delete anything itself: you confirm under Staged.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {prompts.map((p) => (
                    <button
                      key={p}
                      className="pill max-w-full backdrop-blur-xl"
                      onClick={() => suggest(p)}
                    >
                      <span className="truncate">{p.endsWith(' ') ? `${p}…` : p}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className={column}>
            {items.map((item) => (
              <Item key={item.id} item={item} />
            ))}
            {thinking && (
              <div className="flex items-center gap-2 text-[14px] text-muted" role="status">
                <span className="working-dot size-1.5 rounded-full bg-ink" />
                Working
              </div>
            )}
          </div>
        )}
      </div>
      <Composer key={suggestion.n} busy={busy} initial={suggestion.text} rows={mentionable} />
    </>
  )
}

function TabButton(props: {
  tab: FilesTab
  label: string
  count?: number
  /** A count that needs the user: shown in orange. */
  urgent?: boolean
}): React.JSX.Element {
  const selected = useApp((s) => s.filesTab === props.tab)
  const setTab = useApp((s) => s.setFilesTab)
  return (
    <button
      role="tab"
      aria-selected={selected}
      className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[14px] font-medium ${selected ? 'bg-bubble text-ink shadow-card' : 'text-muted hover:text-ink'}`}
      onClick={() => setTab(props.tab)}
    >
      {props.label}
      {props.count ? (
        <span
          className={`rounded-full px-1.5 text-[12px] tabular-nums ${props.urgent ? 'bg-fire text-fire-ink' : 'bg-tile text-ink'}`}
        >
          {props.count}
        </span>
      ) : null}
    </button>
  )
}

export default function FilesWorkspace(): React.JSX.Element {
  const tab = useApp((s) => s.filesTab)
  const close = useApp((s) => s.closeFiles)
  const openSettings = useApp((s) => s.toggleSettings)
  const staged = useApp((s) => s.fileOps.length)
  const scripts = useApp((s) => s.fileScripts.length)

  return (
    <main className="relative flex min-h-0 min-w-0 flex-col">
      <header className="drag flex h-14 shrink-0 items-center gap-2 px-5">
        <button
          className={headerButton}
          onClick={close}
          aria-label="Back to updates and chat"
          title="Back to updates and chat"
        >
          <ArrowLeft size={16} />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold">My Computer</h1>
        <button
          className={headerButton}
          onClick={() => openSettings(true)}
          aria-label="Settings"
          title="Settings"
        >
          <SettingsIcon size={16} />
        </button>
      </header>
      <div className="shrink-0 px-5 pb-1">
        <div
          role="tablist"
          aria-label="Parts of My Computer"
          className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-glass p-1 backdrop-blur-xl"
        >
          <TabButton tab="browse" label="Files" />
          <TabButton tab="staged" label="Staged" count={staged} urgent />
          <TabButton tab="scripts" label="Scripts" count={scripts} />
          <TabButton tab="chat" label="Chat" />
          <TabButton tab="access" label="Access" />
          <TabButton tab="settings" label="Settings" />
        </div>
      </div>
      {tab === 'browse' ? (
        <FilesBrowser />
      ) : tab === 'staged' ? (
        <Staged />
      ) : tab === 'scripts' ? (
        <FilesScripts />
      ) : tab === 'chat' ? (
        <FilesChat />
      ) : tab === 'settings' ? (
        <FilesSettings />
      ) : (
        <Access />
      )}
      <Panels />
    </main>
  )
}
