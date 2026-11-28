import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowUp,
  AtSign,
  AlarmClock,
  BellOff,
  CalendarClock,
  Check,
  ChevronDown,
  ExternalLink,
  FolderKanban,
  GitPullRequest,
  History,
  Mail,
  MoreHorizontal,
  Paperclip,
  PenLine,
  Pencil,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  X,
  Zap
} from 'lucide-react'
import type { ChatItem, FeedAction, FeedCard, Mention, PickedFile } from '../../../shared/types'
import { subjectStartsWith } from '../../../shared/types'
import logo from '../assets/logo.svg'
import { confirmClearChats, MAX_MENTIONS, type Tab, useApp } from '../store'
import AddToTodoList from './AddToTodoList'
import Attachments from './Attachments'
import Automation from './Automation'
import EmailText from './EmailText'
import Library from './Library'
import Reader from './Reader'
import BookmarksPanel from './BookmarksPanel'
import NewsHistoryPanel from './NewsHistoryPanel'
import EventPanel from './EventPanel'
import ReminderPanel from './ReminderPanel'
import ShoppingPanel from './ShoppingPanel'
import TodoPanel from './TodoPanel'

type ToolItem = Extract<ChatItem, { kind: 'tool' }>

/** The exact content of an action, shown for the user to confirm before it happens. */
function ApprovalCard({ item }: { item: ToolItem }): React.JSX.Element {
  const approval = item.approval!
  const decide = (ok: boolean): void => void window.api.chat.resolveApproval(item.id, ok)
  return (
    <div className="card max-w-[36rem] bg-bubble p-5 shadow-card">
      <div className="text-[17px] font-semibold">{approval.title}</div>
      <dl className="selectable mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[14px]">
        {approval.fields.map((f) => (
          <div key={f.label} className="contents">
            <dt className="text-muted">{f.label}</dt>
            <dd className="min-w-0 break-words">{f.value}</dd>
          </div>
        ))}
      </dl>
      {approval.body && (
        <pre className="selectable mt-3 max-h-64 overflow-y-auto rounded-[var(--radius-tile)] bg-tile px-4 py-3 font-sans text-[14px] leading-relaxed whitespace-pre-wrap">
          {approval.body}
        </pre>
      )}
      {approval.link && (
        <button
          className="mt-3 flex items-center gap-1.5 text-[14px] font-medium text-accent hover:underline"
          onClick={() => void window.api.openExternal(approval.link!.url)}
        >
          <ExternalLink size={14} />
          {approval.link.label}
        </button>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="pill pill-fire" onClick={() => decide(true)}>
          <TriangleAlert size={15} />
          {approval.confirmLabel}
        </button>
        <button className="pill" onClick={() => decide(false)}>
          Don’t do this
        </button>
      </div>
    </div>
  )
}

/**
 * A question from the assistant with its answers as buttons. Clicking one sends it as the
 * user's next message; with `multiple`, options are ticked and then confirmed together.
 * Typing an answer in the message box works as well.
 */
function QuestionCard({ item }: { item: ToolItem }): React.JSX.Element {
  const question = item.question!
  const send = useApp((s) => s.send)
  const busy = useApp((s) => (s.activeId ? s.busy.has(s.activeId) : false))
  // The user's next message after the question is its answer, however it was given.
  const answer = useApp((s) => {
    const at = s.items.findIndex((i) => i.id === item.id)
    const next = s.items.slice(at + 1).find((i) => i.kind === 'user')
    return at >= 0 && next?.kind === 'user' ? next.text : null
  })
  const [picked, setPicked] = useState<string[]>([])
  const answered = answer !== null
  const chosen = (label: string): boolean =>
    answered ? answer === label || answer.split(', ').includes(label) : picked.includes(label)

  const pick = (label: string): void => {
    if (!question.multiple) void send(label)
    else setPicked(chosen(label) ? picked.filter((p) => p !== label) : [...picked, label])
  }

  return (
    <div className="card max-w-[36rem] bg-bubble p-5 shadow-card">
      <div className="text-[16px] leading-snug font-semibold">{question.text}</div>
      {question.multiple && !answered && (
        <div className="mt-1 text-[13px] text-muted">Pick one or more.</div>
      )}
      <div className="mt-3 flex flex-col gap-2" role="group" aria-label={question.text}>
        {question.options.map((o) => (
          <button
            key={o.label}
            disabled={answered || busy}
            aria-pressed={chosen(o.label)}
            className={`flex items-center gap-3 rounded-[var(--radius-tile)] px-4 py-2.5 text-left text-[14.5px] ${chosen(o.label) ? 'bg-ink text-surface' : 'bg-tile'} ${answered && !chosen(o.label) ? 'opacity-45' : ''} ${answered || busy ? '' : 'hover:brightness-95'}`}
            onClick={() => pick(o.label)}
          >
            {question.multiple && (
              <span
                className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border ${chosen(o.label) ? 'border-surface' : 'border-muted'}`}
              >
                {chosen(o.label) && <Check size={12} strokeWidth={3} />}
              </span>
            )}
            <span className="min-w-0">
              <span className="block font-medium">{o.label}</span>
              {o.detail && <span className="block text-[13px] opacity-70">{o.detail}</span>}
            </span>
          </button>
        ))}
      </div>
      {question.multiple && !answered && (
        <button
          className="pill pill-dark mt-4"
          disabled={picked.length === 0 || busy}
          onClick={() =>
            // In the order shown, not the order ticked.
            void send(
              question.options
                .map((o) => o.label)
                .filter((l) => picked.includes(l))
                .join(', ')
            )
          }
        >
          Confirm
        </button>
      )}
    </div>
  )
}

function ToolRow({ item }: { item: ToolItem }): React.JSX.Element {
  if (item.status === 'awaiting' && item.approval) return <ApprovalCard item={item} />
  if (item.question && item.status !== 'error') return <QuestionCard item={item} />
  const mark = {
    running: <span className="working-dot size-1.5 rounded-full bg-ink" />,
    awaiting: <span className="size-1.5 rounded-full bg-fire" />,
    done: <Check size={14} className="text-ok" />,
    error: <TriangleAlert size={14} className="text-bad" />,
    declined: <X size={14} className="text-muted" />
  }[item.status]
  return (
    <div className="flex w-fit max-w-full items-center gap-2 rounded-full bg-glass px-3.5 py-1.5 text-[13.5px] text-muted backdrop-blur-xl">
      <span className="flex w-3.5 shrink-0 justify-center">{mark}</span>
      <span className="min-w-0 truncate">{item.label}</span>
      {item.detail && (
        <span className={`shrink-0 ${item.status === 'error' ? 'text-bad' : 'text-ink'}`}>
          {item.status === 'error' ? `Failed: ${item.detail}` : item.detail}
        </span>
      )}
    </div>
  )
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s)

/** How a message or card is handed to the assistant when mentioned; null if it cannot be. */
function mentionOf(row: Row): Mention | null {
  if ('card' in row) {
    const { card } = row
    const source = SOURCES[card.source].name
    const link = card.actions.find((a) => a.kind === 'open')?.value
    return {
      id: card.id,
      label: `${source}: ${card.title}`,
      text: [
        `${source}${card.meta ? ` · ${card.meta}` : ''}`,
        `Title: ${card.title}`,
        card.body,
        card.attachments?.length &&
          `Attachments: ${card.attachments.map((a) => a.name).join(', ')}`,
        link && `Link: ${link}`
      ]
        .filter(Boolean)
        .join('\n')
    }
  }
  const { item } = row
  if ((item.kind !== 'user' && item.kind !== 'assistant') || !item.text.trim()) return null
  const mine = item.kind === 'user'
  return {
    id: item.id,
    label: `${mine ? 'You' : 'FireAI'}: ${clip(item.text.replace(/\s+/g, ' ').trim(), 60)}`,
    text: `${mine ? 'The user' : 'The assistant'} wrote earlier:\n${item.text}`
  }
}

function MentionChip(props: { label: string; onRemove?: () => void }): React.JSX.Element {
  return (
    <span className="flex max-w-64 items-center gap-1 rounded-full bg-tile py-1 pr-2.5 pl-2 text-[13px]">
      <AtSign size={12} className="shrink-0 text-muted" />
      <span className="min-w-0 truncate">{props.label}</span>
      {props.onRemove && (
        <button
          className="-mr-1 shrink-0 rounded-full p-0.5 text-muted hover:text-ink"
          aria-label={`Remove mention: ${props.label}`}
          onClick={props.onRemove}
        >
          <X size={12} />
        </button>
      )}
    </span>
  )
}

/** The most files one message carries; the main process holds to the same number. */
const MAX_FILES = 5

/** A file attached to a message: in the message box, where it can be taken off, or in the chat. */
function FileChip(props: {
  name: string
  note?: string
  bad?: boolean
  onRemove?: () => void
}): React.JSX.Element {
  return (
    <span
      className="flex max-w-64 items-center gap-1 rounded-full bg-tile py-1 pr-2.5 pl-2 text-[13px]"
      title={props.note ? `${props.name}: ${props.note}` : props.name}
    >
      {props.bad ? (
        <TriangleAlert size={12} className="shrink-0 text-bad" />
      ) : (
        <Paperclip size={12} className="shrink-0 text-muted" />
      )}
      <span className="min-w-0 truncate">{props.name}</span>
      {props.onRemove && (
        <button
          className="-mr-1 shrink-0 rounded-full p-0.5 text-muted hover:text-ink"
          aria-label={`Remove file: ${props.name}`}
          onClick={props.onRemove}
        >
          <X size={12} />
        </button>
      )}
    </span>
  )
}

/** Adds a message or card to the message box as a mention. */
function MentionButton(props: { of: Mention; className?: string }): React.JSX.Element {
  const mention = useApp((s) => s.mention)
  return (
    <button
      className={`shrink-0 rounded-full p-1 text-muted hover:text-ink ${props.className ?? ''}`}
      aria-label={`Mention in your message: ${props.of.label}`}
      title="Mention in your message"
      onClick={() => mention(props.of)}
    >
      <AtSign size={16} />
    </button>
  )
}

const onHover = 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'

export function Item({ item }: { item: ChatItem }): React.JSX.Element {
  const mention = mentionOf({ key: item.id, item })
  switch (item.kind) {
    case 'user':
      return (
        <div className="group ml-auto flex max-w-[82%] items-center gap-1.5">
          {mention && <MentionButton of={mention} className={onHover} />}
          <div className="selectable min-w-0 rounded-[24px] bg-glass px-5 py-3.5 text-[15.5px] leading-normal backdrop-blur-xl">
            {item.mentions && item.mentions.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {item.mentions.map((m) => (
                  <MentionChip key={m.id} label={m.label} />
                ))}
              </div>
            )}
            {item.attachments && item.attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {item.attachments.map((f, n) => (
                  <FileChip
                    key={n}
                    name={f.name}
                    bad={Boolean(f.problem)}
                    note={
                      f.problem
                        ? `could not be read. ${f.problem}`
                        : f.fileId
                          ? 'added to the project’s knowledge base'
                          : undefined
                    }
                  />
                ))}
              </div>
            )}
            {item.text && <div className="whitespace-pre-wrap">{item.text}</div>}
          </div>
        </div>
      )
    case 'assistant':
      return (
        <div className="group flex max-w-full items-center gap-1.5">
          <div className="w-fit max-w-full min-w-0 rounded-[24px] bg-bubble px-5 py-4 shadow-card">
            <div className="reply prose selectable">
              <Markdown
                remarkPlugins={[remarkGfm]}
                components={{ a: (props) => <a {...props} target="_blank" rel="noreferrer" /> }}
              >
                {item.text}
              </Markdown>
            </div>
          </div>
          {mention && <MentionButton of={mention} className={onHover} />}
        </div>
      )
    case 'tool':
      return <ToolRow item={item} />
    case 'error':
      return (
        <div className="selectable flex w-fit max-w-[36rem] gap-2.5 rounded-[20px] bg-bubble px-4 py-3 text-[14px] shadow-card">
          <TriangleAlert size={17} className="mt-0.5 shrink-0 text-bad" />
          <span>{item.text}</span>
        </div>
      )
  }
}

const SOURCES: Record<FeedCard['source'], { icon: React.ReactNode; name: string }> = {
  gmail: { icon: <Mail size={15} />, name: 'Email' },
  github: { icon: <GitPullRequest size={15} />, name: 'GitHub' },
  calendar: { icon: <CalendarClock size={15} />, name: 'Calendar' },
  draft: { icon: <PenLine size={15} />, name: 'Draft' },
  reminder: { icon: <AlarmClock size={15} />, name: 'Reminder' }
}

/**
 * The email behind a card, as it was sent: a link that fetches the text when first opened and
 * shows it under the summary. The email is only ever text; EmailText lays that text out as
 * paragraphs, lists, quotes and links.
 */
function OriginalEmail({ card }: { card: FeedCard }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  /** The email's text once fetched, or why it could not be. */
  const [loaded, setLoaded] = useState<{ text?: string; error?: string }>()
  const toggle = (): void => {
    setOpen(!open)
    if (open || loaded?.text !== undefined) return
    setLoaded(undefined)
    window.api.feed
      .original(card.id)
      .then((text) => setLoaded({ text }))
      .catch((err) =>
        setLoaded({
          error: String(err instanceof Error ? err.message : err).replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            ''
          )
        })
      )
  }
  return (
    <div className="mt-2">
      <button
        className="flex items-center gap-1 text-[13.5px] font-medium text-accent hover:underline"
        aria-expanded={open}
        onClick={toggle}
      >
        <ChevronDown size={15} className={open ? 'rotate-180' : ''} aria-hidden />
        {open ? 'Hide original email' : 'Show original email'}
      </button>
      {open && (
        <div
          className="selectable mt-2 max-h-80 overflow-y-auto rounded-[var(--radius-tile)] bg-tile px-4 py-3 text-[14px] leading-relaxed break-words"
          aria-live="polite"
        >
          {!loaded && <span className="text-muted">Loading the email…</span>}
          {loaded?.error && <span className="text-muted">{loaded.error}</span>}
          {loaded?.text !== undefined &&
            (loaded.text.trim() ? (
              <EmailText text={loaded.text} />
            ) : (
              <span className="text-muted">This email has no text.</span>
            ))}
        </div>
      )}
    </div>
  )
}

/** Something new the app noticed, with buttons for what to do about it. */
/**
 * A guess at the part of a subject that its sender repeats: what comes before the first colon,
 * dash or bar ("Station Offline" in "Station Offline: HUN1"), or else the whole subject.
 */
function subjectLead(subject: string): string {
  const lead = /^(.{3,}?)(:| [-–—|] )/.exec(subject.trim())?.[1]
  // "Re" and "Fwd" say nothing about what the email is.
  return lead && !/^(re|fwd?|aw|sv)$/i.test(lead) ? lead : subject.trim()
}

/** Which project a card is filed under, and the way to change it. Shown once there are projects. */
function CardProject({ card }: { card: FeedCard }): React.JSX.Element | null {
  const projects = useApp((s) => s.projects)
  const fileCard = useApp((s) => s.fileCard)
  if (projects.length === 0) return null
  const filed = projects.some((p) => p.id === card.projectId)
  return (
    <label
      className={`ml-auto flex max-w-48 items-center gap-1.5 rounded-full py-1 pr-1 pl-3 text-[13px] ${filed ? 'bg-tile text-ink' : 'text-muted hover:text-ink'}`}
      title={filed ? 'The project this is filed under' : 'File this under a project'}
    >
      <FolderKanban size={14} className="shrink-0" />
      <select
        className="min-w-0 truncate bg-transparent outline-none"
        aria-label={`Project for: ${card.title}`}
        value={filed ? card.projectId : ''}
        onChange={(e) => void fileCard(card.id, e.target.value || null)}
      >
        <option value="">No project</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
    </label>
  )
}

export function UpdateCard({ card }: { card: FeedCard }): React.JSX.Element {
  const subjectId = useId()
  const act = useApp((s) => s.actOnCard)
  const dismiss = useApp((s) => s.dismissCard)
  const mute = useApp((s) => s.muteCard)
  const addToTodos = useApp((s) => s.addCardToTodos)
  const openPrepared = useApp((s) => s.openPrepared)
  const renameSender = useApp((s) => s.renameSender)
  /** The sender's name while it is being edited; null otherwise. Email cards only. */
  const [naming, setNaming] = useState<string | null>(null)
  const canRename = card.source === 'gmail' && Boolean(card.origin)
  const saveName = (): void => {
    if (naming?.trim() && naming.trim() !== card.meta) void renameSender(card, naming)
    setNaming(null)
  }
  const busy = useApp((s) => (s.activeId ? s.busy.has(s.activeId) : false))
  const [copied, setCopied] = useState(false)
  /** After x on a card more can come from: asking whether to clear this one or all of them. */
  const [clearing, setClearing] = useState(false)
  /** How the subjects to mute start, for muting only some of a sender's emails. */
  const [subjectStart, setSubjectStart] = useState(() => subjectLead(card.title))
  const canMuteSubject =
    card.source === 'gmail' &&
    Boolean(subjectStart.trim()) &&
    subjectStartsWith(card.title, subjectStart)
  const [menuOpen, setMenuOpen] = useState(false)
  /** Whether the card's task was just put on a To Do list; a card that stays offers it once. */
  const [addedTodo, setAddedTodo] = useState(false)
  const source = SOURCES[card.source]
  // The action that fits this card is a button; the ones every such card has are in the menu.
  const main = card.actions.filter((a) => a.primary)
  const others = card.actions.filter((a) => !a.primary)

  const run = (action: FeedAction): void => {
    if (action.kind === 'copy') {
      void navigator.clipboard.writeText(action.value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } else void act(card, action)
  }

  return (
    <article className="card relative w-full max-w-[36rem] p-5 shadow-card">
      <header className="flex items-center gap-2 text-[13.5px] text-muted">
        <span className="grid size-7 place-items-center rounded-full bg-tile text-ink">
          {source.icon}
        </span>
        {naming === null ? (
          <span className="group flex min-w-0 flex-1 items-center gap-1">
            <span className="truncate">
              {source.name}
              {card.meta && <span className="text-ink"> · {card.meta}</span>}
            </span>
            {canRename && (
              <button
                className="shrink-0 rounded-full p-1 opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
                aria-label={`Rename sender: ${card.meta ?? card.origin?.name}`}
                title="Rename this sender on all their cards"
                onClick={() => setNaming(card.meta ?? card.origin?.name ?? '')}
              >
                <Pencil size={13} />
              </button>
            )}
          </span>
        ) : (
          <form
            className="flex min-w-0 flex-1 items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              saveName()
            }}
          >
            <input
              className="min-w-0 flex-1 rounded-full bg-tile px-3 py-1 text-[13.5px] text-ink outline-none focus:ring-1 focus:ring-[var(--fire)]"
              value={naming}
              maxLength={60}
              autoFocus
              aria-label="Sender name, used on all cards from this sender"
              onFocus={(e) => e.target.select()}
              onChange={(e) => setNaming(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
            />
            <button
              type="submit"
              className="shrink-0 rounded-full p-1 hover:text-ink"
              aria-label="Save sender name"
              title="Save for all cards from this sender"
            >
              <Check size={15} />
            </button>
            <button
              type="button"
              className="shrink-0 rounded-full p-1 hover:text-ink"
              aria-label="Cancel renaming"
              title="Cancel"
              onClick={() => setNaming(null)}
            >
              <X size={15} />
            </button>
          </form>
        )}
        <MentionButton of={mentionOf({ key: card.id, card })!} />
        {others.length > 0 && (
          <button
            className="rounded-full p-1 hover:text-ink"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`More actions: ${card.title}`}
            title="More actions"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <MoreHorizontal size={16} />
          </button>
        )}
        <button
          className="rounded-full p-1 hover:text-ink"
          onClick={() => (card.origin ? setClearing(!clearing) : void dismiss(card.id))}
          aria-label={`Dismiss: ${card.title}`}
          aria-expanded={card.origin ? clearing : undefined}
          title="Dismiss"
        >
          <X size={16} />
        </button>
      </header>
      {menuOpen && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
          <div
            role="menu"
            className="absolute top-12 right-5 z-20 min-w-44 rounded-[18px] bg-surface p-1.5 shadow-card"
          >
            {others.map((a) => (
              <button
                key={a.label}
                role="menuitem"
                className="block w-full rounded-[12px] px-3 py-2 text-left text-[14px] hover:bg-line/60 disabled:opacity-40"
                // Asking the assistant needs it to be free; opening and copying do not.
                disabled={a.kind === 'ask' && busy}
                onClick={() => {
                  setMenuOpen(false)
                  run(a)
                }}
              >
                {a.label}
              </button>
            ))}
          </div>
        </>
      )}
      {clearing && card.origin && (
        <div className="mt-3 rounded-[var(--radius-tile)] bg-tile px-4 py-3">
          <div className="flex flex-wrap gap-2">
            <button className="pill" autoFocus onClick={() => void dismiss(card.id)}>
              Just this one
            </button>
            <button className="pill" onClick={() => void mute(card)}>
              <BellOff size={15} className="shrink-0" />
              <span className="max-w-64 truncate">All from {card.origin.name}</span>
            </button>
          </div>
          <p className="mt-2 text-[13px] leading-snug text-muted">
            “All” clears every card from {card.origin.name} and stops new ones. You can undo it in
            Settings.
          </p>
          {card.source === 'gmail' && (
            <form
              className="mt-3 border-t border-line pt-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (canMuteSubject) void mute(card, subjectStart.trim())
              }}
            >
              <label className="block text-[13px] leading-snug text-muted" htmlFor={subjectId}>
                Or only emails from {card.origin.name} whose subject starts with
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  id={subjectId}
                  className="min-w-40 flex-1 rounded-full bg-surface px-3.5 py-2 text-[14px] text-ink outline-none focus:ring-1 focus:ring-[var(--fire)]"
                  value={subjectStart}
                  maxLength={200}
                  onChange={(e) => setSubjectStart(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && setClearing(false)}
                />
                <button type="submit" className="pill" disabled={!canMuteSubject}>
                  <BellOff size={15} className="shrink-0" />
                  Mute these
                </button>
              </div>
              {subjectStart.trim() && !canMuteSubject && (
                <p className="mt-2 text-[13px] leading-snug text-muted">
                  This email’s subject does not start with that.
                </p>
              )}
            </form>
          )}
        </div>
      )}
      <h3 className="selectable mt-3 text-[17px] leading-snug font-semibold">{card.title}</h3>
      <p
        className={`selectable mt-1.5 text-[15px] leading-normal whitespace-pre-wrap ${card.source === 'draft' ? '' : 'line-clamp-4'}`}
      >
        {card.aiSummary && (
          <Sparkles
            size={14}
            className="mr-1.5 inline -translate-y-px text-fire"
            aria-label="AI summary:"
          />
        )}
        {card.body}
      </p>
      {card.source === 'gmail' && <OriginalEmail card={card} />}
      <Attachments card={card} />
      {card.automated && card.automated.length > 0 && (
        <ul
          className="selectable mt-3 flex flex-col gap-1 rounded-[var(--radius-tile)] bg-tile px-4 py-3 text-[14px] leading-snug"
          aria-label="Done by your automations"
        >
          {card.automated.map((line, i) => (
            <li key={i} className="flex gap-2">
              <Zap size={14} className="mt-[3px] shrink-0 text-fire" />
              {line}
            </li>
          ))}
        </ul>
      )}
      {card.prepared && (
        <p
          className="selectable mt-3 rounded-[var(--radius-tile)] bg-tile px-4 py-3 text-[14px] leading-snug"
          aria-live="polite"
        >
          <span className="font-medium">
            {card.prepared.state === 'ready'
              ? 'I made a start on this: '
              : 'I’m making a start on this: '}
          </span>
          {card.prepared.note}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2 empty:hidden">
        {card.prepared?.state === 'ready' && (
          <button className="pill pill-dark" onClick={() => void openPrepared(card)}>
            See what I prepared
          </button>
        )}
        {main.map((a) => (
          <button
            key={a.label}
            className="pill pill-dark"
            disabled={a.kind === 'ask' && busy}
            onClick={() => run(a)}
          >
            {a.kind === 'copy' && copied ? 'Copied' : a.label}
          </button>
        ))}
        {card.todo && (
          <AddToTodoList
            variant="pill"
            projectId={card.projectId}
            task={card.todo.title}
            added={addedTodo}
            onPick={(to) => {
              setAddedTodo(true)
              void addToTodos(card, card.meta ? `${source.name} · ${card.meta}` : source.name, to)
            }}
          />
        )}
        <CardProject card={card} />
      </div>
    </article>
  )
}

function Starters(): React.JSX.Element {
  const accounts = useApp((s) => s.accounts)
  const suggest = useApp((s) => s.suggest)
  const openSettings = useApp((s) => s.toggleSettings)
  const hasModel = useApp((s) => {
    const p = s.settings!.provider
    return p === 'ollama' || s.settings!.secretsSet[`apiKey.${p}`]
  })
  const prompts = [
    ...(accounts?.google.connected
      ? ['What in my inbox needs a reply today?', 'What is on my calendar tomorrow?']
      : []),
    ...(accounts?.github.connected ? ['Which pull requests are waiting on my review?'] : []),
    ...(accounts?.web.connected ? ['Research the latest on '] : []),
    'Draft a post for X about '
  ]
  return (
    <div className="m-auto w-full max-w-xl px-6">
      <img src={logo} alt="" className="mx-auto size-20" />
      <h1 className="text-[32px] leading-tight font-semibold tracking-tight">
        What would you like done?
      </h1>
      {!hasModel ? (
        <p className="mt-3 text-[16px] text-muted">
          Add an AI provider key to start.{' '}
          <button className="text-accent hover:underline" onClick={() => openSettings(true)}>
            Open Settings
          </button>
        </p>
      ) : (
        <div className="mt-5 flex flex-wrap gap-2">
          {prompts.map((p) => (
            <button key={p} className="pill backdrop-blur-xl" onClick={() => suggest(p)}>
              {p.endsWith(' ') ? `${p}…` : p}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Remounted (via `key`) whenever a starter suggests text, so it starts with that text.
 * `rows` is the open chat's messages and the update cards, which typing "@" searches for
 * something to mention. The message goes to the open chat from either tab.
 */
export function Composer(props: {
  busy: boolean
  initial: string
  rows: Row[]
}): React.JSX.Element {
  const { busy, initial } = props
  const send = useApp((s) => s.send)
  const stop = useApp((s) => s.stop)
  const mentions = useApp((s) => s.mentions)
  const mention = useApp((s) => s.mention)
  const unmention = useApp((s) => s.unmention)
  const [text, setText] = useState(initial)
  const [caret, setCaret] = useState(initial.length)
  const [active, setActive] = useState(0)
  const [pickerOff, setPickerOff] = useState(false)
  const [files, setFiles] = useState<PickedFile[]>([])
  const [over, setOver] = useState(false)
  const inProject = useApp((s) => Boolean(s.projectOpen))
  const box = useRef<HTMLTextAreaElement>(null)

  /** Adds files to the message, without repeats and up to the most it carries. */
  const attach = (more: PickedFile[]): void => {
    setFiles((now) =>
      [...now, ...more.filter((f) => f.path && !now.some((x) => x.path === f.path))].slice(
        0,
        MAX_FILES
      )
    )
    box.current?.focus()
  }

  // Start typing at the end of any suggested text.
  useEffect(() => {
    box.current?.setSelectionRange(initial.length, initial.length)
  }, [initial])

  // Picking a mention with its button should leave the user ready to type.
  useEffect(() => {
    box.current?.focus()
  }, [mentions.length])

  // Grow with the text, up to a limit.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
    el.style.overflowY = el.scrollHeight > 220 ? 'auto' : 'hidden'
  }, [text])

  // An "@" being typed just before the caret opens the picker; what follows it filters.
  const query = pickerOff ? undefined : /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, caret))?.[1]
  const choices = useMemo(() => {
    if (query === undefined || mentions.length >= MAX_MENTIONS) return []
    const wanted = query.toLowerCase()
    const found: Mention[] = []
    // Newest first: what the user just saw is what they most likely mean.
    for (let i = props.rows.length - 1; i >= 0 && found.length < 6; i--) {
      const m = mentionOf(props.rows[i])
      if (!m || mentions.some((x) => x.id === m.id)) continue
      if (m.label.toLowerCase().includes(wanted)) found.push(m)
    }
    return found
  }, [query, mentions, props.rows])
  const chosen = Math.min(active, choices.length - 1)

  const pick = (m: Mention): void => {
    // The typed "@word" has done its job; the chip stands in for it.
    const start = caret - query!.length - 1
    setText(text.slice(0, start) + text.slice(caret))
    setCaret(start)
    setActive(0)
    mention(m)
    requestAnimationFrame(() => box.current?.setSelectionRange(start, start))
  }

  const submit = (): void => {
    const message = text.trim()
    if ((!message && files.length === 0) || busy) return
    setText('')
    setCaret(0)
    setFiles([])
    void send(
      message,
      mentions,
      files.map((f) => f.path)
    )
  }

  return (
    <div
      data-under-reader
      className="mx-auto w-full max-w-3xl px-6 pb-5"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        // Kept from the page behind, which may take dropped files for something else.
        e.stopPropagation()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        attach(
          Array.from(e.dataTransfer.files).map((f) => ({
            path: window.api.chat.droppedPath(f),
            name: f.name,
            bytes: f.size
          }))
        )
      }}
    >
      <div
        className={`relative rounded-[26px] bg-glass p-2 pl-3 backdrop-blur-2xl focus-within:bg-bubble ${over ? 'ring-2 ring-[var(--fire)]' : ''}`}
      >
        {choices.length > 0 && (
          <ul
            role="listbox"
            aria-label="Mention a message or card"
            className="absolute right-0 bottom-full left-0 z-20 mb-2 rounded-[20px] bg-surface p-1.5 shadow-card"
          >
            {choices.map((m, i) => (
              <li key={m.id} role="option" aria-selected={i === chosen}>
                <button
                  className={`block w-full truncate rounded-[14px] px-3 py-2 text-left text-[14px] ${i === chosen ? 'bg-line' : 'hover:bg-line/60'}`}
                  // Keep the caret in the message box while choosing.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(m)}
                >
                  {m.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        {mentions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1.5 pr-2 pb-1 pl-2">
            {mentions.map((m) => (
              <MentionChip key={m.id} label={m.label} onRemove={() => unmention(m.id)} />
            ))}
          </div>
        )}
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1.5 pr-2 pb-1 pl-2">
            {files.map((f) => (
              <FileChip
                key={f.path}
                name={f.name}
                onRemove={() => setFiles((now) => now.filter((x) => x.path !== f.path))}
              />
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <button
            className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:text-ink disabled:opacity-40"
            disabled={files.length >= MAX_FILES}
            aria-label="Attach files"
            title={
              inProject
                ? 'Attach files. They are also added to the project’s knowledge base'
                : 'Attach files'
            }
            onClick={() => void window.api.chat.pickFiles().then(attach)}
          >
            <Paperclip size={18} />
          </button>
          <textarea
            ref={box}
            rows={1}
            autoFocus
            value={text}
            placeholder="Message FireAI. Type @ to mention a message or card"
            className="flex-1 resize-none bg-transparent py-2 text-[16px] leading-normal outline-none placeholder:text-muted"
            onChange={(e) => {
              setText(e.target.value)
              setCaret(e.target.selectionStart)
              setActive(0)
              setPickerOff(false)
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (choices.length > 0) {
                const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
                if (step) {
                  e.preventDefault()
                  setActive((chosen + step + choices.length) % choices.length)
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  pick(choices[chosen])
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setPickerOff(true)
                  return
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          {busy ? (
            <button
              className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-surface"
              onClick={stop}
              aria-label="Stop"
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-surface disabled:opacity-25"
              onClick={submit}
              disabled={!text.trim() && files.length === 0}
              aria-label="Send message"
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function HistoryMenu({ onClose }: { onClose: () => void }): React.JSX.Element {
  const conversations = useApp((s) => s.conversations)
  const activeId = useApp((s) => s.activeId)
  const openChat = useApp((s) => s.openChat)
  const removeChat = useApp((s) => s.removeChat)
  const clearChats = useApp((s) => s.clearChats)
  return (
    <>
      <div className="fixed inset-0 z-10" onClick={onClose} />
      <div className="no-drag absolute top-14 right-4 z-20 max-h-[60vh] w-80 overflow-y-auto rounded-[20px] bg-surface p-1.5 shadow-card">
        {conversations.length === 0 && (
          <p className="px-3 py-2 text-[14px] text-muted">No earlier chats yet.</p>
        )}
        {conversations.map((c) => (
          <div
            key={c.id}
            className={`group flex items-center rounded-[14px] ${c.id === activeId ? 'bg-line' : 'hover:bg-line/60'}`}
          >
            <button
              className="min-w-0 flex-1 truncate px-3 py-2 text-left text-[14px]"
              onClick={() => {
                void openChat(c.id)
                onClose()
              }}
            >
              {c.title}
            </button>
            <button
              className="px-2.5 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
              aria-label={`Delete chat ${c.title}`}
              onClick={() => void removeChat(c.id)}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        {conversations.length > 0 && (
          <button
            className="mt-1 flex w-full items-center gap-2 rounded-[14px] border-t border-line px-3 py-2 text-left text-[14px] text-muted hover:bg-line/60 hover:text-bad"
            onClick={() => {
              if (!confirmClearChats(conversations.length)) return
              void clearChats()
              onClose()
            }}
          >
            <Trash2 size={14} />
            Clear all chats
          </button>
        )}
      </div>
    </>
  )
}

export type Row = { key: string; item: ChatItem } | { key: string; card: FeedCard }

/** The panels that slide over the right column, whatever it is showing underneath. */
export function Panels(): React.JSX.Element {
  return (
    <>
      <Reader />
      <ShoppingPanel />
      <TodoPanel />
      <ReminderPanel />
      <EventPanel />
      <BookmarksPanel />
      <NewsHistoryPanel />
    </>
  )
}

const tabClass = (selected: boolean): string =>
  `no-drag flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[14px] font-medium ${selected ? 'bg-bubble text-ink shadow-card' : 'text-muted hover:text-ink'}`

function TabButton(props: { tab: Tab; label: string; count?: number }): React.JSX.Element {
  // While the file manager has the column, its own tab is the selected one.
  const selected = useApp((s) => s.tab === props.tab && !s.filesOpen)
  const setTab = useApp((s) => s.setTab)
  return (
    <button
      role="tab"
      aria-selected={selected}
      className={tabClass(selected)}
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

/**
 * The tabs at the top of the right column. The last one is the file manager, which takes the
 * whole column and shows these same tabs in its own header.
 */
export function MainTabs(): React.JSX.Element {
  const updates = useApp((s) => s.feed.length)
  const filesOpen = useApp((s) => s.filesOpen)
  const openFiles = useApp((s) => s.openFiles)
  return (
    <div
      role="tablist"
      aria-label="Updates, chat and files"
      className="flex max-w-full shrink-0 gap-1 overflow-x-auto rounded-full bg-glass p-1 backdrop-blur-xl"
    >
      <TabButton tab="updates" label="Updates" count={updates} />
      <TabButton tab="chat" label="Chat" />
      <TabButton tab="files" label="Files" />
      <TabButton tab="automation" label="Automation" />
      <button
        role="tab"
        aria-selected={filesOpen}
        className={tabClass(filesOpen)}
        onClick={() => openFiles()}
      >
        My Computer
      </button>
    </div>
  )
}

const headerButton = 'no-drag rounded-full bg-glass p-2.5 text-ink backdrop-blur-xl hover:bg-bubble'

export default function Chat(): React.JSX.Element {
  const items = useApp((s) => s.items)
  const feed = useApp((s) => s.feed)
  const activeId = useApp((s) => s.activeId)
  const tab = useApp((s) => s.tab)
  const busy = useApp((s) => (s.activeId ? s.busy.has(s.activeId) : false))
  const title = useApp((s) => s.conversations.find((c) => c.id === s.activeId)?.title)
  const newChat = useApp((s) => s.newChat)
  const suggestion = useApp((s) => s.suggestion)
  const openSettings = useApp((s) => s.toggleSettings)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  // Update cards belong to no chat: they have their own tab, and a chat shows only its messages.
  const chatRows = useMemo<Row[]>(() => items.map((item) => ({ key: item.id, item })), [items])
  const cardRows = useMemo<Row[]>(() => feed.map((card) => ({ key: card.id, card })), [feed])
  const rows = tab === 'chat' ? chatRows : cardRows
  const mentionable = useMemo(() => [...cardRows, ...chatRows], [cardRows, chatRows])

  // Follow new output unless the user has scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [rows])
  useLayoutEffect(() => {
    pinned.current = true
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [activeId, tab])

  const checkNow = (): void => {
    setChecking(true)
    void window.api.feed.checkNow().finally(() => setChecking(false))
  }

  const last = items[items.length - 1]
  const thinking =
    tab === 'chat' &&
    busy &&
    last?.kind !== 'assistant' &&
    !(last?.kind === 'tool' && last.status !== 'done')

  return (
    <main className="relative flex min-h-0 min-w-0 flex-col">
      <header className="drag flex h-14 shrink-0 items-center gap-2 px-5">
        <MainTabs />
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-muted">
          {tab === 'chat' && title}
        </span>
        <button
          className={headerButton}
          onClick={checkNow}
          aria-label="Check for updates now"
          title="Check for new mail, GitHub activity and events"
        >
          <RefreshCw size={16} className={checking ? 'animate-spin' : ''} />
        </button>
        <button
          className={headerButton}
          onClick={() => setHistoryOpen(!historyOpen)}
          aria-label="Earlier chats"
          title="Earlier chats"
        >
          <History size={16} />
        </button>
        <button className={headerButton} onClick={newChat} aria-label="New chat" title="New chat">
          <Plus size={16} />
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
      {historyOpen && <HistoryMenu onClose={() => setHistoryOpen(false)} />}

      {tab === 'files' ? (
        <Library />
      ) : tab === 'automation' ? (
        <Automation />
      ) : (
        <>
          <div
            ref={scroller}
            data-under-reader
            className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]"
            onScroll={(e) => {
              const el = e.currentTarget
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
            }}
          >
            {rows.length === 0 && tab === 'chat' ? (
              <Starters />
            ) : rows.length === 0 ? (
              <p className="m-auto px-6 text-[15px] text-muted">
                Nothing new. Mail, GitHub activity and upcoming events show up here.
              </p>
            ) : (
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4">
                {rows.map((row) =>
                  'card' in row ? (
                    <UpdateCard key={row.key} card={row.card} />
                  ) : (
                    <Item key={row.key} item={row.item} />
                  )
                )}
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
      )}
      <Panels />
    </main>
  )
}
