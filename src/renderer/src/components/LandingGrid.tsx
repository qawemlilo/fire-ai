import { useEffect, useMemo, useRef, useState } from 'react'
import { GripVertical } from 'lucide-react'
import {
  canMoveLandingTile,
  cleanLandingLayout,
  findLandingTile,
  moveLandingTile,
  tidyLandingLayout,
  type LandingLayout,
  type LandingTarget,
  type LandingTileId
} from '../../../shared/landing'
import { useApp } from '../store'

// The landing screen's tiles, laid out as the user arranged them (`landingLayout` in the
// settings): rows that share the height, each holding up to six tiles that share its width.
//
// A tile is moved by the grip in its corner, by dragging it onto another tile (it goes to that
// side of it) or between two rows (it gets a row of its own), or with the arrow keys. It is
// resized by dragging the gap beside it, which takes the room from its neighbour; the gap
// between two rows does the same for their heights.
//
// Every tile is placed by its own left, top, width and height rather than by nesting it in a
// row, so a tile that changes row is moved, not drawn afresh, and keeps what it has loaded.

/** Pixels between tiles. */
const GAP = 16
/** The narrowest a tile and the shortest a row can be dragged to, in pixels. */
const MIN_WIDTH = 120
const MIN_HEIGHT = 110
/** How far an arrow key moves a divider, as a share of the row or of the height. */
const KEY_STEP = 0.02

export interface LandingTile {
  /** What the tile is called where moving it is described: "Move the clock". */
  name: string
  node: React.ReactNode
}

/** Where the tile being dragged would land: beside another tile, or in a new row. */
type Aim = { id: LandingTileId; side: 'before' | 'after' } | { newRow: number }

const sameAim = (a: Aim | null, b: Aim | null): boolean => JSON.stringify(a) === JSON.stringify(b)

/** A CSS length for where something `before` of the way along starts, and how long it is. */
function span(count: number, before: number, size: number, index: number): [string, string] {
  const free = `(100% - ${(count - 1) * GAP}px)`
  return [`calc(${free} * ${before} + ${index * GAP}px)`, `calc(${free} * ${size})`]
}

/** Where every row and tile is, as CSS lengths. */
function place(layout: LandingLayout): {
  top: string
  height: string
  placed: { cell: LandingLayout[number]['cells'][number]; left: string; width: string }[]
}[] {
  let above = 0
  return layout.map((row, r) => {
    const [top, height] = span(layout.length, above, row.size, r)
    above += row.size
    let before = 0
    const placed = row.cells.map((cell, c) => {
      const [left, width] = span(row.cells.length, before, cell.size, c)
      before += cell.size
      return { cell, left, width }
    })
    return { top, height, placed }
  })
}

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n))

export default function LandingGrid(props: {
  tiles: Record<LandingTileId, LandingTile>
}): React.JSX.Element {
  const saved = useApp((s) => s.settings!.landingLayout)
  const clean = useMemo(() => cleanLandingLayout(saved), [saved])
  /** The layout while a divider is being dragged, before it is saved. */
  const [draft, setDraft] = useState<LandingLayout | null>(null)
  const [dragging, setDragging] = useState<LandingTileId | null>(null)
  const [aim, setAim] = useState<Aim | null>(null)
  const layout = draft ?? clean

  const grid = useRef<HTMLDivElement>(null)
  const cells = useRef(new Map<LandingTileId, HTMLDivElement>())
  const grips = useRef(new Map<LandingTileId, HTMLButtonElement>())
  /** The tile whose grip gets the keyboard back once a move made with the keys is drawn. */
  const refocus = useRef<LandingTileId | null>(null)
  useEffect(() => {
    if (refocus.current) grips.current.get(refocus.current)?.focus()
    refocus.current = null
  }, [layout])

  const save = (next: LandingLayout): void => {
    const landingLayout = tidyLandingLayout(next)
    // Shown at once; the main process cleans and remembers it.
    useApp.setState((s) => (s.settings ? { settings: { ...s.settings, landingLayout } } : s))
    void window.api.settings.update({ landingLayout })
  }

  // Resizing: the divider before item `at` moves room between that item and the one before it.

  /** The layout with those two given new sizes: two tiles of row `row`, or two rows. */
  const resized = (
    from: LandingLayout,
    row: number | null,
    at: number,
    first: number,
    second: number
  ): LandingLayout => {
    const set = <T extends { size: number }>(items: T[]): T[] =>
      items.map((item, i) =>
        i === at - 1 ? { ...item, size: first } : i === at ? { ...item, size: second } : item
      )
    return row === null
      ? set(from)
      : from.map((r, i) => (i === row ? { ...r, cells: set(r.cells) } : r))
  }

  /** What a divider needs to know: the two sizes it shares out, and the smallest either may be. */
  const measure = (row: number | null, at: number): { a: number; pair: number; min: number } => {
    const items = row === null ? layout : layout[row].cells
    const box = grid.current?.getBoundingClientRect()
    const length = (row === null ? box?.height : box?.width) ?? 0
    const free = Math.max(1, length - (items.length - 1) * GAP)
    const pair = items[at - 1].size + items[at].size
    const min = Math.min(pair / 2, (row === null ? MIN_HEIGHT : MIN_WIDTH) / free)
    return { a: items[at - 1].size, pair, min }
  }

  const startResize = (
    e: React.PointerEvent<HTMLElement>,
    row: number | null,
    at: number
  ): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const handle = e.currentTarget
    const base = layout
    const { a, pair, min } = measure(row, at)
    const items = row === null ? base : base[row].cells
    const box = grid.current!.getBoundingClientRect()
    const free = Math.max(1, (row === null ? box.height : box.width) - (items.length - 1) * GAP)
    const start = row === null ? e.clientY : e.clientX
    let latest = base
    handle.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent): void => {
      const by = ((row === null ? ev.clientY : ev.clientX) - start) / free
      const first = clamp(a + by, min, pair - min)
      latest = resized(base, row, at, first, pair - first)
      setDraft(latest)
    }
    const done = (): void => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', done)
      handle.removeEventListener('pointercancel', done)
      if (latest !== base) save(latest)
      setDraft(null)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', done)
    handle.addEventListener('pointercancel', done)
  }

  const keyResize = (e: React.KeyboardEvent, row: number | null, at: number): void => {
    const back = row === null ? 'ArrowUp' : 'ArrowLeft'
    const on = row === null ? 'ArrowDown' : 'ArrowRight'
    if (e.key !== back && e.key !== on) return
    e.preventDefault()
    const { a, pair, min } = measure(row, at)
    const first = clamp(a + (e.key === on ? KEY_STEP : -KEY_STEP), min, pair - min)
    save(resized(layout, row, at, first, pair - first))
  }

  /** A double click shares the room out equally again. */
  const even = (row: number | null, at: number): void => {
    const { pair } = measure(row, at)
    save(resized(layout, row, at, pair / 2, pair / 2))
  }

  // Moving.

  const target = (to: Aim): LandingTarget | null => {
    if ('newRow' in to) return to
    const at = findLandingTile(layout, to.id)
    return at && { row: at.row, index: at.index + (to.side === 'after' ? 1 : 0) }
  }

  const aimAt = (next: Aim | null): void => setAim((now) => (sameAim(now, next) ? now : next))

  const over = (e: React.DragEvent, next: Aim): void => {
    if (!dragging) return
    const to = target(next)
    if (!to || !canMoveLandingTile(layout, dragging, to)) return aimAt(null)
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    aimAt(next)
  }

  const overTile = (e: React.DragEvent, id: LandingTileId): void => {
    if (id === dragging) return aimAt(null)
    const box = e.currentTarget.getBoundingClientRect()
    over(e, { id, side: e.clientX < box.left + box.width / 2 ? 'before' : 'after' })
  }

  const drop = (e: React.DragEvent): void => {
    e.preventDefault()
    const to = aim && target(aim)
    if (dragging && to) save(moveLandingTile(layout, dragging, to))
    setDragging(null)
    setAim(null)
  }

  const keyMove = (e: React.KeyboardEvent, id: LandingTileId): void => {
    const at = findLandingTile(layout, id)
    if (!at) return
    const last = layout.length - 1
    // Up and down go to the row next door, and past the first or last row to a row of its own.
    const rowTo = (row: number): LandingTarget =>
      row < 0
        ? { newRow: 0 }
        : row > last
          ? { newRow: layout.length }
          : { row, index: Math.min(at.index, layout[row].cells.length) }
    const to: LandingTarget | null =
      e.key === 'ArrowLeft' && at.index > 0
        ? { row: at.row, index: at.index - 1 }
        : e.key === 'ArrowRight' && at.index < layout[at.row].cells.length - 1
          ? { row: at.row, index: at.index + 2 }
          : e.key === 'ArrowUp'
            ? rowTo(at.row - 1)
            : e.key === 'ArrowDown'
              ? rowTo(at.row + 1)
              : null
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    if (!to || !canMoveLandingTile(layout, id, to)) return
    refocus.current = id
    save(moveLandingTile(layout, id, to))
  }

  const rows = place(layout)

  /** Whether the tile being dragged may get a row of its own. */
  const mayTakeRow = dragging ? canMoveLandingTile(layout, dragging, { newRow: 0 }) : false

  return (
    <main className="min-h-0 flex-1 px-5 pb-5">
      <div
        ref={grid}
        className="landing-grid relative size-full"
        data-resizing={draft ? true : undefined}
        onDrop={drop}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) aimAt(null)
        }}
      >
        {rows.map((row) =>
          row.placed.map(({ cell, left, width }) => {
            const tile = props.tiles[cell.id]
            const side = aim && 'id' in aim && aim.id === cell.id ? aim.side : undefined
            return (
              <div
                key={cell.id}
                ref={(el) => {
                  if (el) cells.current.set(cell.id, el)
                  else cells.current.delete(cell.id)
                }}
                className="landing-cell absolute flex"
                style={{ left, top: row.top, width, height: row.height }}
                data-dragging={dragging === cell.id || undefined}
                data-drop={side}
                onDragOver={(e) => overTile(e, cell.id)}
              >
                {tile.node}
                <button
                  ref={(el) => {
                    if (el) grips.current.set(cell.id, el)
                    else grips.current.delete(cell.id)
                  }}
                  className="landing-grip no-drag"
                  draggable
                  aria-label={`Reposition the ${tile.name}`}
                  aria-description="Drag it, or use the arrow keys"
                  title="Drag to move"
                  onKeyDown={(e) => keyMove(e, cell.id)}
                  onDragStart={(e) => {
                    const el = cells.current.get(cell.id)
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('application/x-fireai-tile', cell.id)
                    if (el) {
                      const box = el.getBoundingClientRect()
                      e.dataTransfer.setDragImage(el, e.clientX - box.left, e.clientY - box.top)
                    }
                    // After the picture of the tile is taken, or the drag is called off.
                    requestAnimationFrame(() => setDragging(cell.id))
                  }}
                  onDragEnd={() => {
                    setDragging(null)
                    setAim(null)
                  }}
                >
                  <GripVertical size={15} aria-hidden />
                </button>
              </div>
            )
          })
        )}

        {/* The gaps, which are the dividers: between two tiles and between two rows. */}
        {rows.map((row, r) =>
          row.placed.slice(1).map(({ cell, left }, i) => (
            <div
              key={`beside ${cell.id}`}
              role="separator"
              aria-orientation="vertical"
              aria-label={`Resize the ${props.tiles[layout[r].cells[i].id].name} and the ${props.tiles[cell.id].name}`}
              title="Drag to resize. Double-click to make them equal."
              tabIndex={0}
              className="landing-divider no-drag absolute cursor-col-resize"
              style={{
                left: `calc(${left} - ${GAP}px)`,
                top: row.top,
                width: GAP,
                height: row.height
              }}
              onPointerDown={(e) => startResize(e, r, i + 1)}
              onKeyDown={(e) => keyResize(e, r, i + 1)}
              onDoubleClick={() => even(r, i + 1)}
            />
          ))
        )}
        {rows.slice(1).map((row, i) => (
          <div
            key={`above row ${i + 1}`}
            role="separator"
            aria-orientation="horizontal"
            aria-label={`Resize rows ${i + 1} and ${i + 2}`}
            title="Drag to resize. Double-click to make them equal."
            tabIndex={0}
            className="landing-divider no-drag absolute inset-x-0 cursor-row-resize"
            style={{ top: `calc(${row.top} - ${GAP}px)`, height: GAP }}
            onPointerDown={(e) => startResize(e, null, i + 1)}
            onKeyDown={(e) => keyResize(e, null, i + 1)}
            onDoubleClick={() => even(null, i + 1)}
          />
        ))}

        {/* While a tile is dragged: the places between rows, where it gets a row of its own. */}
        {mayTakeRow &&
          [...rows, null].map((row, r) => (
            <div
              key={`new row ${r}`}
              className="landing-newrow absolute inset-x-0"
              style={{ top: row ? `calc(${row.top} - ${GAP}px)` : '100%' }}
              data-drop={aim && 'newRow' in aim && aim.newRow === r ? true : undefined}
              onDragOver={(e) => {
                e.stopPropagation()
                over(e, { newRow: r })
              }}
            />
          ))}
      </div>
    </main>
  )
}
