import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  AlignLeft,
  AtSign,
  Bold,
  Code,
  ExternalLink,
  FileText,
  Heading,
  Italic,
  Link,
  List,
  ListChecks,
  Paperclip,
  Plus,
  Quote,
  Trash2,
  ImageOff,
  X
} from 'lucide-react'
import {
  attachmentUrl,
  type AttachmentsAdded,
  type BoardList,
  type ProjectView,
  type Ticket
} from '../../../shared/types'
import { size } from '../files'
import { ago, useMinute } from '../glance'
import { useApp } from '../store'
import AddToTodoList from './AddToTodoList'

// Project management: a project's board. Lists side by side, tickets in them, all kept in the
// app, so it works with no connection. Lists are dragged by their heading to reorder them;
// tickets are dragged within a list or to another. A ticket opens to be edited: its
// description is Markdown, and pictures and other files can be attached to it.

/** What is being dragged. A drag's own data cannot be read until it is dropped. */
let dragging: { kind: 'ticket' | 'list'; id: string } | null = null

/** Where a drop would land: before that ticket or list, or at the end with null. */
type TicketDrop = { listId: string; before: string | null }
type ListDrop = { before: string | null }

const message = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

const input =
  'w-full rounded-[12px] bg-bubble px-3 py-2 text-[14.5px] outline-none placeholder:text-muted'
const smallButton = 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-30'

/** A line of text typed in place: Enter keeps it, Escape or leaving it empty gives up. */
function QuickAdd(props: {
  label: string
  placeholder: string
  /** Stays open after each one, for adding several in a row. */
  onAdd: (text: string) => void
  className?: string
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const add = (): boolean => {
    const value = text.trim()
    if (!value) return false
    props.onAdd(value)
    setText('')
    return true
  }
  if (!open) {
    return (
      <button
        className={`flex w-full items-center gap-1.5 rounded-[12px] px-2.5 py-2 text-left text-[14px] text-muted hover:bg-bubble hover:text-ink ${props.className ?? ''}`}
        onClick={() => setOpen(true)}
      >
        <Plus size={15} />
        {props.label}
      </button>
    )
  }
  return (
    <form
      className={props.className}
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <input
        autoFocus
        value={text}
        maxLength={500}
        placeholder={props.placeholder}
        aria-label={props.label}
        className={input}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            setText('')
            setOpen(false)
          }
        }}
        onBlur={() => {
          add()
          setOpen(false)
        }}
      />
    </form>
  )
}

function TicketCard(props: {
  ticket: Ticket
  held: boolean
  now: Date
  onOpen: () => void
  onHold: (held: boolean) => void
}): React.JSX.Element {
  const { ticket: t } = props
  const due = t.due ? new Date(t.due) : null
  const late = due !== null && !t.dueDone && due.getTime() < props.now.getTime()
  const cover = t.attachments.find((f) => f.image)
  const hasMeta = Boolean(
    t.description || due || t.url || t.labels.length > 0 || t.attachments.length > 0
  )
  return (
    <li
      data-ticket={t.id}
      role="button"
      tabIndex={0}
      draggable
      aria-label={`Ticket: ${t.title}`}
      className={`cursor-grab rounded-[14px] bg-bubble px-3 py-2.5 shadow-card outline-none focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing ${props.held ? 'opacity-40' : ''}`}
      onClick={props.onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          props.onOpen()
        }
      }}
      onDragStart={(e) => {
        e.stopPropagation()
        dragging = { kind: 'ticket', id: t.id }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', t.url ? `${t.title}\n${t.url}` : t.title)
        props.onHold(true)
      }}
      onDragEnd={() => props.onHold(false)}
    >
      {cover && (
        <img
          src={attachmentUrl(cover.id)}
          alt=""
          draggable={false}
          loading="lazy"
          className="mb-2 max-h-36 w-full rounded-[9px] object-cover"
        />
      )}
      <p className="text-[14.5px] leading-snug break-words">{t.title}</p>
      {hasMeta && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
          {t.description && <AlignLeft size={13} aria-label="Has a description" />}
          {t.attachments.length > 0 && (
            <span className="flex items-center gap-0.5" title="Attached files">
              <Paperclip size={12} /> {t.attachments.length}
            </span>
          )}
          {due && (
            <span className={late ? 'font-medium text-bad' : t.dueDone ? 'line-through' : ''}>
              Due {due.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            </span>
          )}
          {t.labels.map((l, i) => (
            <span key={i} className="rounded-full bg-tile px-1.5 py-0.5">
              {l.name}
            </span>
          ))}
          {t.url && <span>Trello</span>}
        </p>
      )}
    </li>
  )
}

/**
 * A picture in a description. One that cannot be shown (a picture on Trello that only someone
 * signed in there can open, or one deleted there) says so in place of a broken picture.
 */
function Picture(props: { src?: string; alt?: string }): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  if (failed || !props.src) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-[10px] bg-surface px-2.5 py-1.5 text-[13px] text-muted">
        <ImageOff size={14} className="shrink-0" />
        {props.alt ? `${props.alt} is not available` : 'Picture not available'}
      </span>
    )
  }
  return (
    <img
      src={props.src}
      alt={props.alt ?? ''}
      className="max-h-96 rounded-[10px]"
      draggable={false}
      onError={() => setFailed(true)}
    />
  )
}

/**
 * Markdown as the app shows it: links open in the browser, and a picture may be one of the
 * ticket's own files (`attachment://file/<id>`), as in a description saved from Trello.
 */
const Rendered = ({ text }: { text: string }): React.JSX.Element => (
  <div className="reply prose selectable max-w-none">
    <Markdown
      remarkPlugins={[remarkGfm]}
      urlTransform={(url) =>
        /^attachment:\/\/file\/[0-9a-f-]{36}$/.test(url) ? url : defaultUrlTransform(url)
      }
      components={{
        a: (props) => <a {...props} target="_blank" rel="noreferrer" />,
        img: ({ src, alt }) => <Picture src={src} alt={alt} />
      }}
    >
      {text}
    </Markdown>
  </div>
)

/** A button of the description's toolbar: marks around the selection, or with no `after` at the start of each line. */
interface Tool {
  label: string
  icon: React.ReactNode
  mark: string
  after?: string
  /** With Command, the key that does the same. */
  key?: string
}
const tools: Tool[] = [
  { label: 'Bold', icon: <Bold size={15} />, mark: '**', after: '**', key: 'b' },
  { label: 'Italic', icon: <Italic size={15} />, mark: '_', after: '_', key: 'i' },
  { label: 'Heading', icon: <Heading size={15} />, mark: '## ' },
  { label: 'List', icon: <List size={15} />, mark: '- ' },
  { label: 'Checklist', icon: <ListChecks size={15} />, mark: '- [ ] ' },
  { label: 'Quote', icon: <Quote size={15} />, mark: '> ' },
  { label: 'Code', icon: <Code size={15} />, mark: '`', after: '`' },
  { label: 'Link', icon: <Link size={15} />, mark: '[', after: '](https://)', key: 'k' }
]

/**
 * A ticket's description: Markdown, written in a text box with buttons for the common marks,
 * and shown as it reads. Clicking the shown text goes back to writing.
 */
function Description(props: {
  value: string
  onChange: (value: string) => void
}): React.JSX.Element {
  const { value, onChange } = props
  const [writing, setWriting] = useState(!value.trim())
  const area = useRef<HTMLTextAreaElement>(null)

  /** Replaces characters a..b and leaves from..to selected. */
  const edit = (a: number, b: number, text: string, from: number, to: number): void => {
    onChange(value.slice(0, a) + text + value.slice(b))
    requestAnimationFrame(() => {
      area.current?.focus()
      area.current?.setSelectionRange(from, to)
    })
  }
  /** Puts marks around the selection, or around a word to type over when nothing is selected. */
  const wrap = (before: string, after: string, word: string): void => {
    const el = area.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    const picked = value.slice(a, b) || word
    edit(a, b, before + picked + after, a + before.length, a + before.length + picked.length)
  }
  /** Starts each selected line with a mark, or takes it off when every line already has it. */
  const lines = (mark: string): void => {
    const el = area.current
    if (!el) return
    const a = value.lastIndexOf('\n', el.selectionStart - 1) + 1
    const end = value.indexOf('\n', el.selectionEnd)
    const b = end < 0 ? value.length : end
    const picked = value.slice(a, b).split('\n')
    const marked = picked.every((l) => l.startsWith(mark))
    const next = picked.map((l) => (marked ? l.slice(mark.length) : mark + l)).join('\n')
    edit(a, b, next, a, a + next.length)
  }
  const run = (tool: Tool): void => {
    if (tool.after === undefined) lines(tool.mark)
    else wrap(tool.mark, tool.after, tool.label.toLowerCase())
  }
  const tab = (on: boolean): string =>
    `rounded-full px-2.5 py-1 text-[12.5px] font-medium ${on ? 'bg-bubble text-ink shadow-card' : 'text-muted hover:text-ink'}`

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-8 items-center gap-0.5">
        <span className="mr-auto text-[13px] text-muted">Description</span>
        {writing &&
          tools.map((t) => (
            <button
              key={t.label}
              type="button"
              className={smallButton}
              aria-label={t.label}
              title={t.label}
              // Keeps the selection in the text box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(t)}
            >
              {t.icon}
            </button>
          ))}
        <div className="ml-2 flex gap-0.5 rounded-full bg-tile p-0.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={writing}
            className={tab(writing)}
            onClick={() => setWriting(true)}
          >
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!writing}
            className={tab(!writing)}
            onClick={() => setWriting(false)}
          >
            Preview
          </button>
        </div>
      </div>
      {writing ? (
        <textarea
          ref={area}
          value={value}
          rows={9}
          aria-label="Description, as Markdown"
          placeholder="Add a description. Markdown works: **bold**, lists, links, `code`."
          className={`${input} resize-y bg-tile font-mono text-[13.5px] leading-normal`}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (!(e.metaKey || e.ctrlKey)) return
            const tool = tools.find((x) => x.key === e.key.toLowerCase())
            if (tool) {
              e.preventDefault()
              run(tool)
            }
          }}
        />
      ) : (
        <div
          className="min-h-24 cursor-text rounded-[12px] bg-tile px-3.5 py-3"
          title="Click to edit"
          onClick={(e) => {
            // A click on a link follows it; one that ends a selection is left alone.
            if ((e.target as HTMLElement).closest('a') || window.getSelection()?.toString()) return
            setWriting(true)
          }}
        >
          {value.trim() ? (
            <Rendered text={value} />
          ) : (
            <p className="text-[14.5px] text-muted">No description yet.</p>
          )}
        </div>
      )}
    </div>
  )
}

/** The files on a ticket: pictures as thumbnails, the rest by name. Each opens in its own app. */
function Attachments(props: {
  ticket: Ticket
  busy: boolean
  problems: string[]
  onPick: () => void
}): React.JSX.Element {
  const { ticket: t } = props
  const open = (id: string): void => void window.api.projects.openAttachment(id).catch(() => {})
  const remove = (id: string, name: string): void => {
    if (window.confirm(`Remove "${name}" from the ticket?`)) {
      void window.api.projects.removeAttachment(id)
    }
  }
  const pictures = t.attachments.filter((f) => f.image)
  const others = t.attachments.filter((f) => !f.image)
  const removeButton = (id: string, name: string, extra: string): React.JSX.Element => (
    <button
      type="button"
      className={`rounded-full p-1 ${extra}`}
      aria-label={`Remove the file: ${name}`}
      title="Remove"
      onClick={() => remove(id, name)}
    >
      <X size={13} />
    </button>
  )
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="mr-auto text-[13px] text-muted">
          Attachments{t.attachments.length > 0 ? ` · ${t.attachments.length}` : ''}
        </span>
        <button type="button" className="pill py-1.5 text-[13px]" onClick={props.onPick}>
          <Paperclip size={13} /> {props.busy ? 'Attaching…' : 'Attach files'}
        </button>
      </div>
      {t.attachments.length === 0 && (
        <p className="text-[13px] text-muted">
          Drop pictures or other files here, paste a picture, or choose Attach files.
        </p>
      )}
      {pictures.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {pictures.map((f) => (
            <li key={f.id} className="group relative">
              <button
                type="button"
                className="block aspect-[4/3] w-full overflow-hidden rounded-[12px] bg-tile"
                title={`${f.name} · ${size(f.bytes)}`}
                aria-label={`Open the picture: ${f.name}`}
                onClick={() => open(f.id)}
              >
                <img
                  src={attachmentUrl(f.id)}
                  alt={f.name}
                  draggable={false}
                  loading="lazy"
                  className="size-full object-cover"
                />
              </button>
              {removeButton(
                f.id,
                f.name,
                'absolute top-1 right-1 bg-black/55 text-white opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {others.map((f) => (
            <li
              key={f.id}
              className="flex items-center gap-2 rounded-[12px] bg-tile py-1 pr-1.5 pl-3"
            >
              <FileText size={15} className="shrink-0 text-muted" />
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left text-[14px] hover:underline"
                title="Open"
                onClick={() => open(f.id)}
              >
                {f.name}
              </button>
              <span className="shrink-0 text-[12.5px] text-muted tabular-nums">
                {size(f.bytes)}
              </span>
              {removeButton(f.id, f.name, 'text-muted hover:text-ink')}
            </li>
          ))}
        </ul>
      )}
      {props.problems.map((p, i) => (
        <p key={i} className="selectable text-[13px] text-bad" role="alert">
          {p}
        </p>
      ))}
    </div>
  )
}

/** A ticket opened: its title and description to edit, its files, its list, and what to do with it. */
function TicketDialog(props: {
  ticket: Ticket
  lists: BoardList[]
  project: ProjectView
  onMove: (listId: string) => void
  onClose: () => void
}): React.JSX.Element {
  const { ticket: t, lists, project, onClose } = props
  const [title, setTitle] = useState(t.title)
  const [description, setDescription] = useState(t.description ?? '')
  const [tasked, setTasked] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [over, setOver] = useState(false)
  const mention = useApp((s) => s.mention)
  const setTab = useApp((s) => s.setProjectTab)
  const list = lists.find((l) => l.id === t.listId)
  const changed = title.trim() !== t.title || description.trim() !== (t.description ?? '')

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  /** Attaches files; what comes back says which could not be taken. */
  const attach = (adding: Promise<AttachmentsAdded>[]): void => {
    setAttaching(true)
    setProblems([])
    void Promise.all(
      adding.map((a) => a.catch((err: unknown) => ({ added: 0, problems: [message(err)] })))
    )
      .then((results) => setProblems(results.flatMap((r) => r.problems)))
      .finally(() => setAttaching(false))
  }
  /** Files dropped or pasted: those from this Mac by their path, the rest (a copied picture) by what is in them. */
  const take = (files: File[]): void => {
    const paths: string[] = []
    const loose: File[] = []
    for (const f of files) {
      const path = window.api.chat.droppedPath(f)
      if (path) paths.push(path)
      else loose.push(f)
    }
    attach([
      ...(paths.length > 0 ? [window.api.projects.attachFiles(t.id, paths)] : []),
      ...loose.map(async (f) =>
        window.api.projects.attachData(t.id, f.name || 'Pasted file', await f.arrayBuffer())
      )
    ])
  }

  const save = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!title.trim()) return
    if (changed) void window.api.projects.updateTicket(t.id, { title, description })
    onClose()
  }
  const ask = (): void => {
    mention({
      id: `ticket:${t.id}`,
      label: `Ticket: ${t.title}`,
      text: [
        `A ticket on the board of the project "${project.title}", in the list "${list?.name ?? ''}".`,
        `Ticket id: ${t.id}`,
        `Title: ${t.title}`,
        t.description && `Description: ${t.description.slice(0, 2500)}`,
        t.due && `Due: ${t.due}`,
        t.labels.length > 0 && `Labels: ${t.labels.map((l) => l.name).join(', ')}`,
        t.attachments.length > 0 &&
          `Attached files: ${t.attachments.map((f) => f.name).join(', ')}`,
        t.url && `Saved from Trello: ${t.url}`
      ]
        .filter(Boolean)
        .join('\n')
    })
    setTab('chat')
    onClose()
  }
  const remove = (): void => {
    if (!window.confirm(`Delete the ticket "${t.title}"?`)) return
    void window.api.projects.removeTicket(t.id)
    onClose()
  }

  return (
    <div
      className="no-drag fixed inset-0 z-30 grid place-items-center bg-black/40 p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={`Ticket: ${t.title}`}
        className={`flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border bg-surface shadow-2xl ${over ? 'border-accent ring-2 ring-accent' : 'border-line'}`}
        onSubmit={save}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setOver(false)
          take([...e.dataTransfer.files])
        }}
        onPaste={(e) => {
          // A copied picture or file is attached; copied text goes where it was pasted.
          if (e.clipboardData.files.length === 0) return
          e.preventDefault()
          take([...e.clipboardData.files])
        }}
      >
        <header className="flex items-center gap-3 border-b border-line px-6 py-3">
          <h2 className="min-w-0 flex-1 text-[15px] font-semibold">Ticket</h2>
          <button
            type="button"
            className="rounded p-1 text-muted hover:text-ink"
            onClick={onClose}
            aria-label="Close the ticket"
          >
            <X size={17} />
          </button>
        </header>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 py-4">
          <input
            autoFocus
            value={title}
            maxLength={500}
            aria-label="Title"
            placeholder="Title"
            className={`${input} bg-tile text-[15.5px] font-medium`}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Description value={description} onChange={setDescription} />
          <Attachments
            ticket={t}
            busy={attaching}
            problems={problems}
            onPick={() => attach([window.api.projects.attachFiles(t.id)])}
          />
          <label className="flex items-center gap-3 text-[14px] text-muted">
            List
            <select
              value={t.listId}
              className="min-w-0 flex-1 rounded-[12px] bg-tile px-3 py-2 text-[14.5px] text-ink outline-none"
              onChange={(e) => props.onMove(e.target.value)}
            >
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          {t.url && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
              <button
                type="button"
                className="flex items-center gap-1 text-accent hover:underline"
                onClick={() => void window.api.openExternal(t.url!)}
              >
                Open in Trello <ExternalLink size={13} />
              </button>
              {t.exportedAt && (
                <span title={new Date(t.exportedAt).toLocaleString()}>
                  Saved from Trello {ago(t.exportedAt).toLowerCase()}
                </span>
              )}
              {t.closed && <span>Archived there</span>}
              {t.due && (
                <span>
                  Due{' '}
                  {new Date(t.due).toLocaleDateString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric'
                  })}
                  {t.dueDone ? ' (done)' : ''}
                </span>
              )}
              {t.labels.map((l, i) => (
                <span key={i} className="rounded-full bg-tile px-2 py-0.5">
                  {l.name}
                </span>
              ))}
            </p>
          )}
        </div>
        <footer className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-3">
          <button type="button" className="pill" onClick={ask} title="Ask the assistant about this">
            <AtSign size={14} /> Ask
          </button>
          <AddToTodoList
            variant="pill"
            projectId={project.id}
            task={t.title}
            added={tasked}
            onPick={(to) => {
              setTasked(true)
              void window.api.todos.add({
                title: t.title,
                url: t.url,
                origin: `Ticket · ${list?.name ?? project.title}`,
                ...to
              })
            }}
          />
          <button type="button" className="pill" onClick={remove}>
            <Trash2 size={14} /> Delete
          </button>
          <span className="flex-1" />
          <button type="submit" className="pill pill-dark" disabled={!title.trim()}>
            {changed ? 'Save' : 'Done'}
          </button>
        </footer>
      </form>
    </div>
  )
}

function ListHeading(props: {
  list: BoardList
  only: boolean
  onHold: (held: boolean) => void
}): React.JSX.Element {
  const { list } = props
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(list.name)
  const column = useRef<HTMLElement | null>(null)

  const rename = (): void => {
    setEditing(false)
    const next = name.trim()
    if (next && next !== list.name) void window.api.projects.renameList(list.id, next)
    else setName(list.name)
  }
  const remove = (): void => {
    const n = list.tickets.length
    if (
      n > 0 &&
      !window.confirm(
        `Delete the list "${list.name}" and the ${n === 1 ? 'ticket' : `${n} tickets`} in it?`
      )
    ) {
      return
    }
    void window.api.projects.removeList(list.id)
  }

  return (
    <header
      ref={column}
      draggable={!editing}
      className={`group flex items-center gap-1 px-1.5 pb-2 ${editing ? '' : 'cursor-grab active:cursor-grabbing'}`}
      onDragStart={(e) => {
        dragging = { kind: 'list', id: list.id }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', list.name)
        // The whole list follows the pointer, not just its heading.
        const whole = column.current?.parentElement
        if (whole) {
          const box = whole.getBoundingClientRect()
          e.dataTransfer.setDragImage(whole, e.clientX - box.left, e.clientY - box.top)
        }
        props.onHold(true)
      }}
      onDragEnd={() => props.onHold(false)}
    >
      {editing ? (
        <input
          autoFocus
          value={name}
          maxLength={80}
          aria-label="List name"
          className={`${input} py-1 font-medium`}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') rename()
            if (e.key === 'Escape') {
              setName(list.name)
              setEditing(false)
            }
          }}
        />
      ) : (
        <>
          <button
            className="min-w-0 truncate rounded px-1 py-1 text-left text-[14.5px] font-semibold"
            title="Rename the list"
            onClick={() => {
              setName(list.name)
              setEditing(true)
            }}
          >
            {list.name}
          </button>
          <span className="flex-1 text-[12.5px] text-muted tabular-nums">
            {list.tickets.length}
          </span>
          <button
            className={`${smallButton} opacity-0 group-focus-within:opacity-100 group-hover:opacity-100`}
            disabled={props.only}
            aria-label={`Delete the list: ${list.name}`}
            title={props.only ? 'A board needs at least one list' : 'Delete the list'}
            onClick={remove}
          >
            <Trash2 size={14} />
          </button>
        </>
      )}
    </header>
  )
}

/** The line that shows where a dragged ticket would land. */
const TicketGap = (): React.JSX.Element => (
  <li aria-hidden className="-my-[3px] h-[2px] shrink-0 rounded-full bg-accent" />
)

/** The line that shows where a dragged list would land. */
const ListGap = (): React.JSX.Element => (
  <div aria-hidden className="-mx-[5px] w-[2px] shrink-0 self-stretch rounded-full bg-accent" />
)

export default function ProjectBoard({ project }: { project: ProjectView }): React.JSX.Element {
  const [lists, setLists] = useState<BoardList[] | null>(null)
  const [error, setError] = useState('')
  const [held, setHeld] = useState<string | null>(null)
  const [ticketDrop, setTicketDrop] = useState<TicketDrop | null>(null)
  const [listDrop, setListDrop] = useState<ListDrop | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const now = useMinute()

  const load = useCallback(() => {
    window.api.projects
      .board(project.id)
      .then((next) => {
        setLists(next)
        setError('')
      })
      .catch((err: unknown) => setError(message(err)))
  }, [project.id])
  useEffect(load, [load])
  // A ticket saved from Chrome or added by the assistant shows straight away.
  useEffect(() => window.api.projects.onChanged(load), [load])

  /** Runs a change to the board; if it fails, says why and shows the board as it really is. */
  const change = (what: Promise<void>): void => {
    what.catch((err: unknown) => {
      setError(message(err))
      load()
    })
  }

  const hold = (id: string) => (on: boolean) => {
    setHeld(on ? id : null)
    if (!on) {
      dragging = null
      setTicketDrop(null)
      setListDrop(null)
    }
  }

  if (!lists) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <p className="m-auto max-w-md px-6 text-center text-[15px] text-muted">
          {error ? `Could not load the board. ${error}` : 'Loading…'}
        </p>
      </div>
    )
  }

  /** Puts a ticket in a list before another ticket, or at the end; shown at once, then saved. */
  const moveTicket = (id: string, listId: string, before: string | null): void => {
    if (before === id) return
    const moving = lists.flatMap((l) => l.tickets).find((t) => t.id === id)
    const target = lists.find((l) => l.id === listId)
    if (!moving || !target) return
    const rest = target.tickets.filter((t) => t.id !== id)
    const found = before ? rest.findIndex((t) => t.id === before) : -1
    const index = found < 0 ? rest.length : found
    if (moving.listId === listId && target.tickets[index]?.id === id) return
    setLists(
      lists.map((l) => {
        const without = l.tickets.filter((t) => t.id !== id)
        if (l.id !== listId) return { ...l, tickets: without }
        return {
          ...l,
          tickets: [...without.slice(0, index), { ...moving, listId }, ...without.slice(index)]
        }
      })
    )
    change(window.api.projects.moveTicket(id, listId, index))
  }

  const moveList = (id: string, before: string | null): void => {
    if (before === id) return
    const moving = lists.find((l) => l.id === id)
    if (!moving) return
    const rest = lists.filter((l) => l.id !== id)
    const found = before ? rest.findIndex((l) => l.id === before) : -1
    const index = found < 0 ? rest.length : found
    if (lists[index]?.id === id) return
    setLists([...rest.slice(0, index), moving, ...rest.slice(index)])
    change(window.api.projects.moveList(id, index))
  }

  /** Works out where what is being dragged would land in or beside this list. */
  const over = (e: React.DragEvent<HTMLElement>, list: BoardList, at: number): void => {
    if (!dragging) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragging.kind === 'list') {
      const box = e.currentTarget.getBoundingClientRect()
      const after = e.clientX > box.left + box.width / 2
      const before = after ? (lists[at + 1]?.id ?? null) : list.id
      if (listDrop?.before !== before || !listDrop) setListDrop({ before })
      return
    }
    // Before the first ticket whose middle is below the pointer.
    let before: string | null = null
    for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-ticket]')) {
      const box = el.getBoundingClientRect()
      if (e.clientY < box.top + box.height / 2) {
        before = el.dataset.ticket ?? null
        break
      }
    }
    if (ticketDrop?.listId !== list.id || ticketDrop.before !== before) {
      setTicketDrop({ listId: list.id, before })
    }
  }

  const drop = (e: React.DragEvent): void => {
    e.preventDefault()
    const what = dragging
    if (what?.kind === 'ticket' && ticketDrop) {
      moveTicket(what.id, ticketDrop.listId, ticketDrop.before)
    } else if (what?.kind === 'list' && listDrop) {
      moveList(what.id, listDrop.before)
    }
    dragging = null
    setHeld(null)
    setTicketDrop(null)
    setListDrop(null)
  }

  const all = lists.flatMap((l) => l.tickets)
  const open = all.find((t) => t.id === opened)

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-under-reader>
      {error && (
        <p className="selectable px-6 pt-2 text-[13.5px] text-bad" role="alert">
          {error}
        </p>
      )}
      {all.length === 0 && (
        <p className="px-6 pt-3 text-[13.5px] leading-normal text-muted">
          Add tickets below and drag them from list to list as the work moves on. To bring one in
          from Trello, right-click the open card in Chrome and choose FireAI, then a project and a
          list.
        </p>
      )}
      <div
        className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto px-5 pt-3 pb-5"
        onDragOver={(e) => {
          // Between two lists, a drop still lands where the line last showed.
          if (dragging && (ticketDrop || listDrop)) e.preventDefault()
        }}
        onDrop={drop}
        onDragLeave={(e) => {
          // Left the board altogether, not just moved from one part of it to another.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setTicketDrop(null)
            setListDrop(null)
          }
        }}
      >
        {lists.map((list, at) => (
          <div key={list.id} className="contents">
            {listDrop?.before === list.id && <ListGap />}
            <section
              aria-label={`List: ${list.name}`}
              className={`flex max-h-full w-[272px] shrink-0 flex-col rounded-[22px] bg-glass p-2.5 backdrop-blur-xl ${held === list.id ? 'opacity-40' : ''}`}
              onDragOver={(e) => over(e, list, at)}
            >
              <ListHeading list={list} only={lists.length === 1} onHold={hold(list.id)} />
              <ul className="flex min-h-2 flex-col gap-2 overflow-y-auto px-0.5 pb-1">
                {list.tickets.map((t) => (
                  <Fragment key={t.id}>
                    {ticketDrop?.listId === list.id && ticketDrop.before === t.id && <TicketGap />}
                    <TicketCard
                      ticket={t}
                      held={held === t.id}
                      now={now}
                      onOpen={() => setOpened(t.id)}
                      onHold={hold(t.id)}
                    />
                  </Fragment>
                ))}
                {ticketDrop?.listId === list.id && ticketDrop.before === null && <TicketGap />}
              </ul>
              <QuickAdd
                label="Add a ticket"
                placeholder="What needs doing?"
                className="mt-1"
                onAdd={(title) => change(window.api.projects.addTicket(list.id, title))}
              />
            </section>
          </div>
        ))}
        {listDrop && listDrop.before === null && <ListGap />}
        <div className="w-[272px] shrink-0 rounded-[22px] bg-glass p-2.5 backdrop-blur-xl">
          <QuickAdd
            label="Add a list"
            placeholder="Name of the list"
            onAdd={(name) => change(window.api.projects.addList(project.id, name))}
          />
        </div>
      </div>
      {open && (
        <TicketDialog
          key={open.id}
          ticket={open}
          lists={lists}
          project={project}
          onMove={(listId) => moveTicket(open.id, listId, null)}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  )
}
