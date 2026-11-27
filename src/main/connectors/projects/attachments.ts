import { randomUUID } from 'crypto'
import { app, net, protocol } from 'electron'
import { existsSync, readdirSync } from 'fs'
import { copyFile, mkdir, rm, stat, writeFile } from 'fs/promises'
import { basename, extname, join } from 'path'
import { pathToFileURL } from 'url'
import type { AttachmentsAdded } from '../../../shared/types'
import {
  addAttachment,
  countAttachments,
  dropOrphanAttachments,
  getAttachment,
  getTicket,
  removeAttachment as forgetAttachment,
  ticketExists,
  type StoredAttachment
} from '../../store/db'

// Files attached to tickets: pictures and anything else. Each is copied into the app's own
// folder, so it stays when the original is moved or deleted, and works with no connection.
// Pictures are shown in the window through the `attachment:` scheme; other files open in
// their own app.

/** The scheme the window shows attached pictures through: attachment://file/<id>. */
export const ATTACHMENT_SCHEME = 'attachment'
/** The largest file taken. */
const MAX_BYTES = 40 * 1024 * 1024
/** The most files one ticket holds. */
const MAX_FILES = 50
/** Pictures the window can show itself. */
const PICTURES = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.svg']

const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)
export const isPicture = (name: string): boolean => PICTURES.includes(extname(name).toLowerCase())

const root = (): string => join(app.getPath('userData'), 'tickets')

/** Where a ticket's files are kept: one folder per file, holding it under its own name. */
function folder(ticketId: string, fileId?: string): string {
  if (!isId(ticketId) || (fileId !== undefined && !isId(fileId))) {
    throw new Error('That file could not be found.')
  }
  return join(root(), ticketId, ...(fileId ? [fileId] : []))
}

const pathOf = (file: StoredAttachment): string =>
  join(folder(file.ticketId, file.id), basename(file.name))

/** A name fit to keep a file under: no folders, nothing hidden, not too long. */
const safeName = (name: string): string =>
  basename(String(name).replace(/[\\:\0]/g, '_'))
    .replace(/^\.+/, '')
    .slice(0, 200) || 'file'

/** Keeps one file with a ticket: `put` writes it at the path it is given. Throws with why not. */
async function keep(
  ticketId: string,
  name: string,
  bytes: number,
  put: (path: string) => Promise<void>
): Promise<void> {
  if (bytes > MAX_BYTES) throw new Error('is too large (over 40 MB).')
  if (countAttachments(ticketId) >= MAX_FILES) {
    throw new Error(`was not attached: a ticket holds at most ${MAX_FILES} files.`)
  }
  const file: StoredAttachment = {
    id: randomUUID(),
    ticketId,
    name: safeName(name),
    bytes,
    addedAt: Date.now()
  }
  const dir = folder(ticketId, file.id)
  await mkdir(dir, { recursive: true })
  try {
    await put(join(dir, file.name))
  } catch (err) {
    await rm(dir, { recursive: true, force: true })
    throw new Error('could not be read.', { cause: err })
  }
  // The ticket may have been deleted while the file was being copied.
  if (!ticketExists(ticketId)) {
    await rm(dir, { recursive: true, force: true })
    throw new Error('was not attached: the ticket no longer exists.')
  }
  addAttachment(file)
}

function ticketOrThrow(ticketId: unknown): string {
  const ticket = getTicket(String(ticketId))
  if (!ticket) throw new Error('That ticket no longer exists.')
  return ticket.id
}

/** Copies files from this Mac onto a ticket. One that cannot be taken is skipped and named in `problems`. */
export async function attachFiles(ticketId: unknown, paths: string[]): Promise<AttachmentsAdded> {
  const id = ticketOrThrow(ticketId)
  const problems: string[] = []
  let added = 0
  for (const source of paths.filter(Boolean).slice(0, MAX_FILES)) {
    try {
      const info = await stat(source).catch((err) => {
        throw new Error('could not be found.', { cause: err })
      })
      if (!info.isFile()) throw new Error('is a folder; attach the files in it instead.')
      await keep(id, basename(source), info.size, (to) => copyFile(source, to))
      added++
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      problems.push(`${basename(String(source)).slice(0, 200)} ${reason}`)
    }
  }
  return { added, problems }
}

/** Attaches something that is not a file on this Mac, such as a picture pasted from the clipboard. */
export async function attachData(
  ticketId: unknown,
  name: unknown,
  data: unknown
): Promise<AttachmentsAdded> {
  const id = ticketOrThrow(ticketId)
  const label = safeName(String(name ?? ''))
  try {
    if (!(data instanceof Uint8Array) && !(data instanceof ArrayBuffer)) {
      throw new Error('could not be read.')
    }
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data
    await keep(id, label, bytes.byteLength, (to) => writeFile(to, bytes))
    return { added: 1, problems: [] }
  } catch (err) {
    return { added: 0, problems: [`${label} ${err instanceof Error ? err.message : String(err)}`] }
  }
}

/** Takes a file off its ticket and deletes the app's copy. Returns whether there was one. */
export async function removeAttachment(fileId: unknown): Promise<boolean> {
  const file = getAttachment(String(fileId))
  if (!file) return false
  forgetAttachment(file.id)
  await rm(folder(file.ticketId, file.id), { recursive: true, force: true })
  return true
}

/** Where the app keeps an attached file, to open it. Throws if it is gone. */
export function attachmentPath(fileId: unknown): string {
  const file = getAttachment(String(fileId))
  if (!file || !existsSync(pathOf(file))) throw new Error('That file could not be found.')
  return pathOf(file)
}

/**
 * Deletes the files of tickets that no longer exist. Tickets go in several ways (one by one,
 * with their list, with their project), so this is run after each rather than taught to each.
 */
export async function sweepAttachments(): Promise<void> {
  try {
    dropOrphanAttachments()
    if (!existsSync(root())) return
    for (const name of readdirSync(root())) {
      if (isId(name) && !ticketExists(name)) {
        await rm(join(root(), name), { recursive: true, force: true })
      }
    }
  } catch (err) {
    console.error('Could not clear the files of deleted tickets:', err)
  }
}

/** Once the app is ready: answers `attachment:` addresses with attached pictures, and nothing else. */
export function serveAttachments(): void {
  protocol.handle(ATTACHMENT_SCHEME, async (request) => {
    try {
      const url = new URL(request.url)
      const file = getAttachment(decodeURIComponent(url.pathname.slice(1)))
      if (url.host === 'file' && file && isPicture(file.name) && existsSync(pathOf(file))) {
        return await net.fetch(pathToFileURL(pathOf(file)).href)
      }
    } catch {
      // Answered below.
    }
    return new Response(null, { status: 404 })
  })
}
