import { app } from 'electron'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { z } from 'zod'
import {
  EXTENSION_PORT,
  type AttachmentResult,
  type ExtensionStatus,
  type FolderChoice,
  type ProjectChoice,
  type SaveResult,
  type TicketResult
} from '../shared/extension'
import { attachFromTrello, MAX_ATTACHMENT_BYTES } from './connectors/projects/attachments'
import { fileTicket, projectChoices, TRELLO_ID } from './connectors/projects/tickets'
import { bookmarksChanged, projectsChanged } from './feed'
import { addBookmark, bookmarkUrl, listBookmarks } from './store/db'
import { getSecret, setSecret } from './store/secrets'

// Where the Chrome extension (extensions/fire-ai-bookmarker/) hands pages and tickets to the app: a small web server that only
// this computer can reach. It runs only while a pairing code exists, and every request must
// carry that code. A web page cannot use it: pages cannot send the code's header to another
// site without permission this server never gives, and requests naming a web page as their
// origin are refused outright.

const SECRET = 'extension.code'
/** Requests larger than this are not read. */
const MAX_BODY = 64_000
/** A ticket carries its description, checklists and comments, so it may be larger. */
const MAX_TICKET = 1_000_000

let server: Server | null = null
let listening = false
let failure: string | undefined

class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

const digest = (text: string): Buffer => createHash('sha256').update(text).digest()

function authorised(req: IncomingMessage): boolean {
  const code = getSecret(SECRET)
  const sent = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
  // Compared as digests so the time taken says nothing about the code.
  return Boolean(code && sent && timingSafeEqual(digest(sent), digest(code)))
}

/** Everything a request sends, up to `limit` bytes. */
async function bytes(req: IncomingMessage, limit: number, tooMuch: string): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > limit) throw new Refusal(413, tooMuch)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function body(req: IncomingMessage, limit = MAX_BODY): Promise<unknown> {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    throw new Refusal(415, 'Send JSON.')
  }
  const sent = await bytes(req, limit, 'That is too much to save at once.')
  try {
    return JSON.parse(sent.toString('utf8'))
  } catch {
    throw new Refusal(400, 'That was not readable.')
  }
}

/** Every bookmarks folder with the folders it is inside, in alphabetical order. */
function folders(): FolderChoice[] {
  const all = listBookmarks()
  const byId = new Map(all.map((b) => [b.id, b]))
  return all
    .filter((b) => b.kind === 'folder')
    .map((f) => {
      const names: string[] = []
      for (let at = f as typeof f | undefined; at && names.length < 40;) {
        names.unshift(at.title)
        at = at.parentId ? byId.get(at.parentId) : undefined
      }
      return { id: f.id, path: names.join(' / ') }
    })
    .sort((a, z) => a.path.localeCompare(z.path))
}

const saveRequest = z.object({
  kind: z.string(),
  url: z.string().max(2000),
  title: z.string(),
  folderId: z.string().max(100).optional()
})

function save(input: unknown): SaveResult {
  const parsed = saveRequest.safeParse(input)
  if (!parsed.success) throw new Refusal(400, 'That was not something FireAI can save.')
  const { kind, url, title, folderId } = parsed.data
  if (kind !== 'page') {
    throw new Refusal(400, 'This version of FireAI can only save pages. Update the app.')
  }
  const address = bookmarkUrl(url)
  const had =
    address !== undefined &&
    listBookmarks().some(
      (b) => b.kind === 'link' && b.url === address && (b.parentId ?? '') === (folderId ?? '')
    )
  try {
    const saved = addBookmark({ title, url, parentId: folderId || undefined })
    if (!had) bookmarksChanged()
    return { status: had ? 'exists' : 'saved', id: saved.id }
  } catch (err) {
    throw new Refusal(400, err instanceof Error ? err.message : String(err))
  }
}

const trelloId = z.string().regex(TRELLO_ID)
const trelloUrl = z
  .string()
  .max(500)
  .regex(/^https:\/\/trello\.com\//)

const ticketRequest = z.object({
  projectId: z.string().min(1).max(100),
  listId: z.string().min(1).max(100),
  ticket: z.object({
    id: trelloId,
    title: z.string().min(1).max(2000),
    description: z.string().max(200_000).optional(),
    url: trelloUrl,
    due: z.string().max(40).optional(),
    dueDone: z.boolean().optional(),
    labels: z
      .array(z.object({ name: z.string().max(200), color: z.string().max(40).optional() }))
      .max(100),
    updatedAt: z.number().optional(),
    pos: z.number().optional(),
    closed: z.boolean().optional(),
    list: z
      .object({ id: trelloId, name: z.string().max(500), pos: z.number().optional() })
      .optional(),
    board: z.object({ id: trelloId, name: z.string().max(500), url: trelloUrl.optional() }),
    members: z.array(z.string().max(200)).max(200),
    checklists: z
      .array(
        z.object({
          name: z.string().max(500),
          items: z.array(z.object({ name: z.string().max(4000), done: z.boolean() })).max(500)
        })
      )
      .max(100),
    comments: z
      .array(
        z.object({
          at: z.string().max(40),
          by: z.string().max(200).optional(),
          text: z.string().max(20_000)
        })
      )
      .max(100),
    attachments: z
      .array(
        z.object({
          id: trelloId,
          name: z.string().max(500),
          url: z
            .string()
            .max(2000)
            .regex(/^https?:\/\//),
          bytes: z.number().optional(),
          upload: z.boolean()
        })
      )
      .max(200)
      .optional()
  })
})

function ticket(input: unknown): TicketResult {
  const parsed = ticketRequest.safeParse(input)
  if (!parsed.success) throw new Refusal(400, 'That was not a ticket FireAI can read.')
  let result: TicketResult
  try {
    result = fileTicket(parsed.data.ticket, parsed.data.projectId, parsed.data.listId)
  } catch (err) {
    throw new Refusal(400, err instanceof Error ? err.message : String(err))
  }
  projectsChanged()
  return result
}

/** One of a saved card's files, sent as it is: the ticket and the file are named in the address. */
async function attachment(req: IncomingMessage, query: URLSearchParams): Promise<AttachmentResult> {
  const ticketId = query.get('ticket') ?? ''
  const fileId = query.get('attachment') ?? ''
  if (!/^[0-9a-f-]{36}$/.test(ticketId) || !TRELLO_ID.test(fileId)) {
    throw new Refusal(400, 'That was not a file FireAI can take.')
  }
  const sent = await bytes(req, MAX_ATTACHMENT_BYTES, 'That file is too large (over 40 MB).')
  if (sent.length === 0) throw new Refusal(400, 'That file was empty.')
  let added: boolean
  try {
    added = await attachFromTrello(ticketId, fileId, sent)
  } catch (err) {
    throw new Refusal(400, err instanceof Error ? err.message : String(err))
  }
  if (added) projectsChanged()
  return { status: added ? 'attached' : 'exists' }
}

async function answer(req: IncomingMessage): Promise<unknown> {
  // Only requests addressed to this computer by number: a site that points its own name at
  // this machine gets nowhere.
  if (req.headers.host !== `127.0.0.1:${EXTENSION_PORT}`) throw new Refusal(403, 'Not allowed.')
  const origin = req.headers.origin
  if (origin && !origin.startsWith('chrome-extension://')) throw new Refusal(403, 'Not allowed.')
  if (!authorised(req)) {
    throw new Refusal(401, 'The pairing code does not match the one in FireAI’s settings.')
  }
  const address = new URL(req.url ?? '/', 'http://127.0.0.1')
  const path = address.pathname
  switch (`${req.method} ${path}`) {
    case 'GET /v1/status':
      return { app: 'FireAI', version: app.getVersion() }
    case 'GET /v1/folders':
      return folders()
    case 'POST /v1/save':
      return save(await body(req))
    case 'GET /v1/projects':
      return projectChoices() satisfies ProjectChoice[]
    case 'POST /v1/tickets':
      return ticket(await body(req, MAX_TICKET))
    case 'POST /v1/tickets/attachment':
      return attachment(req, address.searchParams)
    default:
      throw new Refusal(404, 'FireAI does not know that request.')
  }
}

function respond(req: IncomingMessage, res: ServerResponse): void {
  answer(req)
    .then((data) => ({ status: 200, data }))
    .catch((err: unknown) => {
      if (err instanceof Refusal) return { status: err.status, data: { error: err.message } }
      console.error('A save from the browser failed.', err)
      return { status: 500, data: { error: 'FireAI could not do that.' } }
    })
    .then(({ status, data }) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(data))
    })
}

function listen(): Promise<void> {
  if (server) return Promise.resolve()
  return new Promise((done) => {
    const made = createServer(respond)
    server = made
    made.once('error', (err: NodeJS.ErrnoException) => {
      if (server === made) server = null
      listening = false
      failure =
        err.code === 'EADDRINUSE'
          ? `Another program is using port ${EXTENSION_PORT} on this computer.`
          : err.message
      console.error('Could not listen for saves from the browser.', err)
      done()
    })
    made.listen(EXTENSION_PORT, '127.0.0.1', () => {
      listening = true
      failure = undefined
      done()
    })
  })
}

function close(): void {
  server?.close()
  server?.closeAllConnections()
  server = null
  listening = false
  failure = undefined
}

export const extensionStatus = (): ExtensionStatus => ({
  code: getSecret(SECRET) ?? null,
  listening,
  error: failure
})

/** Starts taking saves if the user has turned saving from Chrome on. Called once at launch. */
export async function startExtension(): Promise<void> {
  if (getSecret(SECRET)) await listen()
}

/** Turns saving from Chrome on with a fresh code. An extension paired with an older one stops working. */
export async function newExtensionCode(): Promise<ExtensionStatus> {
  setSecret(SECRET, randomBytes(24).toString('base64url'))
  await listen()
  return extensionStatus()
}

export function turnOffExtension(): ExtensionStatus {
  setSecret(SECRET, undefined)
  close()
  return extensionStatus()
}
