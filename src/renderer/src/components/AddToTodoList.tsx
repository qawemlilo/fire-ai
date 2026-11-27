import { Check, ListPlus } from 'lucide-react'
import { type TodoTarget, useApp } from '../store'

/**
 * Offers to put a task on a To Do list. Tasks live on the named lists of projects, so with
 * `projectId` the choice is among that project's lists, and without it among every project's.
 * With one list to choose from it is a plain button; with more, a menu of them. Shows nothing
 * while there is no list anywhere to add to.
 */
export default function AddToTodoList(props: {
  projectId?: string
  /** What the task says, for the control's label. */
  task: string
  added: boolean
  variant: 'pill' | 'icon'
  onPick(to: TodoTarget): void
}): React.JSX.Element | null {
  const { projectId, task, added, variant, onPick } = props
  // Only projects with To Do switched on take tasks.
  const projects = useApp((s) => s.projects).filter((p) => p.features.includes('todos'))
  const all = useApp((s) => s.todoLists)
  const inProject = projectId !== undefined && projects.some((p) => p.id === projectId)
  const lists = all.filter((l) =>
    inProject ? l.projectId === projectId : projects.some((p) => p.id === l.projectId)
  )
  if (!inProject && lists.length === 0) return null

  const icon = added ? <Check size={16} /> : <ListPlus size={16} />
  const text = added ? 'Added to To Do list' : 'Add to To Do list'
  const shape =
    variant === 'pill'
      ? 'pill'
      : 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-40'
  const label = `Add to a To Do list: ${task}`

  if (added || lists.length <= 1) {
    const only = lists[0]
    const where = only
      ? `“${only.name}”${inProject ? '' : ` in ${projects.find((p) => p.id === only.projectId)?.title}`}`
      : ''
    return (
      <button
        type="button"
        className={shape}
        disabled={added}
        aria-label={label}
        title={added ? text : where ? `Add to ${where}` : text}
        onClick={() => onPick(only ? { listId: only.id } : { projectId: projectId! })}
      >
        {icon}
        {variant === 'pill' && text}
      </button>
    )
  }

  const option = (l: (typeof lists)[number]): React.JSX.Element => (
    <option key={l.id} value={l.id}>
      {l.name}
    </option>
  )
  return (
    <label className={`relative ${shape}`} title="Pick the To Do list to add this to">
      {icon}
      {variant === 'pill' && text}
      {/* The menu is the system's own, laid invisibly over the button. */}
      <select
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        aria-label={label}
        value=""
        onChange={(e) => {
          if (e.target.value) onPick({ listId: e.target.value })
        }}
      >
        <option value="">Add to…</option>
        {inProject
          ? lists.map(option)
          : projects.map((p) => {
              const mine = lists.filter((l) => l.projectId === p.id)
              return mine.length > 0 ? (
                <optgroup key={p.id} label={p.title}>
                  {mine.map(option)}
                </optgroup>
              ) : null
            })}
      </select>
    </label>
  )
}
