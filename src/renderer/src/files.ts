import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import type { FileEntry, FileGrant, FileOp, FilePermission, ScriptStep } from '../../shared/types'
import { useApp } from './store'

// What the parts of the file manager share: paths, sizes, which rule covers a path, and
// reading a folder.

/** What the main process said went wrong, without Electron's wrapping. */
export const problem = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

export const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/'
export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1) || path
export const joinPath = (folder: string, name: string): string =>
  `${folder.endsWith('/') ? folder.slice(0, -1) : folder}/${name}`

/** A path as shown: the home folder is `~`. */
export const short = (path: string): string => path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~')

export const within = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`)

/** The grant that decides for a path: the deepest one covering it. */
export function ruleFor(path: string, grants: FileGrant[]): FileGrant | undefined {
  let best: FileGrant | undefined
  for (const g of grants) {
    if (within(path, g.path) && (!best || g.path.length > best.path.length)) best = g
  }
  return best
}

/** Whether a grant sits inside another shared folder, so is a rule for part of it. */
export const isRule = (grant: FileGrant, grants: FileGrant[]): boolean =>
  grants.some((g) => g.path !== grant.path && within(grant.path, g.path))

export function size(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

export const when = (at: number): string =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export const PERMISSION_LABELS: Record<FilePermission, { name: string; means: string }> = {
  read: { name: 'Read', means: 'See what is there and open it' },
  edit: { name: 'Edit', means: 'Change what is in existing files' },
  create: { name: 'Create', means: 'Make new files and folders, and receive moved or copied ones' },
  move: { name: 'Move', means: 'Move and rename, once confirmed' },
  delete: { name: 'Delete', means: 'Move to the Trash, once confirmed' }
}

/** The staged change waiting for each path, by the path it acts on. */
export function useStagedBySource(): Map<string, FileOp> {
  const ops = useApp((s) => s.fileOps)
  return useMemo(
    () => new Map(ops.filter((o) => o.kind !== 'copy').map((o) => [o.source, o])),
    [ops]
  )
}

/** Which folders of the tree are open. Kept outside the tree so it survives a change of tab. */
export const useTree = create<{
  open: Set<string>
  toggle(path: string): void
  expand(path: string): void
}>((set) => ({
  open: new Set(),
  toggle: (path) =>
    set((s) => {
      const open = new Set(s.open)
      if (!open.delete(path)) open.add(path)
      return { open }
    }),
  expand: (path) => set((s) => (s.open.has(path) ? s : { open: new Set(s.open).add(path) }))
}))

/** What is in a folder, read again whenever files may have changed. */
export function useFolder(path: string | null): { entries: FileEntry[] | null; error: string } {
  const version = useApp((s) => s.filesVersion)
  const [state, setState] = useState<{ entries: FileEntry[] | null; error: string }>({
    entries: null,
    error: ''
  })
  useEffect(() => {
    if (!path) return
    let current = true
    window.api.files
      .list(path)
      .then((entries) => current && setState({ entries, error: '' }))
      .catch((err) => current && setState({ entries: null, error: problem(err) }))
    return () => {
      current = false
    }
  }, [path, version])
  return state
}

/** An app's name, from the path of its bundle. */
export const appName = (path: string): string => nameOf(path).replace(/\.app$/, '')

/** A file's ending as the settings list it: lower case, no dot. Empty for a name without one. */
export function endingOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** A script step as a sentence. */
export function stepSentence(step: ScriptStep): string {
  if (step.action === 'mkdir') return `Make the folder ${short(step.folder)}`
  const m = step.match ?? {}
  const what = m.kind === 'folders' ? 'folders' : m.kind === 'any' ? 'files and folders' : 'files'
  const which = [
    m.pattern ? `named ${m.pattern}` : '',
    m.olderThanDays ? `older than ${m.olderThanDays} days` : '',
    m.newerThanDays ? `changed in the last ${m.newerThanDays} days` : '',
    m.largerThanMB ? `larger than ${m.largerThanMB} MB` : '',
    m.smallerThanMB ? `smaller than ${m.smallerThanMB} MB` : ''
  ].filter(Boolean)
  const from = `${m.recursive ? 'anywhere in' : 'in'} ${short(step.folder)}`
  const verb = { move: 'Move', copy: 'Copy', delete: 'Delete', list: 'List' }[step.action]
  const to = step.to ? ` to ${short(step.to)}` : ''
  const renamed = step.rename ? `${to ? ',' : ''} renamed ${step.rename}` : ''
  return `${verb} ${which.length ? `${what} ${which.join(', ')}` : `all ${what}`} ${from}${to}${renamed}`
}
