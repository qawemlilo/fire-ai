import { useEffect, useRef, useState } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import type { Todo, TodoList } from '../../../shared/types'
import { removeTodoList, useApp } from '../store'

// One To Do list, opened from its title on its project's To Do tab. Like a shopping list it is a
// panel over the right column, showing that list alone: its name, which can be changed in place,
// and its tasks.

const iconButton = 'rounded-full p-2 text-muted hover:bg-line hover:text-ink'

function TodoRow({ todo }: { todo: Todo }): React.JSX.Element {
  const setDone = useApp((s) => s.setTodoDone)
  const remove = useApp((s) => s.removeTodo)
  const done = Boolean(todo.doneAt)
  const text = (
    <>
      <span className={`block text-[15px] leading-snug ${done ? 'text-muted line-through' : ''}`}>
        {todo.title}
      </span>
      {todo.origin && <span className="block truncate text-[13px] text-muted">{todo.origin}</span>}
    </>
  )
  return (
    <li className="group flex items-start gap-3 rounded-[var(--radius-tile)] bg-tile px-3.5 py-3">
      <button
        role="checkbox"
        aria-checked={done}
        aria-label={`${done ? 'Mark as not done' : 'Check off'}: ${todo.title}`}
        title={done ? 'Mark as not done' : 'Check off'}
        className={`mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border ${done ? 'border-ok bg-ok text-surface' : 'border-muted hover:border-ink'}`}
        onClick={() => void setDone(todo.id, !done)}
      >
        {done && <Check size={12} strokeWidth={3} />}
      </button>
      {todo.url ? (
        <button
          className="min-w-0 flex-1 text-left hover:underline"
          title="Open what this task is about"
          onClick={() => void window.api.openExternal(todo.url!)}
        >
          {text}
        </button>
      ) : (
        <span className="selectable min-w-0 flex-1">{text}</span>
      )}
      <button
        className="mt-0.5 shrink-0 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
        aria-label={`Remove task: ${todo.title}`}
        title="Remove"
        onClick={() => void remove(todo.id)}
      >
        <X size={15} />
      </button>
    </li>
  )
}

function Panel({ list }: { list: TodoList }): React.JSX.Element {
  const close = useApp((s) => s.closeTodoList)
  const add = useApp((s) => s.addTodo)
  const todos = useApp((s) => s.todos).filter((t) => t.listId === list.id)
  const project = useApp((s) => s.projects.find((p) => p.id === list.projectId)?.title)
  const [text, setText] = useState('')
  /** The name while it is being edited; null otherwise, when the list's own name shows. */
  const [draft, setDraft] = useState<string | null>(null)
  // True once the panel has finished sliding in and fully covers what is under it.
  const [settled, setSettled] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const open = todos.filter((t) => !t.doneAt).length

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Escape in a box being typed in belongs to that box.
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const submit = (e: React.FormEvent): void => {
    e.preventDefault()
    const title = text.trim()
    if (!title) return
    setText('')
    void add(title, list.id)
  }
  const rename = (): void => {
    const to = draft?.trim()
    setDraft(null)
    if (to && to !== list.name) void window.api.todos.renameList(list.id, to)
  }

  return (
    // Starts below the header so the tabs and window buttons stay in reach.
    <div className="no-drag absolute inset-x-0 top-14 bottom-0 z-[5] overflow-hidden px-3 pb-3">
      <div
        ref={panel}
        role="dialog"
        aria-label={`To Do list: ${list.name}`}
        tabIndex={-1}
        data-reader-settled={settled || undefined}
        className="reader flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card outline-none"
        onAnimationEnd={(e) => e.target === e.currentTarget && setSettled(true)}
      >
        <header className="flex shrink-0 items-start gap-2 pt-5 pr-3 pb-3 pl-8">
          <div className="min-w-0 flex-1">
            <input
              value={draft ?? list.name}
              maxLength={120}
              aria-label="Name of this To Do list"
              title="Rename"
              className="-mx-2 block w-full min-w-0 truncate rounded-md bg-transparent px-2 text-[21px] leading-tight font-semibold outline-none hover:bg-line/60 focus:bg-bubble"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  // Blur after the edit is dropped, so nothing is saved.
                  const input = e.currentTarget
                  setDraft(null)
                  setTimeout(() => input.blur())
                }
              }}
            />
            <p className="mt-0.5 truncate text-[13.5px] text-muted">
              {[
                project,
                `${todos.length} task${todos.length === 1 ? '' : 's'}`,
                todos.length > 0 && `${open} open`
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <button
            className={`${iconButton} hover:text-bad`}
            aria-label="Delete this list"
            title="Delete this list"
            onClick={() => {
              if (removeTodoList(list, todos.length)) close()
            }}
          >
            <Trash2 size={17} />
          </button>
          <button
            className={iconButton}
            aria-label="Close the list"
            title="Close (Esc)"
            onClick={close}
          >
            <X size={18} />
          </button>
        </header>

        <div className="reader-scroll min-h-0 flex-1 overflow-y-auto bg-surface px-8 pb-6">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            <form className="flex items-center gap-2" onSubmit={submit}>
              <input
                value={text}
                maxLength={300}
                autoFocus
                placeholder={`Add a task to ${list.name}`}
                aria-label={`Add a task to ${list.name}`}
                className="min-w-0 flex-1 rounded-full bg-tile px-5 py-2.5 text-[15px] outline-none placeholder:text-muted focus:bg-bubble"
                onChange={(e) => setText(e.target.value)}
              />
              <button
                type="submit"
                disabled={!text.trim()}
                aria-label="Add task"
                className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-surface disabled:opacity-25"
              >
                <Plus size={18} />
              </button>
            </form>
            {todos.length === 0 ? (
              <p className="px-1 text-[14.5px] text-muted">Nothing on this list yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {todos.map((t) => (
                  <TodoRow key={t.id} todo={t} />
                ))}
              </ul>
            )}
            {todos.some((t) => t.doneAt) && (
              <p className="px-1 text-[12.5px] text-muted">Checked tasks clear tomorrow.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function TodoPanel(): React.JSX.Element | null {
  const list = useApp((s) => s.todoLists.find((l) => l.id === s.todoOpen))
  return list ? <Panel key={list.id} list={list} /> : null
}
