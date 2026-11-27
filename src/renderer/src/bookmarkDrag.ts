import { useState } from 'react'
import type { Bookmark } from '../../shared/types'
import { useApp } from './store'

// Dragging a bookmark or folder onto a folder files it there. The bookmarks card in the left
// column and the bookmarks panel beside it share this, so a drag can start in one and end in
// the other.

/** The bookmark being dragged. A drag's own data cannot be read until it is dropped. */
let dragged: string | null = null

/** What makes a row something that can be picked up. */
export function dragSource(b: Bookmark): {
  draggable: true
  onDragStart: (e: React.DragEvent) => void
  onDragEnd: () => void
} {
  return {
    draggable: true,
    onDragStart: (e) => {
      dragged = b.id
      e.dataTransfer.effectAllowed = 'move'
      // Dropped outside the app, a bookmark is its address.
      e.dataTransfer.setData('text/plain', b.url ?? b.title)
    },
    onDragEnd: () => {
      dragged = null
    }
  }
}

/** Whether what is being dragged may go into a folder (null: the top level). */
function accepts(folderId: string | null): boolean {
  const all = useApp.getState().bookmarks
  const moving = all.find((b) => b.id === dragged)
  if (!moving || (moving.parentId ?? null) === folderId) return false
  // A folder cannot go inside itself or anything it holds.
  const byId = new Map(all.map((b) => [b.id, b]))
  for (let at = folderId, depth = 0; at && depth < 50; depth++) {
    if (at === moving.id) return false
    at = byId.get(at)?.parentId ?? null
  }
  return true
}

/**
 * Makes an element somewhere to drop a bookmark: a folder by its id, or the top level with
 * null. With undefined it takes nothing, for rows that are not folders. `over` is true while
 * something that may be dropped is held above it.
 */
export function useFolderDrop(folderId: string | null | undefined): {
  over: boolean
  drop: {
    onDragOver: (e: React.DragEvent) => void
    onDragLeave: (e: React.DragEvent) => void
    onDrop: (e: React.DragEvent) => void
  }
} {
  const [over, setOver] = useState(false)
  return {
    over,
    drop: {
      onDragOver: (e) => {
        if (folderId === undefined || !accepts(folderId)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      },
      onDragLeave: (e) => {
        // Moving onto something inside the element is not leaving it.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      },
      onDrop: (e) => {
        setOver(false)
        const id = dragged
        if (folderId === undefined || !id || !accepts(folderId)) return
        e.preventDefault()
        window.api.bookmarks
          .update(id, { parentId: folderId })
          .catch((err: unknown) =>
            window.alert(
              (err instanceof Error ? err.message : String(err)).replace(
                /^Error invoking remote method '[^']+': (Error: )?/,
                ''
              )
            )
          )
      }
    }
  }
}

/** How a place to drop shows that it will take what is held over it. */
export const DROP_RING = 'ring-2 ring-[var(--fire)]'
