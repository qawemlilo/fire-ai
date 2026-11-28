import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  AtSign,
  ChevronDown,
  ExternalLink,
  FileText,
  GitCommitHorizontal,
  CircleCheck,
  CircleDot,
  GitPullRequest,
  ListPlus,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Upload
} from 'lucide-react'
import type {
  KnowledgeFile,
  Mention,
  PanelResult,
  ProjectFeature,
  ProjectView,
  RepoItem,
  RepoOverview,
  ShoppingList,
  Todo,
  TodoList
} from '../../../shared/types'
import { ago, useCardData, useMinute } from '../glance'
import { estimate, money } from '../shopping'
import { NEW_PROJECT, type ProjectTab, removeTodoList, useApp } from '../store'
import AddToTodoList from './AddToTodoList'
import { Composer, Item, Panels, type Row, UpdateCard } from './Chat'
import ProjectBoard from './ProjectBoard'
import ProjectForm from './ProjectForm'

// A project's workspace, which takes the right column while the project is open: its board
// (ProjectBoard), the update cards filed under it, its chats, its knowledge base and its settings,
// plus the features switched on for it: To Do lists, shopping lists and the repository.

const scroller = 'flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]'
const column = 'mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4'
const headerButton = 'no-drag rounded-full bg-glass p-2.5 text-ink backdrop-blur-xl hover:bg-bubble'
const iconButton = 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-40'

const Note = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <p className="m-auto max-w-md px-6 text-center text-[15px] leading-normal text-muted">
    {children}
  </p>
)

const SettingsLink = ({ children }: { children: React.ReactNode }): React.JSX.Element => {
  const setTab = useApp((s) => s.setProjectTab)
  return (
    <button className="text-accent hover:underline" onClick={() => setTab('settings')}>
      {children}
    </button>
  )
}

/** Puts something on one of the project's To Do lists, once. */
function AddTask(props: {
  projectId: string
  title: string
  url: string
  origin: string
}): React.JSX.Element {
  const [added, setAdded] = useState(false)
  return (
    <AddToTodoList
      variant="icon"
      projectId={props.projectId}
      task={props.title}
      added={added}
      onPick={(to) => {
        setAdded(true)
        void window.api.todos.add({
          title: props.title,
          url: props.url,
          origin: props.origin,
          ...to
        })
      }}
    />
  )
}

/** Hands something to the assistant: it is attached to the next message in the project's chat. */
function AskAbout({ of }: { of: Mention }): React.JSX.Element {
  const mention = useApp((s) => s.mention)
  const setTab = useApp((s) => s.setProjectTab)
  return (
    <button
      className={iconButton}
      aria-label={`Ask the assistant about: ${of.label}`}
      title="Ask the assistant about this"
      onClick={() => {
        mention(of)
        setTab('chat')
      }}
    >
      <AtSign size={16} />
    </button>
  )
}

const OpenLink = ({ url, label }: { url: string; label: string }): React.JSX.Element => (
  <button
    className={iconButton}
    aria-label={label}
    title={label}
    onClick={() => void window.api.openExternal(url)}
  >
    <ExternalLink size={15} />
  </button>
)

/** One To Do list's row: its name and how many tasks are open. Clicking opens the list. */
function TodoTitle({ list: l, todos }: { list: TodoList; todos: Todo[] }): React.JSX.Element {
  const isOpen = useApp((s) => s.todoOpen === l.id)
  const openList = useApp((s) => s.openTodoList)
  const left = todos.filter((t) => !t.doneAt).length
  return (
    <li
      className={`group flex items-center gap-2 rounded-[var(--radius-tile)] px-3.5 py-3 ${isOpen ? 'bg-bubble' : 'bg-tile'}`}
    >
      <button
        className="min-w-0 flex-1 text-left"
        aria-current={isOpen || undefined}
        title="Open this list"
        onClick={() => openList(l.id)}
      >
        <span className="block truncate text-[15px] leading-snug group-hover:underline">
          {l.name}
        </span>
        <span className="block truncate text-[13px] text-muted">
          {todos.length === 0 ? 'Empty' : left === 0 ? 'All done' : `${left} open`}
        </span>
      </button>
      <button
        className="shrink-0 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
        aria-label={`Delete the list: ${l.name}`}
        title="Delete this list"
        onClick={() => removeTodoList(l, todos.length)}
      >
        <Trash2 size={15} />
      </button>
    </li>
  )
}

/** A project's To Do lists, by name. Clicking one opens it over the column. */
function Tasks({ project }: { project: ProjectView }): React.JSX.Element {
  const todos = useApp((s) => s.todos)
  const all = useApp((s) => s.todoLists)
  const openList = useApp((s) => s.openTodoList)
  const lists = all.filter((l) => l.projectId === project.id)
  const [name, setName] = useState('')

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const title = name.trim()
    if (!title) return
    setName('')
    const list = await window.api.todos.createList(project.id, title)
    // Shown once the reload that the new list sets off has it.
    await useApp.getState().loadTodos()
    openList(list.id)
  }

  return (
    <div className={scroller} data-under-reader>
      <div className={column}>
        <form className="flex items-center gap-2" onSubmit={(e) => void create(e)}>
          <input
            value={name}
            maxLength={120}
            autoFocus
            placeholder={`Name a new To Do list for ${project.title}`}
            aria-label="Name for a new To Do list"
            className="min-w-0 flex-1 rounded-full bg-glass px-5 py-2.5 text-[15px] outline-none placeholder:text-muted focus:bg-bubble"
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="submit"
            disabled={!name.trim()}
            aria-label="Create list"
            title="Create list"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-surface disabled:opacity-25"
          >
            <Plus size={18} />
          </button>
        </form>
        {lists.length === 0 ? (
          <p className="px-1 text-[14.5px] leading-normal text-muted">
            No To Do lists yet. Name one above, or ask for a task in the project’s chat.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lists.map((l) => (
              <TodoTitle key={l.id} list={l} todos={todos.filter((t) => t.listId === l.id)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** One shopping list's row: its title and a line about it. Clicking opens the list. */
function ShoppingTitle({ list: l }: { list: ShoppingList }): React.JSX.Element {
  const isOpen = useApp((s) => s.shoppingOpen === l.id)
  const openList = useApp((s) => s.openShopping)
  const left = l.items.filter((i) => !i.doneAt).length
  const { total, priced } = estimate(l)
  return (
    <li
      className={`group flex items-center gap-2 rounded-[var(--radius-tile)] px-3.5 py-3 ${isOpen ? 'bg-bubble' : 'bg-tile'}`}
    >
      <button
        className="min-w-0 flex-1 text-left"
        aria-current={isOpen || undefined}
        title="Open this list"
        onClick={() => openList(l.id)}
      >
        <span
          className={`block truncate text-[15px] leading-snug group-hover:underline ${l.completedAt ? 'text-muted' : ''}`}
        >
          {l.name}
        </span>
        <span className="block truncate text-[13px] text-muted">
          {[
            l.completedAt
              ? `Completed ${new Date(l.completedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
              : l.items.length === 0
                ? 'Empty'
                : `${left} to buy`,
            priced > 0 && `about ${money(total, l.currency)}`,
            l.origin
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </button>
      {l.completedAt ? (
        <button
          className="shrink-0 text-muted opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
          aria-label={`Bring back into use: ${l.name}`}
          title="Bring back into use"
          onClick={() => void window.api.shopping.setCompleted(l.id, false)}
        >
          <ArchiveRestore size={15} />
        </button>
      ) : (
        <button
          className="shrink-0 text-muted opacity-0 group-hover:opacity-100 hover:text-ok focus-visible:opacity-100"
          aria-label={`Mark as completed: ${l.name}`}
          title="Mark as completed and archive"
          onClick={() => void window.api.shopping.setCompleted(l.id, true)}
        >
          <CircleCheck size={16} />
        </button>
      )}
      <button
        className="shrink-0 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
        aria-label={`Delete the list: ${l.name}`}
        title="Delete this list"
        onClick={() => void window.api.shopping.removeList(l.id)}
      >
        <Trash2 size={15} />
      </button>
    </li>
  )
}

/** A project's shopping lists. Clicking one opens it over the column. */
function Shopping({ project }: { project: ProjectView }): React.JSX.Element {
  const lists = useApp((s) => s.shopping)
  const openList = useApp((s) => s.openShopping)
  const [name, setName] = useState('')
  const [showArchive, setShowArchive] = useState(false)
  const mine = lists.filter((l) => l.projectId === project.id)
  const active = mine.filter((l) => !l.completedAt)
  const projects = useApp((s) => s.projects)
  // Lists in use in other projects, which could be moved to this one.
  const others = lists
    .filter((l) => l.projectId !== project.id && !l.completedAt)
    .map((l) => ({ list: l, from: projects.find((p) => p.id === l.projectId)?.title }))
  // Most recently completed first.
  const archived = mine.filter((l) => l.completedAt).sort((a, b) => b.completedAt! - a.completedAt!)

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const title = name.trim()
    if (!title) return
    setName('')
    const list = await window.api.shopping.createList(title, project.id)
    // Shown once the reload that the new list sets off has it.
    await useApp.getState().loadShopping()
    openList(list.id)
  }

  return (
    <div className={scroller} data-under-reader>
      <div className={column}>
        <form className="flex items-center gap-2" onSubmit={(e) => void create(e)}>
          <input
            value={name}
            maxLength={120}
            autoFocus
            placeholder={`Name a new shopping list for ${project.title}`}
            aria-label="Name for a new shopping list"
            className="min-w-0 flex-1 rounded-full bg-glass px-5 py-2.5 text-[15px] outline-none placeholder:text-muted focus:bg-bubble"
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="submit"
            disabled={!name.trim()}
            aria-label="Create list"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-surface disabled:opacity-25"
          >
            <Plus size={18} />
          </button>
        </form>
        {others.length > 0 && (
          <label className="flex w-fit max-w-full items-center gap-1.5 rounded-full bg-glass py-2 pr-2 pl-3.5 text-[13.5px] text-muted backdrop-blur-xl hover:text-ink">
            <ListPlus size={15} className="shrink-0" />
            <select
              className="min-w-0 truncate bg-transparent outline-none"
              aria-label={`Move a shopping list from another project to ${project.title}`}
              value=""
              onChange={(e) => {
                if (e.target.value) void window.api.shopping.setProject(e.target.value, project.id)
              }}
            >
              <option value="">Move a list here…</option>
              {others.map(({ list: l, from }) => (
                <option key={l.id} value={l.id}>
                  {from ? `${l.name} (in ${from})` : l.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {active.length === 0 ? (
          <p className="px-1 text-[14.5px] leading-normal text-muted">
            {archived.length > 0
              ? 'No lists in use. Name a new one above.'
              : 'No shopping lists yet. Name one above, or ask for one in the project’s chat.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {active.map((l) => (
              <ShoppingTitle key={l.id} list={l} />
            ))}
          </ul>
        )}
        {archived.length > 0 && (
          <div>
            <button
              className="flex w-full items-center gap-2 px-1 text-left text-[13.5px] text-muted hover:text-ink"
              aria-expanded={showArchive}
              onClick={() => setShowArchive(!showArchive)}
            >
              <Archive size={15} className="shrink-0" />
              <span className="flex-1">Archive · {archived.length} completed</span>
              <ChevronDown size={16} className={`shrink-0 ${showArchive ? 'rotate-180' : ''}`} />
            </button>
            {showArchive && (
              <ul className="mt-2.5 flex flex-col gap-2">
                {archived.map((l) => (
                  <ShoppingTitle key={l.id} list={l} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** What a panel shows instead of its data, or null when it has data. */
function unavailable<T>(
  result: PanelResult<T> | null,
  what: string,
  connect: React.ReactNode
): React.JSX.Element | null {
  if (!result) return <Note>Loading…</Note>
  if (result.ok) return null
  if (result.reason === 'not-connected') return <Note>{connect}</Note>
  return (
    <Note>
      Could not load {what}. <span className="selectable">{result.message}</span>
    </Note>
  )
}

function Refresh(props: {
  loading: boolean
  onClick: () => void
  label: string
}): React.JSX.Element {
  return (
    <button
      className={iconButton}
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
    >
      <RefreshCw size={15} className={props.loading ? 'animate-spin' : ''} />
    </button>
  )
}

function Updates({ project }: { project: ProjectView }): React.JSX.Element {
  const feed = useApp((s) => s.feed)
  const mine = feed.filter((c) => c.projectId === project.id)
  return (
    <div className={scroller} data-under-reader>
      {mine.length === 0 ? (
        <Note>
          Nothing waiting for this project. New mail, GitHub activity and events that are about it
          are filed here by themselves, and any card in Updates can be filed under it by hand.
        </Note>
      ) : (
        <div className={column}>
          {mine.map((card) => (
            <UpdateCard key={card.id} card={card} />
          ))}
        </div>
      )}
    </div>
  )
}

function RepoRows(props: {
  items: RepoItem[]
  kind: 'pull request' | 'issue'
  repo: string
  projectId: string
}): React.JSX.Element {
  return (
    <ul className="mt-3 flex flex-col gap-2">
      {props.items.map((i) => (
        <li
          key={i.number}
          className="flex items-start gap-1 rounded-[var(--radius-tile)] bg-tile py-2.5 pr-2 pl-4"
        >
          <div className="min-w-0 flex-1 py-0.5">
            <p className="selectable text-[15px] leading-snug">
              {i.title}
              {i.draft && <span className="ml-2 text-[12.5px] text-muted">Draft</span>}
            </p>
            <p className="mt-0.5 truncate text-[12.5px] text-muted">
              #{i.number}
              {i.author && ` · ${i.author}`} · {ago(Date.parse(i.updatedAt))}
              {i.labels.length > 0 && ` · ${i.labels.join(', ')}`}
            </p>
          </div>
          <AskAbout
            of={{
              id: `github:${props.repo}#${i.number}`,
              label: `${props.repo}#${i.number}: ${i.title}`,
              text: `The ${props.kind} ${props.repo}#${i.number} on GitHub: "${i.title}"${i.author ? `, opened by ${i.author}` : ''}.\nLink: ${i.url}`
            }}
          />
          <AddTask
            projectId={props.projectId}
            title={`${props.kind === 'issue' ? 'Resolve' : 'Review'} #${i.number}: ${i.title}`}
            url={i.url}
            origin={`GitHub · ${props.repo}#${i.number}`}
          />
          <OpenLink url={i.url} label="Open on GitHub" />
        </li>
      ))}
    </ul>
  )
}

const fileSize = (bytes: number): string =>
  bytes < 1000
    ? `${bytes} B`
    : bytes < 1_000_000
      ? `${Math.round(bytes / 1000)} KB`
      : `${(bytes / 1_000_000).toFixed(1)} MB`

/** The project's knowledge base: files about it, kept by the app for its chats to read. */
function Knowledge({ project }: { project: ProjectView }): React.JSX.Element {
  const [files, setFiles] = useState<KnowledgeFile[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [over, setOver] = useState(false)
  useMinute()

  // Read again whenever the number of files changes, here or through another window.
  useEffect(() => {
    let current = true
    window.api.projects
      .files(project.id)
      .then((list) => current && setFiles(list))
      .catch(() => current && setFiles([]))
    return () => {
      current = false
    }
  }, [project.id, project.files])

  /** Adds the files at these paths, or without paths the ones picked in a dialog. */
  const add = (paths?: string[]): void => {
    setBusy(true)
    setProblems([])
    window.api.projects
      .addFiles(project.id, paths)
      .then((res) => setProblems(res.problems))
      .catch((err) => setProblems([err instanceof Error ? err.message : String(err)]))
      .finally(() => setBusy(false))
  }

  return (
    <div
      className={scroller}
      data-under-reader
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(false)
        const paths = Array.from(e.dataTransfer.files)
          .map((f) => window.api.chat.droppedPath(f))
          .filter(Boolean)
        if (paths.length) add(paths)
      }}
    >
      <div className={column}>
        <section className={`card p-5 ${over ? 'ring-2 ring-[var(--fire)]' : ''}`}>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-[16px] font-medium">Knowledge base</h3>
              <p className="mt-1 text-[13.5px] leading-snug text-muted">
                Files about this project: briefs, specifications, contracts, notes. The assistant
                searches and reads them in the project’s chats. The app keeps its own copy of each.
              </p>
            </div>
            <button className="pill pill-dark shrink-0" disabled={busy} onClick={() => add()}>
              <Upload size={15} />
              {busy ? 'Adding…' : 'Add files'}
            </button>
          </div>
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
          {files && files.length === 0 && (
            <p className="mt-4 rounded-[14px] bg-tile px-3.5 py-6 text-center text-[14px] text-muted">
              No files yet. Add some, or drop them here.
            </p>
          )}
          {files && files.length > 0 && (
            <ul className="mt-3 flex flex-col">
              {files.map((f) => (
                <li key={f.id} className="flex items-center gap-1 rounded-[12px] hover:bg-tile">
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left"
                    title="Open the file"
                    onClick={() =>
                      void window.api.projects
                        .openFile(f.id)
                        .catch((err) =>
                          setProblems([err instanceof Error ? err.message : String(err)])
                        )
                    }
                  >
                    <FileText size={17} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px]">{f.name}</span>
                      <span className="block text-[12.5px] text-muted">
                        {fileSize(f.bytes)} · {ago(f.addedAt)}
                        {f.chars === 0 && ' · no text the assistant can read'}
                        {f.email && ` · from the email “${f.email.subject}”`}
                      </span>
                    </span>
                  </button>
                  <button
                    className={`${iconButton} mr-1 hover:text-bad`}
                    aria-label={`Remove ${f.name} from the knowledge base`}
                    title="Remove from the knowledge base"
                    onClick={() => {
                      if (window.confirm(`Remove "${f.name}" from the knowledge base?`)) {
                        void window.api.projects.removeFile(f.id)
                      }
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function Repository({ project }: { project: ProjectView }): React.JSX.Element {
  const openSettings = useApp((s) => s.toggleSettings)
  const load = useCallback(() => window.api.projects.repo(project.id), [project.id])
  const { result, loading, reload } = useCardData<RepoOverview>(load)
  if (!project.github) {
    return (
      <div className={scroller}>
        <Note>
          No repository yet. <SettingsLink>Add the project’s GitHub repository</SettingsLink>.
        </Note>
      </div>
    )
  }
  const missing = unavailable(
    result,
    project.github,
    <>
      <button className="text-accent hover:underline" onClick={() => openSettings(true)}>
        Connect GitHub in Settings
      </button>{' '}
      to see {project.github}.
    </>
  )
  if (missing || !result?.ok) return <div className={scroller}>{missing}</div>
  const repo = result.data
  const heading = (icon: React.ReactNode, text: string, n: number): React.JSX.Element => (
    <h3 className="flex items-center gap-2 text-[16px] font-medium">
      {icon}
      {text}
      <span className="text-[13px] font-normal text-muted tabular-nums">{n}</span>
    </h3>
  )
  return (
    <div className={scroller} data-under-reader>
      <div className={column}>
        <div className="flex items-center gap-1 px-1 text-[13.5px] text-muted">
          <span className="min-w-0 flex-1 truncate">
            <span className="text-ink">{repo.repo}</span> · {repo.defaultBranch}
            {repo.description && ` · ${repo.description}`}
          </span>
          <Refresh loading={loading} onClick={reload} label="Fetch the repository again" />
          <OpenLink url={repo.url} label="Open the repository on GitHub" />
        </div>
        <section className="card p-5">
          {heading(<GitPullRequest size={17} />, 'Open pull requests', repo.pulls.length)}
          {repo.pulls.length > 0 && (
            <RepoRows
              items={repo.pulls}
              kind="pull request"
              repo={repo.repo}
              projectId={project.id}
            />
          )}
        </section>
        <section className="card p-5">
          {heading(<CircleDot size={17} />, 'Open issues', repo.issues.length)}
          {repo.issues.length > 0 && (
            <RepoRows items={repo.issues} kind="issue" repo={repo.repo} projectId={project.id} />
          )}
        </section>
        <section className="card p-5">
          {heading(<GitCommitHorizontal size={17} />, 'Latest commits', repo.commits.length)}
          <ul className="mt-3 flex flex-col">
            {repo.commits.map((c) => (
              <li key={c.sha}>
                <button
                  className="flex w-full items-baseline gap-3 rounded-[12px] px-2 py-1.5 text-left hover:bg-tile"
                  title="Open on GitHub"
                  onClick={() => void window.api.openExternal(c.url)}
                >
                  <span className="shrink-0 font-mono text-[12.5px] text-muted">
                    {c.sha.slice(0, 7)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14.5px]">{c.message}</span>
                  <span className="shrink-0 text-[12.5px] text-muted">
                    {[c.author, c.date && ago(Date.parse(c.date))].filter(Boolean).join(' · ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}

function ChatStarters({ project }: { project: ProjectView }): React.JSX.Element {
  const suggest = useApp((s) => s.suggest)
  const hasModel = useApp((s) => {
    const p = s.settings!.provider
    return p === 'ollama' || s.settings!.secretsSet[`apiKey.${p}`]
  })
  const openSettings = useApp((s) => s.toggleSettings)
  const lists = useApp((s) => s.shopping.some((l) => l.projectId === project.id))
  const prompts = [
    'Where does this project stand?',
    ...(project.features.includes('todos') ? ['What should I do next?'] : []),
    ...(project.features.includes('shopping')
      ? [lists ? 'What is still left to buy?' : 'Make a shopping list for this project']
      : []),
    ...(project.tickets ? ['Which tickets should I pick up next?'] : []),
    ...(project.files ? ['What does the knowledge base say about this project?'] : []),
    ...(project.github ? ['What changed in the repository this week?'] : []),
    ...(project.production ? ['Check the production logs for errors from today'] : []),
    ...(project.staging ? ['Is staging up to date with the main branch?'] : [])
  ]
  return (
    <div className="m-auto w-full max-w-xl px-6">
      <h2 className="text-[28px] leading-tight font-semibold tracking-tight">
        What needs doing on {project.title}?
      </h2>
      {!hasModel ? (
        <p className="mt-3 text-[16px] text-muted">
          Add an AI provider key to start.{' '}
          <button className="text-accent hover:underline" onClick={() => openSettings(true)}>
            Open Settings
          </button>
        </p>
      ) : (
        <>
          <p className="mt-2 text-[15px] leading-normal text-muted">
            Chats here know the project:{' '}
            {[
              'its description',
              project.features.includes('todos') && 'tasks',
              'board',
              project.features.includes('shopping') && 'shopping lists',
              project.features.includes('github') && 'repository, servers',
              'updates'
            ]
              .filter(Boolean)
              .join(', ')}{' '}
            and knowledge base.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {prompts.map((p) => (
              <button key={p} className="pill backdrop-blur-xl" onClick={() => suggest(p)}>
                {p}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function ProjectChat({ project }: { project: ProjectView }): React.JSX.Element {
  const items = useApp((s) => s.items)
  const feed = useApp((s) => s.feed)
  const activeId = useApp((s) => s.activeId)
  const busy = useApp((s) => (s.activeId ? s.busy.has(s.activeId) : false))
  const conversations = useApp((s) => s.conversations)
  const openChat = useApp((s) => s.openChat)
  const removeChat = useApp((s) => s.removeChat)
  const newChat = useApp((s) => s.newProjectChat)
  const suggestion = useApp((s) => s.suggestion)
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const chats = conversations.filter((c) => c.projectId === project.id)
  const active = chats.find((c) => c.id === activeId)

  // Typing "@" finds the project's update cards and this chat's messages.
  const mentionable = useMemo<Row[]>(
    () => [
      ...feed.filter((c) => c.projectId === project.id).map((card) => ({ key: card.id, card })),
      ...items.map((item) => ({ key: item.id, item }))
    ],
    [feed, items, project.id]
  )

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

  return (
    <>
      {chats.length > 0 && (
        <div
          data-under-reader
          className="mx-auto flex w-full max-w-3xl items-center gap-1 px-6 pt-3"
        >
          <select
            className="min-w-0 flex-1 truncate rounded-full bg-glass px-4 py-2 text-[14px] outline-none"
            aria-label="This project's chats"
            value={active?.id ?? ''}
            onChange={(e) => (e.target.value ? void openChat(e.target.value) : newChat())}
          >
            <option value="">New chat</option>
            {chats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} · {ago(c.updatedAt)}
              </option>
            ))}
          </select>
          {active && (
            <button
              className={iconButton}
              aria-label={`Delete chat ${active.title}`}
              title="Delete this chat"
              onClick={() => void removeChat(active.id)}
            >
              <Trash2 size={15} />
            </button>
          )}
          <button className={iconButton} aria-label="New chat" title="New chat" onClick={newChat}>
            <Plus size={17} />
          </button>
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
          <ChatStarters project={project} />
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
  tab: ProjectTab
  label: React.ReactNode
  title?: string
  count?: number
  /** The tab on show, which is not the one last picked when this project has no such tab. */
  shown: ProjectTab
}): React.JSX.Element {
  const selected = props.shown === props.tab
  const setTab = useApp((s) => s.setProjectTab)
  return (
    <button
      role="tab"
      aria-selected={selected}
      aria-label={props.title}
      title={props.title}
      className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[14px] font-medium ${selected ? 'bg-bubble text-ink shadow-card' : 'text-muted hover:text-ink'}`}
      onClick={() => setTab(props.tab)}
    >
      {props.label}
      {props.count ? (
        <span className="rounded-full bg-tile px-1.5 text-[12px] text-ink tabular-nums">
          {props.count}
        </span>
      ) : null}
    </button>
  )
}

const SiteLink = ({ label, url }: { label: string; url: string }): React.JSX.Element => (
  <button
    className="no-drag flex shrink-0 items-center gap-1.5 rounded-full bg-glass px-3.5 py-2 text-[13.5px] font-medium backdrop-blur-xl hover:bg-bubble"
    title={url}
    onClick={() => void window.api.openExternal(url)}
  >
    {label}
    <ExternalLink size={13} className="text-muted" />
  </button>
)

/** The tabs that show only while their feature is switched on for the project. */
const FEATURE_TABS: Partial<Record<ProjectTab, ProjectFeature>> = {
  todos: 'todos',
  shopping: 'shopping',
  github: 'github'
}

/** `id` is a project's id, or `NEW_PROJECT` while one is being set up. */
export default function ProjectWorkspace({ id }: { id: string }): React.JSX.Element {
  const project = useApp((s) => s.projects.find((p) => p.id === id))
  const picked = useApp((s) => s.projectTab)
  // The tab last picked may be of a feature this project does not have; then the board shows.
  const feature = FEATURE_TABS[picked]
  const tab = project && feature && !project.features.includes(feature) ? 'board' : picked
  const lists = useApp((s) => s.shopping.filter((l) => l.projectId === id && !l.completedAt).length)
  const close = useApp((s) => s.closeProject)
  // Opened from the grid of projects, the way back leads there.
  const back = useApp((s) => (s.projectsOpen ? 'Back to projects' : 'Back to updates and chat'))
  const openSettings = useApp((s) => s.toggleSettings)
  const tasks = useApp((s) => s.todos.filter((t) => t.projectId === id && !t.doneAt).length)
  const updates = useApp((s) => s.feed.filter((c) => c.projectId === id).length)

  let body: React.ReactNode
  if (!project) {
    body = (
      <div className={scroller} data-under-reader>
        {id === NEW_PROJECT ? <ProjectForm /> : <Note>This project no longer exists.</Note>}
      </div>
    )
  } else if (tab === 'todos') body = <Tasks project={project} />
  else if (tab === 'shopping') body = <Shopping project={project} />
  else if (tab === 'board') body = <ProjectBoard project={project} />
  else if (tab === 'updates') body = <Updates project={project} />
  else if (tab === 'chat') body = <ProjectChat project={project} />
  else if (tab === 'knowledge') body = <Knowledge project={project} />
  else if (tab === 'github') body = <Repository project={project} />
  else {
    body = (
      <div className={scroller} data-under-reader>
        <ProjectForm project={project} />
      </div>
    )
  }

  return (
    <main className="relative flex min-h-0 min-w-0 flex-col">
      <header className="drag flex h-14 shrink-0 items-center gap-2 px-5">
        <button className={headerButton} onClick={close} aria-label={back} title={back}>
          <ArrowLeft size={16} />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold">
          {project?.title ?? 'New project'}
        </h1>
        {project?.stagingUrl && <SiteLink label="Staging" url={project.stagingUrl} />}
        {project?.productionUrl && <SiteLink label="Production" url={project.productionUrl} />}
        <button
          className={headerButton}
          onClick={() => openSettings(true)}
          aria-label="Settings"
          title="Settings"
        >
          <SettingsIcon size={16} />
        </button>
      </header>
      {project && (
        <div className="shrink-0 px-5 pb-1">
          <div
            role="tablist"
            aria-label={`${project.title}: parts of the project`}
            className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-glass p-1 backdrop-blur-xl"
          >
            <TabButton shown={tab} tab="board" label="Workspace" count={project.tickets} />
            <TabButton shown={tab} tab="updates" label="Updates" count={updates} />
            <TabButton shown={tab} tab="chat" label="Chat" />
            <TabButton shown={tab} tab="knowledge" label="Knowledge" count={project.files} />
            {project.features.includes('todos') && (
              <TabButton shown={tab} tab="todos" label="To Do" count={tasks} />
            )}
            {project.features.includes('shopping') && (
              <TabButton shown={tab} tab="shopping" label="Shopping" count={lists} />
            )}
            {project.features.includes('github') && (
              <TabButton shown={tab} tab="github" label="GitHub" />
            )}
            <TabButton
              shown={tab}
              tab="settings"
              label={<SlidersHorizontal size={16} />}
              title="Project settings"
            />
          </div>
        </div>
      )}
      {body}
      <Panels />
    </main>
  )
}
