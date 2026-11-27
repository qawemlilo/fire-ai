import { randomUUID } from 'crypto'
import { shell } from 'electron'
import { cp, lstat, mkdir, open, readdir, rename, rm, stat, writeFile } from 'fs/promises'
import { basename, dirname, extname, join } from 'path'
import type {
  ApplyResult,
  FileContent,
  FileEntry,
  FileGrant,
  FileOp,
  FilePermission,
  NewFileOp,
  StageResult
} from '../../../shared/types'
import {
  listFileGrants,
  listFileOps,
  record,
  removeFileGrant,
  removeFileOps,
  saveFileGrant,
  saveFileOp
} from '../../store/db'
import {
  allow,
  cleanPermissions,
  entryPath,
  follow,
  grantOver,
  isOwn,
  permissionsAt,
  within
} from './access'

// What the file manager does to files: listing, reading, writing and making them straight
// away, and moving, copying and deleting them through the staged list. A staged change is
// only a row in the database until the user confirms it; it is checked when it is staged and
// again, against the disk as it then is, when it is carried out. Deleting moves to the Trash.

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Every grant, each marked as a folder, a file or gone. */
export async function grantsView(): Promise<FileGrant[]> {
  return Promise.all(
    listFileGrants().map(async (g) => {
      const info = await stat(g.path).catch(() => null)
      return { ...g, ...(info ? { folder: info.isDirectory() } : {}) }
    })
  )
}

/** Shares files or folders the user picked. New ones can be read and nothing else. */
export async function addGrants(paths: string[]): Promise<void> {
  const known = listFileGrants()
  for (const path of paths) {
    const full = await follow(path)
    // Sharing a folder that holds it is fine: what is inside it stays out of reach.
    if (isOwn(full)) throw new Error("FireAI's own data folder cannot be shared.")
    if (!known.some((g) => g.path === full)) saveFileGrant(full, ['read'])
  }
}

/** Sets what may be done at a path. A path with no grant of its own gets one. */
export async function setAccess(path: string, permissions: unknown): Promise<void> {
  const full = await follow(path)
  if (isOwn(full)) throw new Error("FireAI's own data folder cannot be shared.")
  if (!(await lstat(full).catch(() => null))) throw new Error(`There is nothing at ${full}.`)
  // Only something already shared can be given rules of its own; sharing is done in the picker.
  if (!grantOver(full)) throw new Error(`${full} is not in a folder shared with FireAI.`)
  saveFileGrant(full, cleanPermissions(permissions))
}

const MAX_ENTRIES = 5000

/** What is in a folder: folders first, then by name. Things that may not be read are left out. */
export async function listFolder(path: string): Promise<FileEntry[]> {
  const full = await follow(path)
  const grants = listFileGrants()
  allow(full, 'read', grants)
  const entries = await readdir(full, { withFileTypes: true }).catch((err) => {
    const code = (err as NodeJS.ErrnoException).code
    throw new Error(
      code === 'ENOTDIR'
        ? `${full} is a file, not a folder.`
        : code === 'EACCES' || code === 'EPERM'
          ? `macOS does not let FireAI open ${full}. Allow it in System Settings › Privacy & Security › Files and Folders.`
          : `There is no folder at ${full}.`
    )
  })
  const listed = await Promise.all(
    entries.slice(0, MAX_ENTRIES).map(async (e): Promise<FileEntry | null> => {
      const at = join(full, e.name)
      const permissions = permissionsAt(at, grants)
      if (!permissions.includes('read')) return null
      const info = await lstat(at).catch(() => null)
      const type = e.isDirectory() ? 'folder' : e.isSymbolicLink() ? 'link' : 'file'
      return {
        name: e.name,
        path: at,
        type,
        permissions,
        ...(info && type === 'file' ? { bytes: info.size } : {}),
        ...(info ? { modifiedAt: info.mtimeMs } : {})
      }
    })
  )
  return listed
    .filter((e): e is FileEntry => e !== null)
    .sort(
      (a, b) =>
        Number(b.type === 'folder') - Number(a.type === 'folder') ||
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    )
}

/** The most text the window shows and edits. */
const TEXT_BYTES = 1_000_000
const IMAGE_BYTES = 8_000_000
const IMAGES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp'
}

const megabytes = (bytes: number): string => `${(bytes / 1_000_000).toFixed(1)} MB`

/** Reads up to `max` bytes from the start of a file. */
async function head(full: string, max: number): Promise<Buffer> {
  const file = await open(full, 'r')
  try {
    const buffer = Buffer.alloc(max)
    const { bytesRead } = await file.read(buffer, 0, max, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

/** A file for the window: its text if it is text, the picture if it is one, else its details. */
export async function readFileView(path: string): Promise<FileContent> {
  const full = await follow(path)
  allow(full, 'read')
  const info = await stat(full).catch(() => null)
  if (!info) throw new Error(`There is no file at ${full}.`)
  if (!info.isFile()) throw new Error(`${full} is not a file.`)
  const base = {
    path: full,
    name: basename(full),
    bytes: info.size,
    modifiedAt: info.mtimeMs,
    permissions: permissionsAt(full)
  }
  const image = IMAGES[extname(full).toLowerCase()]
  if (image) {
    if (info.size > IMAGE_BYTES) {
      return {
        ...base,
        kind: 'other',
        note: `A ${megabytes(info.size)} picture, too large to show here.`
      }
    }
    const data = await head(full, IMAGE_BYTES)
    return { ...base, kind: 'image', image: `data:${image};base64,${data.toString('base64')}` }
  }
  if (info.size > TEXT_BYTES) {
    return { ...base, kind: 'other', note: `${megabytes(info.size)}: too large to show here.` }
  }
  const data = await head(full, TEXT_BYTES)
  if (data.subarray(0, 8000).includes(0)) {
    return { ...base, kind: 'other', note: 'Not a text file, so there is nothing to show here.' }
  }
  return { ...base, kind: 'text', text: data.toString('utf8') }
}

/** Replaces the content of a file that is already there. */
export async function writeText(path: string, text: string, modifiedAt?: number): Promise<string> {
  const full = await follow(path)
  allow(full, 'edit')
  const info = await stat(full).catch(() => null)
  if (!info) throw new Error(`There is no file at ${full}.`)
  if (!info.isFile()) throw new Error(`${full} is not a file.`)
  if (typeof modifiedAt === 'number' && Math.abs(info.mtimeMs - modifiedAt) > 1) {
    throw new Error('The file has changed on disk since it was opened. Reload it first.')
  }
  await writeFile(full, text, 'utf8')
  record('files.edited', `Changed the file ${full}`, { path: full, bytes: Buffer.byteLength(text) })
  return full
}

/** One plain name for a new file or folder. */
function cleanName(name: string): string {
  const text = typeof name === 'string' ? name.trim() : ''
  if (!text || text === '.' || text === '..' || /[/\0\n\r]/.test(text) || text.length > 255) {
    throw new Error('Give a name without slashes.')
  }
  return text
}

/** Makes an empty file or a folder in a folder, never over something already there. */
export async function createEntry(
  folder: string,
  name: string,
  kind: 'file' | 'folder'
): Promise<string> {
  const target = join(await follow(folder), cleanName(name))
  allow(target, 'create')
  try {
    if (kind === 'folder') await mkdir(target)
    else await writeFile(target, '', { flag: 'wx' })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`There is already something called ${basename(target)} there.`, {
        cause: err
      })
    }
    throw new Error(`Could not make ${target}: ${reason(err)}`, { cause: err })
  }
  record('files.created', `Made the ${kind} ${target}`, { path: target, kind })
  return target
}

/**
 * Writes a text file for the assistant: a new one, with any folders it needs, or the new
 * content of one already there. `check` only says which it would be, for the confirmation.
 */
export async function writeForAssistant(
  path: string,
  content: string,
  check = false
): Promise<{ path: string; replaces: boolean }> {
  const full = await follow(path)
  const info = await stat(full).catch(() => null)
  if (info && !info.isFile()) throw new Error(`${full} is a folder, not a file.`)
  allow(full, info ? 'edit' : 'create')
  if (!check) {
    if (!info) await mkdir(dirname(full), { recursive: true })
    await writeFile(full, content, { encoding: 'utf8', flag: info ? 'w' : 'wx' })
  }
  return { path: full, replaces: Boolean(info) }
}

/** A staged change with its paths resolved and everything about it checked. */
interface Settled {
  source: string
  dest?: string
  folder: boolean
  bytes?: number
}

/** Grants on things inside a folder; each has a say when the folder is moved or deleted. */
const grantsInside = (folder: string, grants: FileGrant[]): FileGrant[] =>
  grants.filter((g) => g.path !== folder && within(g.path, folder))

/** Checks a change against the permissions and the disk as they are now. Throws with why not. */
async function settle(op: NewFileOp): Promise<Settled> {
  const grants = listFileGrants()
  if (op.kind === 'mkdir') {
    const source = await follow(op.source)
    allow(source, 'create', grants)
    const there = await lstat(source).catch(() => null)
    if (there) throw new Error(`There is already something at ${source}.`)
    return { source, folder: true }
  }
  const source = await entryPath(op.source)
  const info = await lstat(source).catch(() => null)
  if (!info) throw new Error(`There is nothing at ${source}.`)
  const folder = info.isDirectory()
  const needs: FilePermission = op.kind === 'copy' ? 'read' : op.kind
  allow(source, needs, grants)
  if (op.kind !== 'copy' && grants.some((g) => g.path === source && !isInsideAnother(g, grants))) {
    throw new Error(
      `${source} is shared with FireAI as it stands. Stop sharing it in My Computer › Access before ${op.kind === 'move' ? 'moving' : 'deleting'} it.`
    )
  }
  // Something inside with rules of its own must allow it too.
  for (const g of folder ? grantsInside(source, grants) : []) {
    if (!g.permissions.includes(needs)) {
      throw new Error(`${source} holds ${g.path}, where that is not allowed.`)
    }
  }
  const settled: Settled = { source, folder, ...(folder ? {} : { bytes: info.size }) }
  if (op.kind === 'delete') return settled
  if (!op.dest?.trim()) throw new Error(`Say where ${source} should go: its full new path.`)
  const dest = await entryPath(op.dest)
  if (dest === source) throw new Error(`${source} is already there.`)
  if (folder && within(dest, source)) throw new Error('A folder cannot go inside itself.')
  allow(dest, 'create', grants)
  if (await lstat(dest).catch(() => null)) {
    throw new Error(
      `There is already something at ${dest}. Give the full new path, with a name that is free.`
    )
  }
  return { ...settled, dest }
}

/** Whether a grant sits inside a folder that is shared too, so is a rule and not a share. */
const isInsideAnother = (grant: FileGrant, grants: FileGrant[]): boolean =>
  grants.some((g) => g.path !== grant.path && within(grant.path, g.path))

const sameChange = (a: FileOp, kind: string, s: Settled): boolean =>
  a.kind === kind && a.source === s.source && a.dest === s.dest

/** How many changes one request may stage. */
export const MAX_STAGE = 2000

/**
 * Puts changes on the staged list. Each is checked first; one that cannot be done is left
 * out and named in `problems`. A file has one fate: a new move or delete of something
 * replaces the one already waiting for it.
 */
export async function stage(
  ops: NewFileOp[],
  by: { origin: FileOp['origin']; note?: string; batch?: string }
): Promise<StageResult> {
  const problems: string[] = []
  const waiting = listFileOps()
  const staged: FileOp[] = []
  if (ops.length > MAX_STAGE) {
    problems.push(`Only the first ${MAX_STAGE} of ${ops.length} changes were looked at.`)
  }
  for (const op of ops.slice(0, MAX_STAGE)) {
    try {
      if (!['move', 'delete', 'copy', 'mkdir'].includes(op?.kind)) {
        throw new Error('That is not a change that can be staged.')
      }
      const settled = await settle(op)
      const all = [...waiting, ...staged]
      // Staged already, as it is: nothing to add.
      if (all.some((w) => w.status === 'pending' && sameChange(w, op.kind, settled))) continue
      const taken = all.filter(
        (w) =>
          w.source === settled.source &&
          (sameChange(w, op.kind, settled) ||
            ((w.kind === 'move' || w.kind === 'delete') &&
              (op.kind === 'move' || op.kind === 'delete')))
      )
      if (taken.length) {
        removeFileOps(taken.map((t) => t.id))
        for (const t of taken) {
          const at = staged.indexOf(t)
          if (at >= 0) staged.splice(at, 1)
          else waiting.splice(waiting.indexOf(t), 1)
        }
      }
      const full: FileOp = {
        id: randomUUID(),
        kind: op.kind,
        ...settled,
        origin: by.origin,
        ...(by.note ? { note: by.note.slice(0, 200) } : {}),
        ...(by.batch ? { batch: by.batch } : {}),
        createdAt: Date.now(),
        status: 'pending'
      }
      saveFileOp(full)
      staged.push(full)
    } catch (err) {
      if (problems.length < 50) problems.push(reason(err))
    }
  }
  if (staged.length) {
    record('files.staged', `Staged ${describe(staged)} for confirmation`, {
      ...by,
      changes: staged.map((s) => ({ kind: s.kind, source: s.source, dest: s.dest }))
    })
  }
  return { staged: staged.length, problems }
}

const NOUN: Record<FileOp['kind'], [string, string]> = {
  move: ['move', 'moves'],
  delete: ['deletion', 'deletions'],
  copy: ['copy', 'copies'],
  mkdir: ['new folder', 'new folders']
}

/** "3 moves and 1 deletion". */
export function describe(ops: { kind: FileOp['kind'] }[]): string {
  const parts = (Object.keys(NOUN) as FileOp['kind'][])
    .map((kind) => [ops.filter((o) => o.kind === kind).length, kind] as const)
    .filter(([n]) => n > 0)
    .map(([n, kind]) => `${n} ${NOUN[kind][n === 1 ? 0 : 1]}`)
  return parts.length > 1
    ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
    : (parts[0] ?? 'nothing')
}

/** Rules on things inside a folder follow it when it moves, and go when it is deleted. */
function carryGrants(source: string, dest?: string): void {
  for (const g of listFileGrants().filter((g) => within(g.path, source))) {
    removeFileGrant(g.id)
    if (dest) saveFileGrant(dest + g.path.slice(source.length), g.permissions)
  }
}

/** Carries out one staged change. Throws with why not; nothing is ever written over. */
async function perform(op: FileOp): Promise<void> {
  const { source, dest } = await settle(op)
  const copying = {
    recursive: true,
    errorOnExist: true,
    force: false,
    verbatimSymlinks: true,
    preserveTimestamps: true
  }
  switch (op.kind) {
    case 'mkdir':
      await mkdir(source, { recursive: true })
      break
    case 'copy':
      await mkdir(dirname(dest!), { recursive: true })
      await cp(source, dest!, copying)
      break
    case 'move':
      await mkdir(dirname(dest!), { recursive: true })
      try {
        await rename(source, dest!)
      } catch (err) {
        // Another disk: copy it across, then remove the original.
        if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err
        await cp(source, dest!, copying)
        await rm(source, { recursive: true })
      }
      carryGrants(source, dest)
      break
    case 'delete':
      await shell.trashItem(source)
      carryGrants(source)
      break
  }
}

/**
 * Carries out staged changes the user confirmed, in the order they were staged. One that
 * fails stays on the list with the reason; the rest go on.
 */
export async function applyOps(ids: string[]): Promise<ApplyResult> {
  const wanted = new Set(ids)
  const done: FileOp[] = []
  let failed = 0
  for (const op of listFileOps().filter((o) => wanted.has(o.id))) {
    try {
      await perform(op)
      removeFileOps([op.id])
      done.push(op)
    } catch (err) {
      failed++
      saveFileOp({ ...op, status: 'failed', error: reason(err).slice(0, 500) })
    }
  }
  if (done.length) {
    record('files.applied', `Confirmed ${describe(done)}`, {
      changes: done.map((d) => ({ kind: d.kind, source: d.source, dest: d.dest, origin: d.origin }))
    })
  }
  return { done: done.length, failed }
}

/**
 * Moves one file or folder to the Trash now. For a deletion the user asked for and confirmed
 * in the window, as from a script's list of what it found. It is staged and confirmed in one
 * go, so the checks and the record are those of any other deletion.
 */
export async function trashNow(path: string): Promise<void> {
  const { problems } = await stage([{ kind: 'delete', source: path }], { origin: 'user' })
  if (problems.length) throw new Error(problems[0])
  const source = await entryPath(path)
  const op = listFileOps().find(
    (o) => o.kind === 'delete' && o.status === 'pending' && o.source === source
  )
  if (!op) throw new Error(`${source} could not be deleted.`)
  const { failed } = await applyOps([op.id])
  if (!failed) return
  // Not left on the staged list: the user asked for it now, and is told why it did not happen.
  const why = listFileOps().find((o) => o.id === op.id)?.error
  removeFileOps([op.id])
  throw new Error(why || `${source} could not be deleted.`)
}

/** Takes changes off the staged list without doing them. */
export function discardOps(ids: string[], only?: FileOp['origin']): number {
  const wanted = new Set(ids)
  const gone = listFileOps().filter((o) => wanted.has(o.id) && (!only || o.origin === only))
  if (!gone.length) return 0
  removeFileOps(gone.map((o) => o.id))
  record('files.discarded', `Discarded ${describe(gone)} that had been staged`, {
    changes: gone.map((d) => ({ kind: d.kind, source: d.source, dest: d.dest, origin: d.origin }))
  })
  return gone.length
}
