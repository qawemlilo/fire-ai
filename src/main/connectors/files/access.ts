import { app } from 'electron'
import { realpathSync } from 'fs'
import { realpath } from 'fs/promises'
import { homedir } from 'os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'path'
import { FILE_PERMISSIONS, type FileGrant, type FilePermission } from '../../../shared/types'
import { listFileGrants } from '../../store/db'

// Which files on this Mac the file manager may reach, and what it may do with them.
//
// Nothing is reachable until the user shares it (My Computer › Access). A grant on a folder covers
// everything inside it; a grant on something deeper replaces it from there down, so one
// subfolder or file can be given more, less or nothing. Every path is resolved with links
// followed before it is checked, so a link inside a shared folder does not lead out of it.
// The window, the scripts and the assistant all pass through here.

/** A path as typed, made full: `~` is the home folder. Throws for anything not a full path. */
export function expand(path: string): string {
  const text = typeof path === 'string' ? path.trim() : ''
  if (!text || /[\n\r\0]/.test(text)) throw new Error('That path is not valid.')
  const home = text === '~' || text.startsWith('~/')
  if (!home && !isAbsolute(text)) {
    throw new Error(`Give a full path, such as ~/Documents/notes.txt, not "${text}".`)
  }
  return resolve(home ? join(homedir(), text.slice(1)) : text)
}

/** The path with every link followed, as far as it exists; what does not exist yet is kept as given. */
export async function follow(path: string): Promise<string> {
  let full = expand(path)
  let rest = ''
  for (;;) {
    try {
      return join(await realpath(full), rest)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      const parent = dirname(full)
      if ((code !== 'ENOENT' && code !== 'ENOTDIR') || parent === full) {
        throw new Error(`${path} could not be reached.`, { cause: err })
      }
      rest = join(basename(full), rest)
      full = parent
    }
  }
}

/**
 * The path of the thing itself: links in the folders above it are followed, but not a link
 * at the end. For moving or deleting, which act on the link and not on what it points to.
 */
export async function entryPath(path: string): Promise<string> {
  const full = expand(path)
  const parent = dirname(full)
  return parent === full ? full : join(await follow(parent), basename(full))
}

/** Whether a path is a folder or something inside it. */
export const within = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep)

let ownFolder: string | null = null

/** The app's own data: its database, keys and settings. Never reachable, whatever is shared. */
function own(): string {
  if (ownFolder) return ownFolder
  const folder = app.getPath('userData')
  try {
    ownFolder = realpathSync(folder)
  } catch {
    ownFolder = folder
  }
  return ownFolder
}

export const isOwn = (full: string): boolean => within(full, own())

/** The grant that decides for a path: the deepest one covering it. */
export function grantOver(full: string, grants = listFileGrants()): FileGrant | undefined {
  if (isOwn(full)) return undefined
  let best: FileGrant | undefined
  for (const g of grants) {
    if (within(full, g.path) && (!best || g.path.length > best.path.length)) best = g
  }
  return best
}

/** What may be done at a path. Empty for a path nothing covers. */
export const permissionsAt = (full: string, grants = listFileGrants()): FilePermission[] =>
  grantOver(full, grants)?.permissions ?? []

const DOING: Record<FilePermission, string> = {
  read: 'Reading',
  edit: 'Changing files',
  create: 'Making new files and folders',
  move: 'Moving and renaming',
  delete: 'Deleting'
}

/** Throws unless the permission holds at the path. `full` must already have its links followed. */
export function allow(full: string, permission: FilePermission, grants = listFileGrants()): void {
  const grant = grantOver(full, grants)
  if (!grant) {
    throw new Error(
      `${full} is not in a folder shared with FireAI. Folders are shared in My Computer › Access.`
    )
  }
  if (!grant.permissions.includes(permission)) {
    throw new Error(
      `${DOING[permission]} is not allowed at ${full}. It can be allowed in My Computer › Access.`
    )
  }
}

/** Permissions as given by the window, kept to the ones there are, in their usual order. */
export function cleanPermissions(value: unknown): FilePermission[] {
  const given = Array.isArray(value) ? value : []
  return FILE_PERMISSIONS.filter((p) => given.includes(p))
}
