import { ArrowLeft, FolderKanban, Plus, Settings as SettingsIcon } from 'lucide-react'
import { PROJECT_FEATURES, type ProjectFeature, type ProjectView } from '../../../shared/types'
import { useApp } from '../store'
import { Panels } from './Chat'

// Every project as a grid of cards, which takes the right column while it is open. Picking a
// card opens that project's workspace; going back from there returns here.

const headerButton = 'no-drag rounded-full bg-glass p-2.5 text-ink backdrop-blur-xl hover:bg-bubble'

const FEATURE_NAMES: Record<ProjectFeature, string> = {
  todos: 'To Do',
  github: 'GitHub',
  shopping: 'Shopping'
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

function ProjectCard({ project: p }: { project: ProjectView }): React.JSX.Element {
  const openProject = useApp((s) => s.openProject)
  const tasks = useApp((s) => s.todos.filter((t) => t.projectId === p.id && !t.doneAt).length)
  const updates = useApp((s) => s.feed.filter((c) => c.projectId === p.id).length)
  const lists = useApp(
    (s) => s.shopping.filter((l) => l.projectId === p.id && !l.completedAt).length
  )
  const facts = [
    p.features.includes('todos') && tasks > 0 && `${tasks} to do`,
    p.tickets > 0 && count(p.tickets, 'ticket'),
    lists > 0 && count(lists, 'shopping list'),
    p.files > 0 && count(p.files, 'file')
  ].filter(Boolean)

  return (
    <li className="flex">
      <button
        className="group flex min-h-44 w-full flex-col rounded-[var(--radius-tile)] bg-tile p-4 text-left hover:bg-bubble"
        title={`Open ${p.title}`}
        onClick={() => void openProject(p.id)}
      >
        <span className="flex w-full items-center gap-1.5 text-[12.5px] text-muted">
          <FolderKanban size={14} />
          <span className="flex-1 truncate">
            {PROJECT_FEATURES.filter((f) => p.features.includes(f))
              .map((f) => FEATURE_NAMES[f])
              .join(' · ') || 'Project'}
          </span>
          {updates > 0 && (
            <span
              className="shrink-0 rounded-full bg-fire px-1.5 text-[12px] font-medium text-fire-ink tabular-nums"
              title={`${count(updates, 'update')} waiting`}
            >
              {updates}
            </span>
          )}
        </span>
        <span className="mt-2 line-clamp-2 text-[17px] leading-snug font-semibold group-hover:underline">
          {p.title}
        </span>
        {p.description && (
          <span className="mt-1 line-clamp-3 text-[13.5px] leading-normal text-muted">
            {p.description}
          </span>
        )}
        <span className="mt-auto block w-full truncate pt-3 text-[12.5px] text-muted tabular-nums">
          {facts.length > 0 ? facts.join(' · ') : 'Nothing in it yet'}
        </span>
      </button>
    </li>
  )
}

export default function ProjectsScreen(): React.JSX.Element {
  const projects = useApp((s) => s.projects)
  const close = useApp((s) => s.closeProjects)
  const newProject = useApp((s) => s.newProject)
  const openSettings = useApp((s) => s.toggleSettings)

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
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold">Projects</h1>
        <button className="pill pill-dark no-drag shrink-0" onClick={newProject}>
          <Plus size={15} className="shrink-0" />
          New project
        </button>
        <button
          className={headerButton}
          onClick={() => openSettings(true)}
          aria-label="Settings"
          title="Settings"
        >
          <SettingsIcon size={16} />
        </button>
      </header>
      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]"
        data-under-reader
      >
        {projects.length === 0 ? (
          <p className="m-auto max-w-md px-6 text-center text-[15px] leading-normal text-muted">
            No projects yet. A project keeps its To Do lists, its board of tickets, updates and
            chats together, with shopping lists for a general one or servers and a repository for a
            tech one.{' '}
            <button className="font-medium text-accent hover:underline" onClick={newProject}>
              Set one up
            </button>
          </p>
        ) : (
          <ul
            aria-label="Projects"
            className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3 px-6 py-4"
          >
            {projects.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
            <li className="flex">
              <button
                className="flex min-h-44 w-full flex-col items-center justify-center gap-2 rounded-[var(--radius-tile)] border border-dashed border-line text-[14.5px] text-muted hover:bg-glass hover:text-ink"
                onClick={newProject}
              >
                <Plus size={20} />
                New project
              </button>
            </li>
          </ul>
        )}
      </div>
      <Panels />
    </main>
  )
}
