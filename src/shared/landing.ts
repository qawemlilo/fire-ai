// How the landing screen's tiles are laid out: rows of tiles, where each row takes a share of
// the height and each tile a share of its row's width. The main process cleans what is saved
// with this; the window uses the same rules while tiles are dragged and resized.

export const LANDING_TILES = ['clock', 'news', 'calendar', 'weather', 'radio'] as const
export type LandingTileId = (typeof LANDING_TILES)[number]

export interface LandingCell {
  id: LandingTileId
  /** The tile's share of its row's width. A row's shares add up to 1. */
  size: number
}

export interface LandingRow {
  /** The row's share of the height. The rows' shares add up to 1. */
  size: number
  cells: LandingCell[]
}

export type LandingLayout = LandingRow[]

/** The most tiles a row holds. */
export const LANDING_ROW_MAX = 6

/** The smallest share anything is saved with, so nothing can be shrunk away for good. */
const MIN_SHARE = 0.04

export const DEFAULT_LANDING_LAYOUT: LandingLayout = [
  {
    size: 0.5,
    cells: [
      { id: 'clock', size: 5 / 12 },
      { id: 'news', size: 7 / 12 }
    ]
  },
  {
    size: 0.5,
    cells: [
      { id: 'calendar', size: 5 / 12 },
      { id: 'weather', size: 4 / 12 },
      { id: 'radio', size: 3 / 12 }
    ]
  }
]

/** The same items with their sizes scaled to add up to 1. */
function shares<T extends { size: number }>(items: T[]): T[] {
  const sizes = items.map((i) => (Number.isFinite(i.size) && i.size > 0 ? i.size : 0))
  const total = sizes.reduce((a, b) => a + b, 0)
  // Sizes that say nothing are made equal.
  const even = total <= 0
  const floored = sizes.map((s) => Math.max(MIN_SHARE, even ? 1 : s / total))
  const sum = floored.reduce((a, b) => a + b, 0)
  return items.map((item, i) => ({ ...item, size: Math.round((floored[i] / sum) * 1e4) / 1e4 }))
}

/** Drops empty rows and scales every size, so the layout is ready to draw and to save. */
export function tidyLandingLayout(layout: LandingLayout): LandingLayout {
  return shares(layout.filter((row) => row.cells.length > 0)).map((row) => ({
    ...row,
    cells: shares(row.cells)
  }))
}

/**
 * A layout that can be trusted, from anything: each tile once, no more than six to a row, and
 * tiles the saved layout does not mention (ones added since) in a row of their own at the end.
 */
export function cleanLandingLayout(input: unknown): LandingLayout {
  const seen = new Set<LandingTileId>()
  const rows: LandingLayout = []
  for (const row of Array.isArray(input) ? (input as Partial<LandingRow>[]) : []) {
    const cells: LandingCell[] = []
    for (const cell of Array.isArray(row?.cells) ? (row.cells as Partial<LandingCell>[]) : []) {
      const id = cell?.id as LandingTileId
      if (!LANDING_TILES.includes(id) || seen.has(id) || cells.length >= LANDING_ROW_MAX) continue
      seen.add(id)
      cells.push({ id, size: Number(cell.size) })
    }
    if (cells.length > 0) rows.push({ size: Number(row.size), cells })
  }
  if (rows.length === 0) return DEFAULT_LANDING_LAYOUT
  const missing = LANDING_TILES.filter((id) => !seen.has(id))
  if (missing.length > 0) {
    rows.push({ size: 1 / rows.length, cells: missing.map((id) => ({ id, size: 1 })) })
  }
  return tidyLandingLayout(rows)
}

/** Where a tile is: its row and its place in the row. */
export function findLandingTile(
  layout: LandingLayout,
  id: LandingTileId
): { row: number; index: number } | null {
  for (let row = 0; row < layout.length; row++) {
    const index = layout[row].cells.findIndex((c) => c.id === id)
    if (index >= 0) return { row, index }
  }
  return null
}

/**
 * Where a tile is put down: at `index` in an existing row, or in a new row of its own that
 * becomes row number `newRow`. Both count rows and places as they are before the move.
 */
export type LandingTarget = { row: number; index: number } | { newRow: number }

/** Whether the tile may be put there: a full row takes no more, except its own tiles. */
export function canMoveLandingTile(
  layout: LandingLayout,
  id: LandingTileId,
  to: LandingTarget
): boolean {
  const from = findLandingTile(layout, id)
  if (!from) return false
  if ('newRow' in to) return layout[from.row].cells.length > 1
  const row = layout[to.row]
  return Boolean(row) && (to.row === from.row || row.cells.length < LANDING_ROW_MAX)
}

/** The layout with the tile moved. Unchanged if it cannot go there. */
export function moveLandingTile(
  layout: LandingLayout,
  id: LandingTileId,
  to: LandingTarget
): LandingLayout {
  const from = findLandingTile(layout, id)
  if (!from || !canMoveLandingTile(layout, id, to)) return layout
  const rows = layout.map((row) => ({ ...row, cells: [...row.cells] }))
  const [cell] = rows[from.row].cells.splice(from.index, 1)
  if ('newRow' in to) {
    // A new row is as tall as the others are on average.
    const size = rows.reduce((sum, row) => sum + row.size, 0) / rows.length
    rows.splice(to.newRow, 0, { size, cells: [{ ...cell, size: 1 }] })
  } else if (to.row === from.row) {
    rows[to.row].cells.splice(to.index > from.index ? to.index - 1 : to.index, 0, cell)
  } else {
    // In another row the tile takes an equal share with the tiles already there.
    const there = rows[to.row].cells
    const size = there.reduce((sum, c) => sum + c.size, 0) / there.length
    there.splice(to.index, 0, { ...cell, size })
  }
  return tidyLandingLayout(rows)
}
