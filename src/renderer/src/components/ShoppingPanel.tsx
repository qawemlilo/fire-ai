import { useEffect, useRef, useState } from 'react'
import {
  ArchiveRestore,
  Check,
  CircleCheck,
  ExternalLink,
  FolderKanban,
  LayoutGrid,
  Plus,
  Search,
  Table2,
  Trash2,
  X
} from 'lucide-react'
import type { ShoppingItem, ShoppingList } from '../../../shared/types'
import { estimate, money } from '../shopping'
import { useApp, webSearchVia } from '../store'

// One shopping list, opened from its title on its project's Shopping tab. Like the story reader it is a
// panel over the updates and chat column. Its items show either as a table or as a grid of
// cards; the choice is remembered.

const iconButton = 'rounded-full p-2 text-muted hover:bg-line hover:text-ink'

type View = 'table' | 'grid'

function readView(): View {
  try {
    return localStorage.getItem('shopping.view') === 'grid' ? 'grid' : 'table'
  } catch {
    return 'table'
  }
}

function Tick({ item }: { item: ShoppingItem }): React.JSX.Element {
  const done = Boolean(item.doneAt)
  return (
    <button
      role="checkbox"
      aria-checked={done}
      aria-label={`${done ? 'Uncheck' : 'Check off'}: ${item.name}`}
      title={done ? 'Uncheck' : 'Check off'}
      className={`grid size-[18px] shrink-0 place-items-center rounded-full border ${done ? 'border-ok bg-ok text-surface' : 'border-muted hover:border-ink'}`}
      onClick={() => void window.api.shopping.updateItem(item.id, { done: !done })}
    >
      {done && <Check size={12} strokeWidth={3} />}
    </button>
  )
}

function Remove({ item }: { item: ShoppingItem }): React.JSX.Element {
  return (
    <button
      className="shrink-0 rounded-full p-1 text-muted opacity-0 group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
      aria-label={`Remove from the list: ${item.name}`}
      title="Remove"
      onClick={() => void window.api.shopping.removeItem(item.id)}
    >
      <X size={15} />
    </button>
  )
}

/** The item's price estimate; click it to type one, empty to clear. */
function Price(props: { item: ShoppingItem; currency?: string }): React.JSX.Element {
  const { item, currency } = props
  /** The price while it is being typed; null otherwise. */
  const [typing, setTyping] = useState<string | null>(null)

  const save = (): void => {
    if (typing === null) return
    const typed = typing.trim().replace(',', '.')
    const price = typed === '' ? null : Number(typed)
    setTyping(null)
    if (price !== null && (!Number.isFinite(price) || price < 0)) return
    if (price !== (item.price ?? null)) void window.api.shopping.updateItem(item.id, { price })
  }

  if (typing !== null) {
    return (
      <input
        className="w-24 rounded-full bg-bubble px-2.5 py-0.5 text-right text-[14px] tabular-nums outline-none focus:ring-1 focus:ring-[var(--fire)]"
        value={typing}
        inputMode="decimal"
        autoFocus
        placeholder="0.00"
        aria-label={`Price estimate for ${item.name}; leave empty to clear it`}
        onChange={(e) => setTyping(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
          else if (e.key === 'Escape') setTyping(null)
        }}
      />
    )
  }
  return (
    <button
      className={`rounded-full px-2 py-0.5 text-[14px] tabular-nums hover:bg-line/60 ${item.price === undefined || item.doneAt ? 'text-muted' : 'font-medium'}`}
      aria-label={
        item.price === undefined
          ? `Add a price for ${item.name}`
          : `Price of ${item.name}: ${money(item.price, currency)}. Change it`
      }
      title={item.price === undefined ? 'Add a price estimate' : 'Change the price estimate'}
      onClick={() => setTyping(item.price === undefined ? '' : String(item.price))}
    >
      {item.price === undefined ? 'Add price' : money(item.price, currency)}
    </button>
  )
}

/**
 * Text on an item that can be changed: click it to type, Enter or clicking away to save,
 * Escape to leave it as it was.
 */
function EditableText(props: {
  value: string
  /** Shown, muted, when there is no value yet. */
  placeholder: string
  label: string
  maxLength: number
  /** Whether an empty value may be saved, which clears it. */
  optional?: boolean
  className?: string
  inputClassName?: string
  onSave: (value: string) => void
}): React.JSX.Element {
  const { value, placeholder, label, maxLength, optional, onSave } = props
  /** The text while it is being typed; null otherwise. */
  const [typing, setTyping] = useState<string | null>(null)

  const save = (): void => {
    if (typing === null) return
    const typed = typing.replace(/\s+/g, ' ').trim()
    setTyping(null)
    if ((typed || optional) && typed !== value) onSave(typed)
  }

  if (typing !== null) {
    return (
      <input
        className={`w-full min-w-0 rounded-md bg-bubble px-2 py-0.5 outline-none focus:ring-1 focus:ring-[var(--fire)] ${props.inputClassName ?? ''}`}
        value={typing}
        maxLength={maxLength}
        autoFocus
        placeholder={placeholder}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setTyping(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
          else if (e.key === 'Escape') setTyping(null)
        }}
      />
    )
  }
  return (
    <button
      className={`-mx-1 max-w-full cursor-text rounded-md px-1 text-left hover:bg-line/60 ${props.className ?? ''}`}
      title="Click to change"
      aria-label={`${label}: ${value || 'none'}. Change it`}
      onClick={() => setTyping(value)}
    >
      {value || (
        // Only on hover, so empty fields do not crowd the list.
        <span className="text-muted/70 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
          {placeholder}
        </span>
      )}
    </button>
  )
}

const rename = (item: ShoppingItem) => (name: string) =>
  void window.api.shopping.updateItem(item.id, { name })
const requantify = (item: ShoppingItem) => (quantity: string) =>
  void window.api.shopping.updateItem(item.id, { quantity: quantity || null })

/** The shop a price came from, as a link to the page when there is one. */
function Shop({ item }: { item: ShoppingItem }): React.JSX.Element | null {
  if (!item.store && !item.url) return null
  const name = item.store ?? 'Offer'
  return item.url ? (
    <button
      className={`max-w-full truncate text-left hover:underline ${item.doneAt ? '' : 'text-accent'}`}
      title="Open where this price was found"
      onClick={() => void window.api.openExternal(item.url!)}
    >
      {name}
    </button>
  ) : (
    <span className="block truncate">{name}</span>
  )
}

/** Bought items first, the latest bought at the top; the rest in the list's own order. */
function ordered(items: ShoppingItem[]): ShoppingItem[] {
  const bought = items.filter((i) => i.doneAt).sort((a, b) => b.doneAt! - a.doneAt!)
  return [...bought, ...items.filter((i) => !i.doneAt)]
}

function TableView({ list }: { list: ShoppingList }): React.JSX.Element {
  const head = 'px-3 py-2 text-left text-[12.5px] font-medium text-muted'
  return (
    <table className="w-full border-collapse text-[14.5px]">
      <thead>
        <tr className="border-b border-line">
          <th className={`${head} w-8`}>
            <span className="sr-only">Bought</span>
          </th>
          <th className={head}>Item</th>
          <th className={head}>Quantity</th>
          <th className={head}>Shop</th>
          <th className={`${head} text-right`}>Estimate</th>
          <th className={`${head} w-8`}>
            <span className="sr-only">Remove</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {ordered(list.items).map((item) => (
          <tr
            key={item.id}
            className={`group border-b border-line/60 last:border-0 ${item.doneAt ? 'bought' : ''}`}
          >
            <td className="px-3 py-2.5 align-middle">
              <Tick item={item} />
            </td>
            <td className="px-3 py-2.5">
              <EditableText
                value={item.name}
                placeholder="Item"
                label={`Name of ${item.name}`}
                maxLength={200}
                onSave={rename(item)}
              />
            </td>
            <td className="w-32 px-3 py-2.5 whitespace-nowrap text-muted">
              <EditableText
                value={item.quantity ?? ''}
                placeholder="Add"
                label={`Quantity of ${item.name}`}
                maxLength={60}
                optional
                onSave={requantify(item)}
              />
            </td>
            <td className="max-w-40 px-3 py-2.5 text-[13.5px] text-muted">
              <Shop item={item} />
            </td>
            <td className="px-1 py-2.5 text-right whitespace-nowrap">
              <Price item={item} currency={list.currency} />
            </td>
            <td className="px-2 py-2.5">
              <Remove item={item} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function GridView({ list }: { list: ShoppingList }): React.JSX.Element {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-3">
      {ordered(list.items).map((item) => (
        <li
          key={item.id}
          className={`group flex min-h-32 flex-col rounded-[var(--radius-tile)] bg-tile p-3.5 ${item.doneAt ? 'bought' : ''}`}
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5">
              <Tick item={item} />
            </span>
            <span className="min-w-0 flex-1 text-[15px] leading-snug font-medium">
              <EditableText
                value={item.name}
                placeholder="Item"
                label={`Name of ${item.name}`}
                maxLength={200}
                onSave={rename(item)}
              />
            </span>
            <Remove item={item} />
          </div>
          <span className="mt-1 pl-7 text-[13.5px] text-muted">
            <EditableText
              value={item.quantity ?? ''}
              placeholder="Add quantity"
              label={`Quantity of ${item.name}`}
              maxLength={60}
              optional
              onSave={requantify(item)}
            />
          </span>
          <div className="mt-auto flex items-end justify-between gap-2 pt-3">
            <span className="min-w-0 flex-1 text-[13px] text-muted">
              <Shop item={item} />
            </span>
            <Price item={item} currency={list.currency} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Which project the list belongs to, and the way to move it to another. */
function ListProject({ list }: { list: ShoppingList }): React.JSX.Element | null {
  // Only projects with Shopping switched on have shopping lists.
  const projects = useApp((s) => s.projects).filter((p) => p.features.includes('shopping'))
  if (projects.length === 0) return null
  return (
    <label
      className="flex max-w-48 shrink-0 items-center gap-1.5 rounded-full bg-tile py-2 pr-1.5 pl-3 text-[13px] text-ink"
      title="The project this list belongs to. Pick another to move it there"
    >
      <FolderKanban size={14} className="shrink-0" />
      <select
        className="min-w-0 truncate bg-transparent outline-none"
        aria-label={`Project for the list ${list.name}`}
        value={list.projectId}
        onChange={(e) =>
          void window.api.shopping
            .setProject(list.id, e.target.value)
            .catch((err: unknown) =>
              window.alert(
                (err instanceof Error ? err.message : String(err)).replace(
                  /^Error invoking remote method '[^']+': (Error: )?/,
                  ''
                )
              )
            )
        }
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
    </label>
  )
}

function Panel({ list }: { list: ShoppingList }): React.JSX.Element {
  const close = useApp((s) => s.closeShopping)
  const send = useApp((s) => s.send)
  const busy = useApp((s) => (s.activeId ? s.busy.has(s.activeId) : false))
  const canSearch = useApp((s) => webSearchVia(s.settings) !== null)
  const project = useApp((s) => s.projects.find((p) => p.id === list.projectId)?.title)
  const [view, setView] = useState<View>(readView)
  const [text, setText] = useState('')
  // True once the panel has finished sliding in and fully covers what is under it.
  const [settled, setSettled] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const { total, priced, unpriced } = estimate(list)
  const left = list.items.filter((i) => !i.doneAt).length

  useEffect(() => {
    panel.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      // Escape in a box being typed in belongs to that box.
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const choose = (next: View): void => {
    setView(next)
    try {
      localStorage.setItem('shopping.view', next)
    } catch {
      // Without storage the choice still holds until the app closes.
    }
  }

  const add = (e: React.FormEvent): void => {
    e.preventDefault()
    const name = text.trim()
    if (!name) return
    setText('')
    void window.api.shopping.addItem(list.id, name)
  }

  const viewButton = (v: View, label: string, icon: React.ReactNode): React.JSX.Element => (
    <button
      role="radio"
      aria-checked={view === v}
      title={`Show as ${label.toLowerCase()}`}
      className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] ${view === v ? 'bg-surface font-medium text-ink shadow-card' : 'text-muted hover:text-ink'}`}
      onClick={() => choose(v)}
    >
      {icon}
      {label}
    </button>
  )

  return (
    // Starts below the header so the tabs and window buttons stay in reach.
    <div className="no-drag absolute inset-x-0 top-14 bottom-0 z-[5] overflow-hidden px-3 pb-3">
      <div
        ref={panel}
        role="dialog"
        aria-label={`Shopping list: ${list.name}`}
        tabIndex={-1}
        data-reader-settled={settled || undefined}
        className="reader flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card outline-none"
        onAnimationEnd={(e) => e.target === e.currentTarget && setSettled(true)}
      >
        <header className="flex shrink-0 items-start gap-2 pt-5 pr-3 pb-3 pl-8">
          <div className="min-w-0 flex-1">
            <h2 className="selectable truncate text-[21px] leading-tight font-semibold">
              {list.name}
            </h2>
            <p className="mt-0.5 truncate text-[13.5px] text-muted">
              {[
                list.completedAt &&
                  `Completed ${new Date(list.completedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })} · in the archive`,
                project,
                list.origin,
                `${list.items.length} item${list.items.length === 1 ? '' : 's'}`,
                !list.completedAt && list.items.length > 0 && `${left} to buy`
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <ListProject list={list} />
          <div
            role="radiogroup"
            aria-label="How to show the items"
            className="flex shrink-0 rounded-full bg-tile p-1"
          >
            {viewButton('table', 'Table', <Table2 size={14} />)}
            {viewButton('grid', 'Cards', <LayoutGrid size={14} />)}
          </div>
          {list.completedAt ? (
            <button
              className="pill shrink-0"
              title="Take this list out of the archive"
              onClick={() => void window.api.shopping.setCompleted(list.id, false)}
            >
              <ArchiveRestore size={15} className="shrink-0" />
              Bring back
            </button>
          ) : (
            <button
              // Stands out once everything on the list is bought.
              className={`pill shrink-0 ${list.items.length > 0 && left === 0 ? 'pill-dark' : ''}`}
              title="Mark this list as completed and move it to the archive"
              onClick={() => void window.api.shopping.setCompleted(list.id, true)}
            >
              <CircleCheck size={15} className="shrink-0" />
              Mark completed
            </button>
          )}
          {list.url && (
            <button
              className={iconButton}
              aria-label="Open what this list was made from"
              title="Open what this list was made from"
              onClick={() => void window.api.openExternal(list.url!)}
            >
              <ExternalLink size={17} />
            </button>
          )}
          <button
            className={`${iconButton} hover:text-bad`}
            aria-label="Delete this list"
            title="Delete this list"
            onClick={() => {
              close()
              void window.api.shopping.removeList(list.id)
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
          <form
            className="mb-4 flex max-w-md items-center gap-2"
            // A completed list is a record of what was bought; bring it back to add to it.
            hidden={Boolean(list.completedAt)}
            onSubmit={add}
          >
            <input
              value={text}
              maxLength={200}
              placeholder="Add an item"
              aria-label={`Add an item to ${list.name}`}
              className="min-w-0 flex-1 rounded-full bg-tile px-4 py-2 text-[14px] outline-none placeholder:text-muted focus:bg-bubble"
              onChange={(e) => setText(e.target.value)}
            />
            <button
              type="submit"
              disabled={!text.trim()}
              aria-label="Add item"
              className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-surface disabled:opacity-25"
            >
              <Plus size={16} />
            </button>
          </form>
          {list.items.length === 0 ? (
            <p className="text-[14.5px] text-muted">Nothing on this list yet.</p>
          ) : view === 'table' ? (
            <TableView list={list} />
          ) : (
            <GridView list={list} />
          )}
        </div>

        {list.items.length > 0 && (
          <footer className="flex shrink-0 items-center gap-4 border-t border-line px-8 py-4">
            <div className="min-w-0 flex-1">
              <span className="block text-[13px] text-muted">
                {list.completedAt ? 'Total' : 'Estimated total'}
              </span>
              <span className="block text-[21px] leading-tight font-semibold tabular-nums">
                {priced > 0 ? money(total, list.currency) : 'No prices yet'}
              </span>
              {priced > 0 && unpriced > 0 && (
                <span className="block text-[12.5px] text-muted">
                  {unpriced} item{unpriced === 1 ? '' : 's'} without a price
                </span>
              )}
            </div>
            <button
              className="pill pill-dark shrink-0"
              hidden={Boolean(list.completedAt)}
              disabled={busy || !canSearch}
              title={
                canSearch
                  ? 'Ask your assistant to look up prices and fill in the estimates'
                  : 'Needs web search: see Settings > Web search'
              }
              onClick={() =>
                void send(
                  `Look up current prices for the items${unpriced > 0 && priced > 0 ? ' that have no price yet' : ''} on my shopping list "${list.name}" and fill in the estimates. (list ${list.id})`
                )
              }
            >
              <Search size={15} className="shrink-0" />
              Find prices
            </button>
          </footer>
        )}
      </div>
    </div>
  )
}

export default function ShoppingPanel(): React.JSX.Element | null {
  const list = useApp((s) => s.shopping.find((l) => l.id === s.shoppingOpen))
  return list ? <Panel key={list.id} list={list} /> : null
}
