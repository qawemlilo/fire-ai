import { app } from 'electron'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, readdirSync } from 'fs'
import { join } from 'path'
import { DatabaseSync } from 'node:sqlite'
import type { ModelMessage } from 'ai'
import type { ExportedTicket } from '../../shared/extension'
import type {
  ActivityYear,
  Article,
  ArticleAbout,
  Bookmark,
  BookmarkImport,
  ChatItem,
  Conversation,
  ConversationSummary,
  FeedCard,
  FileGrant,
  FileOp,
  FilePermission,
  FileScript,
  MutedOrigin,
  NewBookmark,
  NewReminder,
  NewTodo,
  Automation,
  AutomationRun,
  EmailSource,
  Project,
  ProjectFeature,
  ReadArticle,
  Reminder,
  ReminderChannel,
  ShoppingItem,
  ShoppingList,
  Todo,
  TodoList
} from '../../shared/types'
import { DEFAULT_LISTS, PROJECT_FEATURES, subjectStartsWith } from '../../shared/types'

// Uses the SQLite build that ships with Electron's Node runtime, so there is no native module to rebuild.

let db: DatabaseSync | null = null

function open(): DatabaseSync {
  if (db) return db
  db = new DatabaseSync(join(app.getPath('userData'), 'assistant.db'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      items TEXT NOT NULL,          -- what the chat window shows (ChatItem[])
      model_messages TEXT NOT NULL  -- what is sent back to the model (ModelMessage[])
    );
    -- Update cards. The key identifies the thing a card is about (one email, one pull request),
    -- so the same thing is never shown twice. Rows are kept after dismissal for that reason.
    CREATE TABLE IF NOT EXISTS feed (
      id TEXT PRIMARY KEY,
      key TEXT UNIQUE NOT NULL,
      at INTEGER NOT NULL,
      state TEXT NOT NULL,          -- new | done | seen (noted but never shown)
      card TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS todos (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      origin TEXT,
      url TEXT,
      created_at INTEGER NOT NULL,
      done_at INTEGER               -- null while open
    );
    CREATE TABLE IF NOT EXISTS shopping_lists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      origin TEXT,
      url TEXT,
      currency TEXT,                -- ISO code; null until prices are filled in
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shopping_items (
      id TEXT PRIMARY KEY,
      list_id TEXT NOT NULL,
      name TEXT NOT NULL,
      quantity TEXT,
      price REAL,                   -- estimated cost of the whole line; null while unknown
      store TEXT,
      url TEXT,
      done_at INTEGER               -- null until checked off
    );
    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      details TEXT,
      url TEXT,
      due_at INTEGER NOT NULL,
      channels TEXT NOT NULL,       -- JSON array of email | desktop | app
      created_at INTEGER NOT NULL,
      fired_at INTEGER              -- null until it has gone off
    );
    CREATE INDEX IF NOT EXISTS shopping_items_list ON shopping_items (list_id);
    CREATE TABLE IF NOT EXISTS bookmarks (
      id TEXT PRIMARY KEY,
      parent_id TEXT,               -- the folder it is in; null at the top level
      kind TEXT NOT NULL,           -- link | folder
      title TEXT NOT NULL,
      url TEXT,                     -- links only
      source TEXT,                  -- the publisher of a saved news story
      story INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL,    -- order within the app; later ones sort after
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookmarks_url ON bookmarks (url);
    -- What each followed Chrome profile held when it was last looked at, and the bookmark here
    -- that each of its entries became. The next look is compared with this.
    CREATE TABLE IF NOT EXISTS chrome_nodes (
      profile TEXT NOT NULL,        -- the profile's folder in Chrome's data, e.g. Default
      guid TEXT NOT NULL,           -- Chrome's own id for the entry, the same on every device
      parent TEXT,                  -- the guid of the folder it is in; null on the bookmarks bar
      title TEXT NOT NULL,
      url TEXT,                     -- links only
      bookmark_id TEXT,             -- null if it was not a web page; may name one since deleted
      PRIMARY KEY (profile, guid)
    );
    -- Stories opened in the reader, kept so they open again without the network.
    CREATE TABLE IF NOT EXISTS articles (
      url TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source TEXT,
      published_at INTEGER,
      opened_at INTEGER NOT NULL,
      minutes INTEGER NOT NULL,
      data TEXT NOT NULL            -- the Article, as JSON
    );
    CREATE INDEX IF NOT EXISTS articles_opened ON articles (opened_at);
    -- Every change to the app's data or made through it, oldest first. Never pruned.
    -- 'data' holds what was changed, so content removed elsewhere can still be found here.
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      actor TEXT NOT NULL,          -- user | assistant | app
      kind TEXT NOT NULL,           -- thing.change, e.g. todo.added, card.dismissed, action.gmail_send
      summary TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_at ON history (at);
    -- How the app is used: one row per stretch of time spent on something (the app open, a
    -- screen, a story, a radio station). Written by main/activity.ts; rows over 400 days old
    -- are moved to a file for their year (archiveActivity below).
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,          -- when it started
      ended_at INTEGER NOT NULL,    -- when it was last known to be going on
      kind TEXT NOT NULL,           -- app | feature | article | station
      subject TEXT NOT NULL,        -- what: the screen's name, the story's address, the station's id
      label TEXT NOT NULL,          -- its name, as the user knows it
      grp TEXT,                     -- the story's publisher, the station's country
      seconds INTEGER NOT NULL,     -- time spent, not counting while the computer slept
      data TEXT                     -- small extras as JSON, e.g. a station's genres
    );
    CREATE INDEX IF NOT EXISTS activity_kind_at ON activity (kind, at);
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      data TEXT NOT NULL            -- the rest of the Project, as JSON
    );
    -- The files of a project's knowledge base. The files themselves are in the app's folder.
    CREATE TABLE IF NOT EXISTS project_files (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      text TEXT NOT NULL,           -- what could be read out of the file; empty for none
      added_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_files_project ON project_files (project_id);
    -- A project's board: its lists, and the tickets in them. All of it lives here only.
    CREATE TABLE IF NOT EXISTS board_lists (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      position INTEGER NOT NULL,    -- order on the board; lower is further left
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS board_lists_project ON board_lists (project_id);
    CREATE TABLE IF NOT EXISTS board_tickets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      list_id TEXT NOT NULL,
      position INTEGER NOT NULL,    -- order in its list; lower is higher up
      title TEXT NOT NULL,
      description TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      trello_id TEXT UNIQUE,        -- the card's id on Trello, for one saved from there
      exported_at INTEGER,          -- when it was last saved from Trello
      data TEXT                     -- the ExportedTicket as last saved, as JSON
    );
    CREATE INDEX IF NOT EXISTS board_tickets_project ON board_tickets (project_id);
    -- Files attached to tickets. The files themselves are in the app's folder.
    CREATE TABLE IF NOT EXISTS board_attachments (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      name TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      added_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS board_attachments_ticket ON board_attachments (ticket_id);
    -- One vector for each passage of a knowledge-base file's text, for searching by meaning.
    CREATE TABLE IF NOT EXISTS project_vectors (
      file_id TEXT NOT NULL,
      start INTEGER NOT NULL,       -- where the passage starts in the file's text
      model TEXT NOT NULL,          -- the model that made the vector
      vector BLOB NOT NULL,         -- 32-bit floats
      PRIMARY KEY (file_id, start)
    );
    -- Files and folders on this Mac shared with the file manager, and what may be done there.
    CREATE TABLE IF NOT EXISTS file_grants (
      id TEXT PRIMARY KEY,
      path TEXT UNIQUE NOT NULL,    -- full path, links followed
      permissions TEXT NOT NULL,    -- JSON array of read | edit | create | move | delete
      created_at INTEGER NOT NULL
    );
    -- Changes to files waiting for the user to confirm them. Rows go once carried out or discarded.
    CREATE TABLE IF NOT EXISTS file_ops (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      status TEXT NOT NULL,         -- pending | failed
      data TEXT NOT NULL            -- the FileOp, as JSON
    );
    CREATE TABLE IF NOT EXISTS file_scripts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      data TEXT NOT NULL            -- the FileScript, as JSON
    );
  `)
  migrateDrafts(db)
  // Added after the first version of shopping lists.
  const columns = db.prepare('PRAGMA table_info(shopping_lists)').all() as { name: string }[]
  if (!columns.some((c) => c.name === 'completed_at')) {
    db.exec('ALTER TABLE shopping_lists ADD COLUMN completed_at INTEGER') // null while in use
  }
  // Added with projects: the project a task, a chat or a shopping list belongs to, null for none.
  for (const table of ['todos', 'conversations', 'shopping_lists']) {
    const has = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    if (!has.some((c) => c.name === 'project_id')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN project_id TEXT`)
    }
  }
  // Added when tickets saved from Trello began to bring their files.
  const attachmentColumns = db.prepare('PRAGMA table_info(board_attachments)').all() as {
    name: string
  }[]
  if (!attachmentColumns.some((c) => c.name === 'trello_id')) {
    // The attachment's id on Trello, for a file that came with a card; null for any other.
    db.exec('ALTER TABLE board_attachments ADD COLUMN trello_id TEXT')
  }
  migrateTickets(db)
  migrateTodoLists(db)
  migrateLibrary(db)
  migrateAutomations(db)
  return db
}

/** The folders the Files tab starts with. They can be renamed and deleted like any other. */
const FIRST_FOLDERS = ['Invoices', 'Receipts']

/**
 * The Files tab: folders of the user's own and the files in them, and for a file saved from an
 * email (here or into a knowledge base) the email it came from.
 */
function migrateLibrary(db: DatabaseSync): void {
  const first = !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'library_folders'").get()
  db.exec(`
    CREATE TABLE IF NOT EXISTS library_folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    -- The files themselves are in the app's folder.
    CREATE TABLE IF NOT EXISTS library_files (
      id TEXT PRIMARY KEY,
      folder_id TEXT NOT NULL,
      name TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      added_at INTEGER NOT NULL,
      source TEXT                   -- the EmailSource as JSON, for a file saved from an email
    );
    CREATE INDEX IF NOT EXISTS library_files_folder ON library_files (folder_id);
  `)
  if (first) {
    for (const [i, name] of FIRST_FOLDERS.entries()) {
      db.prepare('INSERT INTO library_folders (id, name, created_at) VALUES (?, ?, ?)').run(
        randomUUID(),
        name,
        Date.now() + i
      )
    }
  }
  const columns = db.prepare('PRAGMA table_info(project_files)').all() as { name: string }[]
  if (!columns.some((c) => c.name === 'source')) {
    db.exec('ALTER TABLE project_files ADD COLUMN source TEXT') // as in library_files
  }
}

/** Recipes run on new updates, and what each has done so that nothing is done twice. */
function migrateAutomations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS automations (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      data TEXT NOT NULL            -- the Automation, as JSON
    );
    -- One row for each thing done to an update. The key makes a second attempt a no-op,
    -- whichever recipe asks for it.
    CREATE TABLE IF NOT EXISTS automation_done (
      card_key TEXT NOT NULL,       -- the update, as in feed.key
      action_key TEXT NOT NULL,     -- what was done, e.g. reminder or save:local:<folder>:<file>
      at INTEGER NOT NULL,
      automation TEXT NOT NULL,     -- the recipe's name then
      title TEXT NOT NULL,          -- the update's title then
      summary TEXT NOT NULL,        -- what happened; empty while it is under way
      failed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (card_key, action_key)
    );
  `)
}

export function listAutomations(): Automation[] {
  const rows = open().prepare('SELECT data FROM automations ORDER BY created_at').all() as {
    data: string
  }[]
  return rows.map((r) => JSON.parse(r.data) as Automation)
}

export function saveAutomation(automation: Automation): void {
  open()
    .prepare(
      `INSERT INTO automations (id, created_at, data) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET data = excluded.data`
    )
    .run(automation.id, automation.createdAt, JSON.stringify(automation))
  record('automation.saved', `Saved the automation "${automation.name}"`, automation)
}

export function removeAutomation(id: string): void {
  const automation = listAutomations().find((a) => a.id === id)
  if (!automation) return
  open().prepare('DELETE FROM automations WHERE id = ?').run(id)
  record('automation.removed', `Deleted the automation "${automation.name}"`, automation)
}

/**
 * Claims one action on one update. False when it has been claimed before, by any recipe: the
 * action is then not carried out again.
 */
export function claimAutomation(
  cardKey: string,
  actionKey: string,
  automation: string,
  title: string
): boolean {
  const result = open()
    .prepare(
      `INSERT OR IGNORE INTO automation_done (card_key, action_key, at, automation, title, summary)
       VALUES (?, ?, ?, ?, ?, '')`
    )
    .run(cardKey, actionKey, Date.now(), automation, title)
  return result.changes > 0
}

/** Says how a claimed action went. */
export function finishAutomation(
  cardKey: string,
  actionKey: string,
  summary: string,
  failed = false
): void {
  open()
    .prepare(
      'UPDATE automation_done SET summary = ?, failed = ?, at = ? WHERE card_key = ? AND action_key = ?'
    )
    .run(summary, failed ? 1 : 0, Date.now(), cardKey, actionKey)
  record(failed ? 'automation.failed' : 'automation.ran', summary, { cardKey, actionKey })
}

export function automationRuns(limit = 40): AutomationRun[] {
  const rows = open()
    .prepare(
      `SELECT at, automation, title, summary, failed FROM automation_done
       WHERE summary != '' ORDER BY at DESC LIMIT ?`
    )
    .all(limit) as {
    at: number
    automation: string
    title: string
    summary: string
    failed: number
  }[]
  return rows.map((r) => ({
    at: r.at,
    automation: r.automation,
    update: r.title,
    summary: r.summary,
    failed: r.failed === 1
  }))
}

const toEmail = (source: string | null): EmailSource | undefined => {
  if (!source) return undefined
  try {
    return JSON.parse(source) as EmailSource
  } catch {
    return undefined
  }
}

export interface StoredLibraryFolder {
  id: string
  name: string
  files: number
}

export interface StoredLibraryFile {
  id: string
  folderId: string
  name: string
  bytes: number
  addedAt: number
  email?: EmailSource
}

/** The user's folders in the Files tab, by name, each with how many files it holds. */
export function listLibraryFolders(): StoredLibraryFolder[] {
  return open()
    .prepare(
      `SELECT d.id, d.name, (SELECT count(*) FROM library_files f WHERE f.folder_id = d.id) AS files
       FROM library_folders d ORDER BY d.name COLLATE NOCASE`
    )
    .all() as unknown as StoredLibraryFolder[]
}

export function addLibraryFolder(name: string): StoredLibraryFolder {
  const id = randomUUID()
  open()
    .prepare('INSERT INTO library_folders (id, name, created_at) VALUES (?, ?, ?)')
    .run(id, name, Date.now())
  record('files.folder-added', `Made the folder "${name}" in Files`, { id, name })
  return { id, name, files: 0 }
}

export function renameLibraryFolder(id: string, name: string): void {
  open().prepare('UPDATE library_folders SET name = ? WHERE id = ?').run(name, id)
  record('files.folder-renamed', `Renamed a folder in Files to "${name}"`, { id, name })
}

/** Forgets a folder and the files in it. The files themselves are deleted by the caller. */
export function removeLibraryFolder(id: string): void {
  const folder = listLibraryFolders().find((f) => f.id === id)
  if (!folder) return
  open().prepare('DELETE FROM library_files WHERE folder_id = ?').run(id)
  open().prepare('DELETE FROM library_folders WHERE id = ?').run(id)
  record('files.folder-removed', `Deleted the folder "${folder.name}" from Files`, folder)
}

interface LibraryFileRow {
  id: string
  folder_id: string
  name: string
  bytes: number
  added_at: number
  source: string | null
}

const toLibraryFile = (r: LibraryFileRow): StoredLibraryFile => ({
  id: r.id,
  folderId: r.folder_id,
  name: r.name,
  bytes: r.bytes,
  addedAt: r.added_at,
  email: toEmail(r.source)
})

/** The files in one of the user's folders, newest first. */
export function listLibraryFiles(folderId: string): StoredLibraryFile[] {
  const rows = open()
    .prepare('SELECT * FROM library_files WHERE folder_id = ? ORDER BY added_at DESC, name')
    .all(folderId) as unknown as LibraryFileRow[]
  return rows.map(toLibraryFile)
}

export function getLibraryFile(id: string): StoredLibraryFile | undefined {
  const row = open().prepare('SELECT * FROM library_files WHERE id = ?').get(id) as
    LibraryFileRow | undefined
  return row && toLibraryFile(row)
}

export function addLibraryFile(file: StoredLibraryFile, folderName: string): void {
  open()
    .prepare(
      `INSERT INTO library_files (id, folder_id, name, bytes, added_at, source)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      file.id,
      file.folderId,
      file.name,
      file.bytes,
      file.addedAt,
      file.email ? JSON.stringify(file.email) : null
    )
  record(
    'files.added',
    file.email
      ? `Saved "${file.name}" to ${folderName} in Files from the email: ${file.email.subject}`
      : `Added "${file.name}" to ${folderName} in Files`,
    file
  )
}

export function removeLibraryFile(id: string): StoredLibraryFile | undefined {
  const file = getLibraryFile(id)
  if (!file) return undefined
  open().prepare('DELETE FROM library_files WHERE id = ?').run(id)
  record('files.removed', `Deleted "${file.name}" from Files`, file)
  return file
}

/** How many files the app keeps for each project: its knowledge base and its tickets' files. */
export function projectFileCounts(): Map<string, number> {
  const rows = open()
    .prepare(
      `SELECT project_id, count(*) AS files FROM (
         SELECT project_id FROM project_files
         UNION ALL
         SELECT t.project_id FROM board_attachments a JOIN board_tickets t ON t.id = a.ticket_id
       ) GROUP BY project_id`
    )
    .all() as { project_id: string; files: number }[]
  return new Map(rows.map((r) => [r.project_id, r.files]))
}

/** The files on the tickets of a project's board, each with its ticket's title, newest first. */
export function projectAttachments(
  projectId: string
): { id: string; name: string; bytes: number; addedAt: number; ticket: string }[] {
  return open()
    .prepare(
      `SELECT a.id, a.name, a.bytes, a.added_at AS addedAt, t.title AS ticket
       FROM board_attachments a JOIN board_tickets t ON t.id = a.ticket_id
       WHERE t.project_id = ? ORDER BY a.added_at DESC`
    )
    .all(projectId) as {
    id: string
    name: string
    bytes: number
    addedAt: number
    ticket: string
  }[]
}

/** The name of the list of tasks every project starts with. */
const FIRST_TODO_LIST = 'To Do'

/**
 * Tasks used to belong to a project directly, or to none. They now sit in named lists, and a
 * project can have several. Once: every project gets a first list, which takes the tasks it had.
 * Tasks that were in no project stay in the table, in no list, and are no longer shown.
 */
function migrateTodoLists(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS todo_lists (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS todo_lists_project ON todo_lists (project_id);
  `)
  const columns = db.prepare('PRAGMA table_info(todos)').all() as { name: string }[]
  if (columns.some((c) => c.name === 'list_id')) return
  db.exec('BEGIN')
  try {
    db.exec('ALTER TABLE todos ADD COLUMN list_id TEXT')
    const projects = db.prepare('SELECT id FROM projects').all() as { id: string }[]
    for (const { id } of projects) {
      const listId = randomUUID()
      db.prepare(
        'INSERT INTO todo_lists (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
      ).run(listId, id, FIRST_TODO_LIST, Date.now())
      db.prepare('UPDATE todos SET list_id = ? WHERE project_id = ?').run(listId, id)
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/** Gives a project's board the lists every board starts with. Returns their ids, in order. */
function seedLists(db: DatabaseSync, projectId: string): string[] {
  const insert = db.prepare(
    'INSERT INTO board_lists (id, project_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)'
  )
  return DEFAULT_LISTS.map((name, position) => {
    const id = randomUUID()
    insert.run(id, projectId, name, position, Date.now())
    return id
  })
}

/**
 * Earlier versions kept tickets as copies of Trello cards, grouped by Trello board. Carry them
 * over to their project's own board, once: into the list named like the card's list on Trello
 * if there is one, otherwise the first.
 */
function migrateTickets(db: DatabaseSync): void {
  if (
    !db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_tickets'")
      .get()
  ) {
    return
  }
  const rows = db
    .prepare(
      `SELECT t.id, t.project_id, t.exported_at, t.data FROM project_tickets t
       JOIN projects p ON p.id = t.project_id ORDER BY t.exported_at`
    )
    .all() as { id: string; project_id: string; exported_at: number; data: string }[]
  db.exec('BEGIN')
  try {
    const lists = new Map<string, { id: string; name: string; next: number }[]>()
    const insert = db.prepare(
      `INSERT OR IGNORE INTO board_tickets
         (id, project_id, list_id, position, title, description, created_at, updated_at,
          trello_id, exported_at, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const row of rows) {
      let of = lists.get(row.project_id)
      if (!of) {
        let found = db
          .prepare('SELECT id, name FROM board_lists WHERE project_id = ? ORDER BY position')
          .all(row.project_id) as { id: string; name: string }[]
        if (found.length === 0) {
          found = seedLists(db, row.project_id).map((id, i) => ({ id, name: DEFAULT_LISTS[i] }))
        }
        of = found.map((l) => ({
          ...l,
          next: (
            db.prepare('SELECT COUNT(*) AS n FROM board_tickets WHERE list_id = ?').get(l.id) as {
              n: number
            }
          ).n
        }))
        lists.set(row.project_id, of)
      }
      const ticket = JSON.parse(row.data) as ExportedTicket
      const was = ticket.list?.name.trim().toLowerCase()
      const list = of.find((l) => l.name.toLowerCase() === was) ?? of[0]
      insert.run(
        randomUUID(),
        row.project_id,
        list.id,
        list.next++,
        ticket.title,
        ticket.description ?? null,
        row.exported_at,
        row.exported_at,
        row.id,
        row.exported_at,
        row.data
      )
    }
    db.exec('DROP TABLE project_tickets')
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    console.error('Could not carry the tickets over to the boards:', err)
  }
}

/** Earlier versions kept post drafts in their own table; carry them over as cards, once. */
function migrateDrafts(db: DatabaseSync): void {
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'drafts'")
    .get()
  if (!exists) return
  const rows = db.prepare('SELECT * FROM drafts').all() as {
    id: string
    platform: string
    text: string
    created_at: number
  }[]
  for (const r of rows) {
    const card: FeedCard = {
      id: r.id,
      source: 'draft',
      at: r.created_at,
      title: `Draft post for ${r.platform === 'x' ? 'X' : 'Instagram'}`,
      body: r.text,
      actions: [{ label: 'Copy post', kind: 'copy', value: r.text, primary: true }]
    }
    db.prepare(
      "INSERT OR IGNORE INTO feed (id, key, at, state, card) VALUES (?, ?, ?, 'new', ?)"
    ).run(card.id, `draft:${r.id}`, card.at, JSON.stringify(card))
  }
  db.exec('DROP TABLE drafts')
}

export type Actor = 'user' | 'assistant' | 'app'

/**
 * Who is behind the change being made. Changes count as the user's unless the code making
 * them runs inside `actor.run('assistant' | 'app', ...)`.
 */
export const actor = new AsyncLocalStorage<Actor>()

export interface HistoryEntry {
  at: number
  actor: Actor
  kind: string
  summary: string
  data: unknown
}

/** Notes one change in the history. Never throws: a failed note must not undo the change. */
export function record(kind: string, summary: string, data: unknown = {}): void {
  try {
    open()
      .prepare('INSERT INTO history (at, actor, kind, summary, data) VALUES (?, ?, ?, ?, ?)')
      .run(Date.now(), actor.getStore() ?? 'user', kind, summary, JSON.stringify(data))
  } catch (err) {
    console.error('Could not record a change in the history:', err)
  }
}

const like = (word: string): string => `%${word.replace(/[\\%_]/g, '\\$&')}%`

/** History entries, newest first. `query` words must all appear in the summary or the data. */
export function searchHistory(filter: {
  query?: string
  kind?: string
  since?: number
  until?: number
  max: number
}): HistoryEntry[] {
  const where: string[] = []
  const values: (string | number)[] = []
  for (const word of filter.query?.split(/\s+/).filter(Boolean) ?? []) {
    where.push("(summary LIKE ? ESCAPE '\\' OR data LIKE ? ESCAPE '\\')")
    values.push(like(word), like(word))
  }
  if (filter.kind) {
    // The start of the kind, so "todo" finds todo.added and todo.done.
    where.push("kind LIKE ? ESCAPE '\\'")
    values.push(like(filter.kind).slice(1))
  }
  if (filter.since) {
    where.push('at >= ?')
    values.push(filter.since)
  }
  if (filter.until) {
    where.push('at <= ?')
    values.push(filter.until)
  }
  const rows = open()
    .prepare(
      `SELECT at, actor, kind, summary, data FROM history
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`
    )
    .all(...values, filter.max) as {
    at: number
    actor: Actor
    kind: string
    summary: string
    data: string
  }[]
  return rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown }))
}

export interface ChatMatch {
  conversationId: string
  title: string
  at: number
  from: 'user' | 'assistant'
  text: string
}

/** Messages from any saved chat that contain every word of the query, newest chats first. */
export function searchConversations(query: string, max: number): ChatMatch[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const rows = open()
    .prepare(
      `SELECT id, title, updated_at, items FROM conversations
       WHERE ${words.map(() => "items LIKE ? ESCAPE '\\'").join(' AND ')}
       ORDER BY updated_at DESC LIMIT 200`
    )
    .all(...words.map(like)) as { id: string; title: string; updated_at: number; items: string }[]
  const found: ChatMatch[] = []
  for (const r of rows) {
    for (const item of JSON.parse(r.items) as ChatItem[]) {
      if (found.length >= max) return found
      if (item.kind !== 'user' && item.kind !== 'assistant') continue
      const text = item.text.toLowerCase()
      if (!words.every((w) => text.includes(w))) continue
      found.push({
        conversationId: r.id,
        title: r.title,
        at: item.at ?? r.updated_at,
        from: item.kind,
        text: item.text
      })
    }
  }
  return found
}

export interface StoredConversation extends Conversation {
  modelMessages: ModelMessage[]
}

export function listConversations(): ConversationSummary[] {
  const rows = open()
    .prepare('SELECT id, title, updated_at, project_id FROM conversations ORDER BY updated_at DESC')
    .all() as { id: string; title: string; updated_at: number; project_id: string | null }[]
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    updatedAt: r.updated_at,
    ...(r.project_id ? { projectId: r.project_id } : {})
  }))
}

export function loadConversation(id: string): StoredConversation | null {
  const r = open().prepare('SELECT * FROM conversations WHERE id = ?').get(id) as
    | {
        id: string
        title: string
        updated_at: number
        items: string
        model_messages: string
        project_id: string | null
      }
    | undefined
  if (!r) return null
  return {
    id: r.id,
    title: r.title,
    updatedAt: r.updated_at,
    ...(r.project_id ? { projectId: r.project_id } : {}),
    items: JSON.parse(r.items) as ChatItem[],
    modelMessages: JSON.parse(r.model_messages) as ModelMessage[]
  }
}

export function saveConversation(c: StoredConversation): void {
  c.updatedAt = Date.now()
  open()
    .prepare(
      // The project is set when the chat is made and never changed by a save.
      `INSERT INTO conversations (id, title, updated_at, items, model_messages, project_id)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at,
         items = excluded.items, model_messages = excluded.model_messages`
    )
    .run(
      c.id,
      c.title,
      c.updatedAt,
      JSON.stringify(c.items),
      JSON.stringify(c.modelMessages),
      c.projectId ?? null
    )
}

export function createConversation(projectId?: string): StoredConversation {
  const c: StoredConversation = {
    id: randomUUID(),
    title: 'New chat',
    updatedAt: Date.now(),
    items: [],
    modelMessages: [],
    ...(projectId ? { projectId } : {})
  }
  saveConversation(c)
  return c
}

export function deleteConversation(id: string): void {
  const gone = loadConversation(id)
  if (gone) record('chat.deleted', `Deleted the chat "${gone.title}"`, gone)
  open().prepare('DELETE FROM conversations WHERE id = ?').run(id)
}

/** Deletes every saved chat. Each is recorded in the history, as a single delete is. */
export function deleteAllConversations(): void {
  for (const c of listConversations()) deleteConversation(c.id)
}

export function feedHasKey(key: string): boolean {
  return Boolean(open().prepare('SELECT 1 FROM feed WHERE key = ?').get(key))
}

/** True once anything from this source has been recorded, i.e. this is not the first check. */
export function feedHasSource(source: FeedCard['source']): boolean {
  return Boolean(open().prepare('SELECT 1 FROM feed WHERE key LIKE ? LIMIT 1').get(`${source}:%`))
}

/** Adds a card unless one with the same key exists. Returns whether it was added. */
export function addFeedCard(key: string, card: Omit<FeedCard, 'id' | 'at'>): boolean {
  const full: FeedCard = { ...card, id: randomUUID(), at: Date.now() }
  const result = open()
    .prepare("INSERT OR IGNORE INTO feed (id, key, at, state, card) VALUES (?, ?, ?, 'new', ?)")
    .run(full.id, key, full.at, JSON.stringify(full))
  if (result.changes > 0) record('card.added', `New ${card.source} card: ${card.title}`, full)
  return result.changes > 0
}

/** Records something as already known without showing a card for it. */
export function markFeedSeen(key: string): void {
  open()
    .prepare("INSERT OR IGNORE INTO feed (id, key, at, state, card) VALUES (?, ?, ?, 'seen', '{}')")
    .run(randomUUID(), key, Date.now())
}

export function listFeed(): FeedCard[] {
  const rows = open().prepare("SELECT card FROM feed WHERE state = 'new' ORDER BY at").all() as {
    card: string
  }[]
  return rows.map((r) => JSON.parse(r.card) as FeedCard)
}

export function dismissFeedCard(id: string): void {
  const row = open().prepare("SELECT card FROM feed WHERE id = ? AND state = 'new'").get(id) as
    { card: string } | undefined
  if (row) {
    const card = JSON.parse(row.card) as FeedCard
    record('card.dismissed', `Cleared the ${card.source} card: ${card.title}`, card)
  }
  open().prepare("UPDATE feed SET state = 'done', card = '{}' WHERE id = ?").run(id)
}

/** Clears every pending card. They stay known, so the same items do not come back as new. */
export function dismissAllFeedCards(): void {
  for (const c of listFeed()) dismissFeedCard(c.id)
}

/** Pending cards saved before cards carried an origin, with the key each was stored under. */
export function feedWithoutOrigin(): { key: string; card: FeedCard }[] {
  return pendingFeed().filter((r) => !r.card.origin)
}

/** Every pending card with the key it is stored under. */
export function pendingFeed(): { key: string; card: FeedCard }[] {
  const rows = open().prepare("SELECT key, card FROM feed WHERE state = 'new'").all() as {
    key: string
    card: string
  }[]
  return rows.map((r) => ({ key: r.key, card: JSON.parse(r.card) as FeedCard }))
}

/** The pending card stored under a key, or null if there is none or it was cleared. */
export function feedCardByKey(key: string): FeedCard | null {
  const row = open().prepare("SELECT card FROM feed WHERE key = ? AND state = 'new'").get(key) as
    { card: string } | undefined
  return row ? (JSON.parse(row.card) as FeedCard) : null
}

/** Writes a pending card back after a change to it. */
export function saveFeedCard(card: FeedCard): void {
  open()
    .prepare("UPDATE feed SET card = ? WHERE id = ? AND state = 'new'")
    .run(JSON.stringify(card), card.id)
}

/**
 * Clears every pending card from the same origin as the given card and returns that origin.
 * With `subject`, which only email cards take, clears just the ones whose subject starts with
 * it, the given card among them whatever its subject. A card with no origin is cleared alone,
 * and null is returned.
 */
export function dismissFeedOrigin(id: string, subject = ''): MutedOrigin | null {
  const cards = listFeed()
  const card = cards.find((c) => c.id === id)
  if (!card?.origin) {
    dismissFeedCard(id)
    return null
  }
  const { key } = card.origin
  const start = card.source === 'gmail' ? subject : ''
  for (const c of cards) {
    if (c.origin?.key !== key) continue
    if (c.id === id || !start || subjectStartsWith(c.title, start)) dismissFeedCard(c.id)
  }
  return { ...card.origin, source: card.source, ...(start ? { subject: start } : {}) }
}

/**
 * Gives every pending card from one origin a new name for that origin, which is also the name
 * shown at the top of the card. Returns how many cards changed.
 */
export function renameFeedOrigin(key: string, name: string): number {
  const cards = listFeed().filter((c) => c.origin?.key === key && c.origin.name !== name)
  for (const c of cards) saveFeedCard({ ...c, meta: name, origin: { key, name } })
  return cards.length
}

/** Files a pending card under a project, or under none. Returns whether there was such a card. */
export function setFeedCardProject(id: string, projectId: string | null): boolean {
  const card = listFeed().find((c) => c.id === id)
  if (!card) return false
  // An undefined field is left out when the card is saved.
  saveFeedCard({ ...card, projectId: projectId ?? undefined, projectTried: true })
  return true
}

/** Forgets handled entries after 60 days; by then the source no longer reports them as new. */
export function pruneFeed(): void {
  open()
    .prepare("DELETE FROM feed WHERE state != 'new' AND at < ?")
    .run(Date.now() - 60 * 24 * 60 * 60_000)
}

const startOfToday = (): number => new Date().setHours(0, 0, 0, 0)

const toTodoList = (r: {
  id: string
  project_id: string
  name: string
  created_at: number
}): TodoList => ({ id: r.id, projectId: r.project_id, name: r.name, createdAt: r.created_at })

/** Every list of tasks, oldest first, or those of one project. */
export function listTodoLists(projectId?: string): TodoList[] {
  const rows = open().prepare('SELECT * FROM todo_lists ORDER BY created_at, rowid').all() as {
    id: string
    project_id: string
    name: string
    created_at: number
  }[]
  return rows.map(toTodoList).filter((l) => !projectId || l.projectId === projectId)
}

/** Adds a named list of tasks to a project. A list of that name already there is returned as it is. */
export function addTodoList(projectId: string, name: string): TodoList {
  const title = name.trim().slice(0, 120)
  if (!title) throw new Error('A list needs a name.')
  if (!getProject(projectId)) throw new Error('That project no longer exists.')
  const same = listTodoLists(projectId).find((l) => l.name.toLowerCase() === title.toLowerCase())
  if (same) return same
  const list: TodoList = { id: randomUUID(), projectId, name: title, createdAt: Date.now() }
  open()
    .prepare('INSERT INTO todo_lists (id, project_id, name, created_at) VALUES (?, ?, ?, ?)')
    .run(list.id, projectId, title, list.createdAt)
  record('todolist.added', `Added the To Do list "${title}"`, list)
  return list
}

export function renameTodoList(id: string, name: string): void {
  const title = name.trim().slice(0, 120)
  const list = listTodoLists().find((l) => l.id === id)
  if (!list || !title || list.name === title) return
  open().prepare('UPDATE todo_lists SET name = ? WHERE id = ?').run(title, id)
  record('todolist.renamed', `Renamed the To Do list "${list.name}" to "${title}"`, {
    ...list,
    to: title
  })
}

/** Deletes a list and the tasks in it. */
export function removeTodoList(id: string): void {
  const list = listTodoLists().find((l) => l.id === id)
  if (!list) return
  const tasks = listTodos().filter((t) => t.listId === id)
  record('todolist.removed', `Deleted the To Do list "${list.name}" and the tasks in it`, {
    ...list,
    tasks
  })
  together(() => {
    open().prepare('DELETE FROM todos WHERE list_id = ?').run(id)
    open().prepare('DELETE FROM todo_lists WHERE id = ?').run(id)
  })
}

/**
 * Open tasks oldest first, then tasks checked off today. Every task is in a list of a project.
 * Tasks checked off before today are deleted here, so they leave the list the day after.
 */
export function listTodos(): Todo[] {
  const db = open()
  const old = db
    .prepare('SELECT * FROM todos WHERE done_at < ? AND list_id IS NOT NULL')
    .all(startOfToday()) as { title: string }[]
  if (old.length > 0) {
    actor.run('app', () => {
      for (const t of old) record('todo.cleared', `Cleared the finished task "${t.title}"`, t)
    })
    db.prepare('DELETE FROM todos WHERE done_at < ? AND list_id IS NOT NULL').run(startOfToday())
  }
  const rows = db
    .prepare(
      `SELECT t.id, t.title, t.origin, t.url, t.created_at, t.done_at, t.list_id,
              l.project_id AS project_id
       FROM todos t JOIN todo_lists l ON l.id = t.list_id
       ORDER BY t.done_at IS NOT NULL, t.done_at, t.created_at`
    )
    .all() as {
    id: string
    title: string
    origin: string | null
    url: string | null
    created_at: number
    done_at: number | null
    list_id: string
    project_id: string
  }[]
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    origin: r.origin ?? undefined,
    url: r.url ?? undefined,
    createdAt: r.created_at,
    doneAt: r.done_at ?? undefined,
    listId: r.list_id,
    projectId: r.project_id
  }))
}

/**
 * Adds a task to a list: the one named, or else the first list of the project named, which gets
 * one if it has none. An open task with the same title and link in that list is not added twice.
 */
export function addTodo(todo: NewTodo): Todo {
  const title = todo.title.trim().slice(0, 300)
  if (!title) throw new Error('A task needs a title.')
  let list = todo.listId ? listTodoLists().find((l) => l.id === todo.listId) : undefined
  if (todo.listId && !list) throw new Error('That To Do list no longer exists.')
  if (!list) {
    if (!todo.projectId || !getProject(todo.projectId)) {
      throw new Error('A task goes on a To Do list of a project.')
    }
    list = listTodoLists(todo.projectId)[0] ?? addTodoList(todo.projectId, FIRST_TODO_LIST)
  }
  const listId = list.id
  const same = listTodos().find(
    (t) => !t.doneAt && t.title === title && t.url === todo.url && t.listId === listId
  )
  if (same) return same
  const full: Todo = {
    id: randomUUID(),
    title,
    origin: todo.origin,
    url: todo.url,
    createdAt: Date.now(),
    listId,
    projectId: list.projectId
  }
  open()
    .prepare(
      'INSERT INTO todos (id, title, origin, url, created_at, project_id, list_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      full.id,
      full.title,
      full.origin ?? null,
      full.url ?? null,
      full.createdAt,
      full.projectId,
      listId
    )
  record('todo.added', `Added the task "${full.title}" to "${list.name}"`, full)
  return full
}

const todoRow = (id: string): { title: string } | undefined =>
  open().prepare('SELECT * FROM todos WHERE id = ?').get(id) as { title: string } | undefined

export function setTodoDone(id: string, done: boolean): void {
  const todo = todoRow(id)
  if (todo) {
    record(
      done ? 'todo.done' : 'todo.reopened',
      `${done ? 'Checked off' : 'Reopened'} the task "${todo.title}"`,
      todo
    )
  }
  open()
    .prepare('UPDATE todos SET done_at = ? WHERE id = ?')
    .run(done ? Date.now() : null, id)
}

export function removeTodo(id: string): void {
  const todo = todoRow(id)
  if (todo) record('todo.removed', `Removed the task "${todo.title}"`, todo)
  open().prepare('DELETE FROM todos WHERE id = ?').run(id)
}

const toProject = (r: { id: string; title: string; created_at: number; data: string }): Project => {
  const data = JSON.parse(r.data) as Omit<Project, 'id' | 'title' | 'createdAt' | 'features'> &
    Partial<Pick<Project, 'features'>> & {
      kind?: 'general' | 'tech'
      trelloBoard?: unknown
      trelloBoards?: unknown
    }
  // Projects saved while tickets belonged to Trello boards named the boards.
  delete data.trelloBoard
  delete data.trelloBoards
  // Projects saved before features could be picked had a kind: a general one had tasks and
  // shopping lists, a tech one tasks and the software side. Before kinds, all were tech.
  const { kind, ...rest } = data
  const features = Array.isArray(data.features)
    ? PROJECT_FEATURES.filter((f) => data.features!.includes(f))
    : kind === 'general'
      ? (['todos', 'shopping'] as ProjectFeature[])
      : (['todos', 'github'] as ProjectFeature[])
  return {
    ...rest,
    features,
    id: r.id,
    title: r.title,
    createdAt: r.created_at
  }
}

/** Every project, in the order they were made. */
export function listProjects(): Project[] {
  const rows = open().prepare('SELECT * FROM projects ORDER BY created_at').all() as {
    id: string
    title: string
    created_at: number
    data: string
  }[]
  return rows.map(toProject)
}

export function getProject(id: string): Project | undefined {
  return listProjects().find((p) => p.id === id)
}

/** Saves a new project or the changes to one. The caller has checked the content. */
export function saveProject(project: Project): void {
  const { id, title, createdAt, ...rest } = project
  const before = getProject(id)
  open()
    .prepare(
      `INSERT INTO projects (id, title, created_at, data) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, data = excluded.data`
    )
    .run(id, title, createdAt, JSON.stringify(rest))
  if (!before) {
    record('project.added', `Created the project "${title}"`, project)
    // Every project starts with one list of tasks.
    open()
      .prepare('INSERT INTO todo_lists (id, project_id, name, created_at) VALUES (?, ?, ?, ?)')
      .run(randomUUID(), id, FIRST_TODO_LIST, Date.now())
  } else if (JSON.stringify(before) !== JSON.stringify(project)) {
    record('project.changed', `Changed the project "${title}"`, { before, after: project })
  }
}

/**
 * Deletes a project. The files of its knowledge base are the caller's to delete. Its To Do lists with their tasks and its shopping lists go with it. Its chats are kept and belong to no project from
 * then on, and its update cards are unfiled. Returns whether there was such a project.
 */
export function removeProject(id: string): boolean {
  const project = getProject(id)
  if (!project) return false
  record('project.removed', `Deleted the project "${project.title}"`, project)
  const db = open()
  db.prepare(
    'DELETE FROM todos WHERE list_id IN (SELECT id FROM todo_lists WHERE project_id = ?)'
  ).run(id)
  db.prepare('DELETE FROM todo_lists WHERE project_id = ?').run(id)
  db.prepare('UPDATE conversations SET project_id = NULL WHERE project_id = ?').run(id)
  db.prepare(
    'DELETE FROM shopping_items WHERE list_id IN (SELECT id FROM shopping_lists WHERE project_id = ?)'
  ).run(id)
  db.prepare('DELETE FROM shopping_lists WHERE project_id = ?').run(id)
  for (const card of listFeed()) {
    if (card.projectId === id) saveFeedCard({ ...card, projectId: undefined })
  }
  db.prepare('DELETE FROM board_tickets WHERE project_id = ?').run(id)
  db.prepare('DELETE FROM board_lists WHERE project_id = ?').run(id)
  db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  return true
}

/** A list of a project's board. */
export interface StoredList {
  id: string
  projectId: string
  name: string
}

/** A ticket as kept. `trello` is the card as last saved from Chrome, for one that came from there. */
export interface StoredTicket {
  id: string
  projectId: string
  listId: string
  title: string
  description?: string
  createdAt: number
  updatedAt: number
  exportedAt?: number
  trello?: ExportedTicket
}

interface TicketRow {
  id: string
  project_id: string
  list_id: string
  title: string
  description: string | null
  created_at: number
  updated_at: number
  exported_at: number | null
  data: string | null
}

const toTicket = (r: TicketRow): StoredTicket => ({
  id: r.id,
  projectId: r.project_id,
  listId: r.list_id,
  title: r.title,
  description: r.description ?? undefined,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  exportedAt: r.exported_at ?? undefined,
  trello: r.data ? (JSON.parse(r.data) as ExportedTicket) : undefined
})

const toList = (r: { id: string; project_id: string; name: string }): StoredList => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name
})

/** Runs several changes as one: all of them happen or none does. */
function together<T>(run: () => T): T {
  const db = open()
  db.exec('BEGIN')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/**
 * The lists of a project's board, in order. A board always has at least one list, so one with
 * none has not been set up yet and gets the lists every board starts with.
 */
export function listBoardLists(projectId: string): StoredList[] {
  const db = open()
  const read = (): StoredList[] =>
    (
      db
        .prepare(
          'SELECT id, project_id, name FROM board_lists WHERE project_id = ? ORDER BY position'
        )
        .all(projectId) as { id: string; project_id: string; name: string }[]
    ).map(toList)
  const lists = read()
  if (lists.length > 0) return lists
  together(() => seedLists(db, projectId))
  return read()
}

export function getBoardList(id: string): StoredList | undefined {
  const row = open()
    .prepare('SELECT id, project_id, name FROM board_lists WHERE id = ?')
    .get(id) as { id: string; project_id: string; name: string } | undefined
  return row && toList(row)
}

/** Writes the order of a board's lists, or of a list's tickets, as given. */
function reorder(table: 'board_lists' | 'board_tickets', ids: string[]): void {
  const set = open().prepare(`UPDATE ${table} SET position = ? WHERE id = ?`)
  ids.forEach((id, position) => set.run(position, id))
}

/** `ids` with `id` put at `index`, wherever it was before (if anywhere). */
function placed(ids: string[], id: string, index: number): string[] {
  const rest = ids.filter((x) => x !== id)
  const at = Math.max(0, Math.min(Math.trunc(Number(index)) || 0, rest.length))
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}

/** Adds a list at the end of a project's board. */
export function addBoardList(projectId: string, name: string): StoredList {
  const list: StoredList = { id: randomUUID(), projectId, name }
  const position = listBoardLists(projectId).length
  open()
    .prepare(
      'INSERT INTO board_lists (id, project_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(list.id, projectId, name, position, Date.now())
  record('list.added', `Added the list "${name}" to a board`, list)
  return list
}

export function renameBoardList(id: string, name: string): void {
  const list = getBoardList(id)
  if (!list || list.name === name) return
  open().prepare('UPDATE board_lists SET name = ? WHERE id = ?').run(name, id)
  record('list.renamed', `Renamed the list "${list.name}" to "${name}"`, { ...list, to: name })
}

/** Puts a list at `index` among the other lists of its board. */
export function moveBoardList(id: string, index: number): void {
  const list = getBoardList(id)
  if (!list) return
  const ids = listBoardLists(list.projectId).map((l) => l.id)
  together(() => reorder('board_lists', placed(ids, id, index)))
}

/** Deletes a list and its tickets. Throws for a board's only list. */
export function removeBoardList(id: string): void {
  const list = getBoardList(id)
  if (!list) return
  if (listBoardLists(list.projectId).length < 2) {
    throw new Error('A board needs at least one list.')
  }
  const tickets = listBoardTickets(list.projectId).filter((t) => t.listId === id)
  record('list.removed', `Deleted the list "${list.name}" and the tickets in it`, {
    ...list,
    tickets
  })
  together(() => {
    open().prepare('DELETE FROM board_tickets WHERE list_id = ?').run(id)
    open().prepare('DELETE FROM board_lists WHERE id = ?').run(id)
  })
}

const TICKET_COLUMNS =
  'id, project_id, list_id, title, description, created_at, updated_at, exported_at, data'

/** The tickets of a project's board, each list's in order. */
export function listBoardTickets(projectId: string): StoredTicket[] {
  const rows = open()
    .prepare(
      `SELECT ${TICKET_COLUMNS} FROM board_tickets WHERE project_id = ? ORDER BY position, created_at`
    )
    .all(projectId) as unknown as TicketRow[]
  return rows.map(toTicket)
}

export function countTickets(projectId: string): number {
  const row = open()
    .prepare('SELECT COUNT(*) AS n FROM board_tickets WHERE project_id = ?')
    .get(projectId) as { n: number }
  return row.n
}

export function getTicket(id: string): StoredTicket | undefined {
  const row = open().prepare(`SELECT ${TICKET_COLUMNS} FROM board_tickets WHERE id = ?`).get(id) as
    TicketRow | undefined
  return row && toTicket(row)
}

const ticketIds = (listId: string): string[] =>
  (
    open()
      .prepare('SELECT id FROM board_tickets WHERE list_id = ? ORDER BY position, created_at')
      .all(listId) as { id: string }[]
  ).map((r) => r.id)

/** Adds a ticket at the end of a list. The caller has checked the list and the text. */
export function addTicket(list: StoredList, title: string, description?: string): StoredTicket {
  const now = Date.now()
  const ticket: StoredTicket = {
    id: randomUUID(),
    projectId: list.projectId,
    listId: list.id,
    title,
    description: description || undefined,
    createdAt: now,
    updatedAt: now
  }
  open()
    .prepare(
      `INSERT INTO board_tickets
         (id, project_id, list_id, position, title, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      ticket.id,
      ticket.projectId,
      ticket.listId,
      ticketIds(list.id).length,
      title,
      ticket.description ?? null,
      now,
      now
    )
  record('ticket.added', `Added the ticket "${title}" to ${list.name}`, ticket)
  return ticket
}

/** The app's id for the ticket saved from this Trello card, if it has it. */
export function trelloTicketId(trelloId: string): string | undefined {
  const row = open().prepare('SELECT id FROM board_tickets WHERE trello_id = ?').get(trelloId) as
    { id: string } | undefined
  return row?.id
}

/**
 * Rewrites a ticket's description without it counting as a change by anyone: used when a
 * picture of a card saved from Trello arrives and the description starts showing the copy.
 */
export function relinkTicketDescription(id: string, description: string): void {
  open().prepare('UPDATE board_tickets SET description = ? WHERE id = ?').run(description, id)
}

/** Changes a ticket's title or description; null clears the description. */
export function updateTicket(
  id: string,
  patch: { title?: string; description?: string | null }
): void {
  const before = getTicket(id)
  if (!before) return
  const title = patch.title ?? before.title
  const description =
    patch.description === undefined ? (before.description ?? null) : patch.description || null
  if (title === before.title && description === (before.description ?? null)) return
  open()
    .prepare('UPDATE board_tickets SET title = ?, description = ?, updated_at = ? WHERE id = ?')
    .run(title, description, Date.now(), id)
  record('ticket.changed', `Changed the ticket "${title}"`, {
    id,
    before: { title: before.title, description: before.description },
    after: { title, description }
  })
}

/**
 * Puts a ticket at `index` among the other tickets of a list of its own project. Returns
 * whether anything was there to move.
 */
export function moveTicket(id: string, listId: string, index: number): boolean {
  const ticket = getTicket(id)
  const list = getBoardList(listId)
  if (!ticket || !list || list.projectId !== ticket.projectId) return false
  together(() => {
    open()
      .prepare('UPDATE board_tickets SET list_id = ?, updated_at = ? WHERE id = ?')
      .run(listId, ticket.listId === listId ? ticket.updatedAt : Date.now(), id)
    reorder('board_tickets', placed(ticketIds(listId), id, index))
    if (ticket.listId !== listId) reorder('board_tickets', ticketIds(ticket.listId))
  })
  if (ticket.listId !== listId) {
    record('ticket.moved', `Moved the ticket "${ticket.title}" to ${list.name}`, {
      id,
      from: ticket.listId,
      to: listId
    })
  }
  return true
}

/**
 * Keeps a card saved from Trello in a list. A card the app already has is brought up to date
 * and, if it was in another list or project, moved to the end of this one. Returns whether the
 * app already had it.
 */
export function saveTrelloTicket(
  list: StoredList,
  card: ExportedTicket,
  /** The ticket's description: the card's, made ready for the app (projects/trello.ts). */
  description: string | undefined
): boolean {
  const db = open()
  const now = Date.now()
  const had = db
    .prepare('SELECT id, list_id FROM board_tickets WHERE trello_id = ?')
    .get(card.id) as { id: string; list_id: string } | undefined
  together(() => {
    if (!had) {
      db.prepare(
        `INSERT INTO board_tickets
           (id, project_id, list_id, position, title, description, created_at, updated_at,
            trello_id, exported_at, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(),
        list.projectId,
        list.id,
        ticketIds(list.id).length,
        card.title,
        description ?? null,
        now,
        now,
        card.id,
        now,
        JSON.stringify(card)
      )
      return
    }
    db.prepare(
      `UPDATE board_tickets SET project_id = ?, list_id = ?, title = ?, description = ?,
         updated_at = ?, exported_at = ?, data = ? WHERE id = ?`
    ).run(
      list.projectId,
      list.id,
      card.title,
      description ?? null,
      now,
      now,
      JSON.stringify(card),
      had.id
    )
    if (had.list_id !== list.id) {
      reorder('board_tickets', placed(ticketIds(list.id), had.id, Number.MAX_SAFE_INTEGER))
      reorder('board_tickets', ticketIds(had.list_id))
    }
  })
  record(
    had ? 'ticket.updated' : 'ticket.added',
    `${had ? 'Updated' : 'Saved'} the ticket "${card.title}" from Trello in ${list.name}`,
    { projectId: list.projectId, listId: list.id, trelloId: card.id, url: card.url }
  )
  return had !== undefined
}

/** Deletes a ticket. Returns whether there was one. */
export function removeTicket(id: string): boolean {
  const kept = getTicket(id)
  if (!kept) return false
  open().prepare('DELETE FROM board_tickets WHERE id = ?').run(id)
  together(() => reorder('board_tickets', ticketIds(kept.listId)))
  record('ticket.removed', `Removed the ticket "${kept.title}"`, kept)
  return true
}

/** A file attached to a ticket. The file itself is in the app's folder. */
export interface StoredAttachment {
  id: string
  ticketId: string
  name: string
  bytes: number
  addedAt: number
  /** The attachment's id on Trello, for a file that came with a card saved from there. */
  trelloId?: string
}

interface AttachmentRow {
  id: string
  ticket_id: string
  name: string
  bytes: number
  added_at: number
  trello_id: string | null
}

const toAttachment = (r: AttachmentRow): StoredAttachment => ({
  id: r.id,
  ticketId: r.ticket_id,
  name: r.name,
  bytes: r.bytes,
  addedAt: r.added_at,
  trelloId: r.trello_id ?? undefined
})

export const ticketExists = (id: string): boolean =>
  open().prepare('SELECT 1 FROM board_tickets WHERE id = ?').get(id) !== undefined

/** The files attached to the tickets of a project's board, oldest first. */
export function listAttachments(projectId: string): StoredAttachment[] {
  const rows = open()
    .prepare(
      `SELECT a.* FROM board_attachments a JOIN board_tickets t ON t.id = a.ticket_id
       WHERE t.project_id = ? ORDER BY a.added_at`
    )
    .all(projectId) as unknown as AttachmentRow[]
  return rows.map(toAttachment)
}

export function ticketAttachments(ticketId: string): StoredAttachment[] {
  const rows = open()
    .prepare('SELECT * FROM board_attachments WHERE ticket_id = ? ORDER BY added_at')
    .all(ticketId) as unknown as AttachmentRow[]
  return rows.map(toAttachment)
}

export const countAttachments = (ticketId: string): number => ticketAttachments(ticketId).length

export function getAttachment(id: string): StoredAttachment | undefined {
  const row = open().prepare('SELECT * FROM board_attachments WHERE id = ?').get(id) as
    AttachmentRow | undefined
  return row && toAttachment(row)
}

export function addAttachment(file: StoredAttachment): void {
  open()
    .prepare(
      `INSERT INTO board_attachments (id, ticket_id, name, bytes, added_at, trello_id)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(file.id, file.ticketId, file.name, file.bytes, file.addedAt, file.trelloId ?? null)
  record('ticket.attached', `Attached "${file.name}" to a ticket`, file)
}

export function removeAttachment(id: string): void {
  const file = getAttachment(id)
  if (!file) return
  open().prepare('DELETE FROM board_attachments WHERE id = ?').run(id)
  record('ticket.detached', `Removed "${file.name}" from a ticket`, file)
}

/** Forgets the files of tickets that no longer exist. */
export function dropOrphanAttachments(): void {
  open()
    .prepare('DELETE FROM board_attachments WHERE ticket_id NOT IN (SELECT id FROM board_tickets)')
    .run()
}

/** A file of a project's knowledge base, without its text. */
export interface StoredProjectFile {
  id: string
  projectId: string
  name: string
  bytes: number
  addedAt: number
  /** How many characters of text were read out of it. */
  chars: number
  /** The email it was saved from, for one that came off an email card. */
  email?: EmailSource
}

/** The files of one project's knowledge base, or of every project's, oldest first. */
export function listProjectFiles(projectId?: string): StoredProjectFile[] {
  const rows = open()
    .prepare(
      `SELECT id, project_id, name, bytes, added_at, length(text) AS chars, source FROM project_files
       ${projectId === undefined ? '' : 'WHERE project_id = ?'} ORDER BY added_at, name`
    )
    .all(...(projectId === undefined ? [] : [projectId])) as {
    id: string
    project_id: string
    name: string
    bytes: number
    added_at: number
    chars: number
    source: string | null
  }[]
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    bytes: r.bytes,
    addedAt: r.added_at,
    chars: r.chars,
    email: toEmail(r.source)
  }))
}

/** The text read out of a knowledge-base file; empty if it has none or is gone. */
export function projectFileText(id: string): string {
  const row = open().prepare('SELECT text FROM project_files WHERE id = ?').get(id) as
    { text: string } | undefined
  return row?.text ?? ''
}

export function addProjectFile(
  file: Omit<StoredProjectFile, 'chars'> & { text: string },
  projectTitle: string
): void {
  open()
    .prepare(
      `INSERT INTO project_files (id, project_id, name, bytes, text, added_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      file.id,
      file.projectId,
      file.name,
      file.bytes,
      file.text,
      file.addedAt,
      file.email ? JSON.stringify(file.email) : null
    )
  record(
    'knowledge.added',
    `Added "${file.name}" to the knowledge base of the project "${projectTitle}"`,
    { id: file.id, projectId: file.projectId, name: file.name, bytes: file.bytes }
  )
}

/** Takes a file out of a knowledge base. Returns it, or undefined if there was none. */
export function removeProjectFile(id: string): StoredProjectFile | undefined {
  const file = listProjectFiles().find((f) => f.id === id)
  if (!file) return undefined
  open().prepare('DELETE FROM project_files WHERE id = ?').run(id)
  open().prepare('DELETE FROM project_vectors WHERE file_id = ?').run(id)
  record('knowledge.removed', `Removed "${file.name}" from a project's knowledge base`, file)
  return file
}

/** The knowledge-base files that have text but no vectors made by this model yet. */
export function filesWithoutVectors(model: string): string[] {
  const rows = open()
    .prepare(
      `SELECT id FROM project_files f WHERE length(text) > 0 AND NOT EXISTS
         (SELECT 1 FROM project_vectors v WHERE v.file_id = f.id AND v.model = ?)
       ORDER BY added_at`
    )
    .all(model) as { id: string }[]
  return rows.map((r) => r.id)
}

/** Replaces a file's vectors. Does nothing if the file has been removed meanwhile. */
export function saveFileVectors(
  fileId: string,
  model: string,
  vectors: { start: number; vector: Float32Array }[]
): void {
  const db = open()
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM project_vectors WHERE file_id = ?').run(fileId)
    if (db.prepare('SELECT 1 FROM project_files WHERE id = ?').get(fileId)) {
      const insert = db.prepare(
        'INSERT INTO project_vectors (file_id, start, model, vector) VALUES (?, ?, ?, ?)'
      )
      for (const v of vectors) {
        const bytes = new Uint8Array(v.vector.buffer, v.vector.byteOffset, v.vector.byteLength)
        insert.run(fileId, v.start, model, bytes)
      }
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/** The vectors this model made for the passages of a project's files. */
export function projectVectors(
  projectId: string,
  model: string
): { fileId: string; start: number; vector: Float32Array }[] {
  const rows = open()
    .prepare(
      `SELECT v.file_id, v.start, v.vector FROM project_vectors v
       JOIN project_files f ON f.id = v.file_id WHERE f.project_id = ? AND v.model = ?`
    )
    .all(projectId, model) as { file_id: string; start: number; vector: Uint8Array }[]
  return rows.map((r) => ({
    fileId: r.file_id,
    start: r.start,
    // Copied, so the floats start where floats may start.
    vector: new Float32Array(r.vector.slice().buffer)
  }))
}

interface ReminderRow {
  id: string
  title: string
  details: string | null
  url: string | null
  due_at: number
  channels: string
  created_at: number
}

const toReminder = (r: ReminderRow): Reminder => ({
  id: r.id,
  title: r.title,
  details: r.details ?? undefined,
  url: r.url ?? undefined,
  dueAt: r.due_at,
  channels: JSON.parse(r.channels) as ReminderChannel[],
  createdAt: r.created_at
})

/** Reminders that have not gone off yet, soonest first. */
export function listReminders(): Reminder[] {
  const rows = open()
    .prepare('SELECT * FROM reminders WHERE fired_at IS NULL ORDER BY due_at')
    .all() as unknown as ReminderRow[]
  return rows.map(toReminder)
}

export function addReminder(reminder: NewReminder): Reminder {
  const title = reminder.title.trim().slice(0, 200)
  if (!title) throw new Error('A reminder needs a title.')
  const full: Reminder = {
    id: randomUUID(),
    title,
    details: reminder.details?.trim().slice(0, 2000) || undefined,
    url: reminder.url,
    dueAt: reminder.dueAt,
    channels: [...new Set(reminder.channels)],
    createdAt: Date.now()
  }
  open()
    .prepare(
      'INSERT INTO reminders (id, title, details, url, due_at, channels, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      full.id,
      full.title,
      full.details ?? null,
      full.url ?? null,
      full.dueAt,
      JSON.stringify(full.channels),
      full.createdAt
    )
  record('reminder.added', `Set the reminder "${full.title}"`, full)
  return full
}

/** Returns whether there was such a reminder still waiting. */
export function removeReminder(id: string): boolean {
  const reminder = listReminders().find((r) => r.id === id)
  if (!reminder) return false
  record('reminder.removed', `Cancelled the reminder "${reminder.title}"`, reminder)
  open().prepare('DELETE FROM reminders WHERE id = ?').run(id)
  return true
}

/**
 * Moves a waiting reminder to a new time. Returns the changed reminder, or null if it has
 * already gone off or been cancelled.
 */
export function rescheduleReminder(id: string, dueAt: number): Reminder | null {
  const reminder = listReminders().find((r) => r.id === id)
  if (!reminder) return null
  open().prepare('UPDATE reminders SET due_at = ? WHERE id = ?').run(dueAt, id)
  const moved = { ...reminder, dueAt }
  record('reminder.rescheduled', `Moved the reminder "${reminder.title}"`, {
    reminder: moved,
    from: reminder.dueAt,
    to: dueAt
  })
  return moved
}

/**
 * Takes the reminders whose time has come. They are marked as gone off here, before anything
 * is delivered, so that none can go off twice.
 */
export function takeDueReminders(now: number): Reminder[] {
  const due = listReminders().filter((r) => r.dueAt <= now)
  for (const r of due)
    open().prepare('UPDATE reminders SET fired_at = ? WHERE id = ?').run(now, r.id)
  return due
}

interface ShoppingItemRow {
  id: string
  list_id: string
  name: string
  quantity: string | null
  price: number | null
  store: string | null
  url: string | null
  done_at: number | null
}

/** A new line for a shopping list. */
export type NewShoppingItem = Pick<ShoppingItem, 'name' | 'quantity'>

/**
 * Every shopping list with its items in the order they were added, newest list first. A list
 * belongs to a project with the shopping feature; rows left in none, or in a project with it switched off, are not
 * listed.
 */
export function listShoppingLists(): ShoppingList[] {
  const db = open()
  const items = db
    .prepare('SELECT * FROM shopping_items ORDER BY rowid')
    .all() as unknown as ShoppingItemRow[]
  const lists = db.prepare('SELECT * FROM shopping_lists ORDER BY created_at DESC').all() as {
    id: string
    name: string
    origin: string | null
    url: string | null
    currency: string | null
    created_at: number
    completed_at: number | null
    project_id: string | null
  }[]
  const general = new Set(
    listProjects()
      .filter((p) => p.features.includes('shopping'))
      .map((p) => p.id)
  )
  return lists.flatMap((l) =>
    l.project_id && general.has(l.project_id)
      ? [
          {
            id: l.id,
            name: l.name,
            origin: l.origin ?? undefined,
            url: l.url ?? undefined,
            currency: l.currency ?? undefined,
            createdAt: l.created_at,
            completedAt: l.completed_at ?? undefined,
            projectId: l.project_id,
            items: items
              .filter((i) => i.list_id === l.id)
              .map((i) => ({
                id: i.id,
                name: i.name,
                quantity: i.quantity ?? undefined,
                price: i.price ?? undefined,
                store: i.store ?? undefined,
                url: i.url ?? undefined,
                doneAt: i.done_at ?? undefined
              }))
          }
        ]
      : []
  )
}

const shoppingList = (id: string): ShoppingList | undefined =>
  listShoppingLists().find((l) => l.id === id)

export function createShoppingList(list: {
  name: string
  origin?: string
  url?: string
  items?: NewShoppingItem[]
  /** The project the list belongs to; one with the shopping feature. */
  projectId: string
}): ShoppingList {
  const name = list.name.trim().slice(0, 120)
  if (!name) throw new Error('A shopping list needs a name.')
  const id = randomUUID()
  const project = getProject(list.projectId)
  if (!project) throw new Error('That project no longer exists.')
  if (!project.features.includes('shopping')) {
    throw new Error('Shopping lists are not switched on for that project.')
  }
  open()
    .prepare(
      'INSERT INTO shopping_lists (id, name, origin, url, created_at, project_id) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      id,
      name,
      list.origin?.trim().slice(0, 120) || null,
      list.url ?? null,
      Date.now(),
      project.id
    )
  record('shopping.list_added', `Created the shopping list "${name}"`, { id, ...list })
  if (list.items?.length) addShoppingItems(id, list.items)
  return shoppingList(id)!
}

export function removeShoppingList(id: string): void {
  const list = shoppingList(id)
  if (!list) return
  record('shopping.list_removed', `Removed the shopping list "${list.name}"`, list)
  open().prepare('DELETE FROM shopping_items WHERE list_id = ?').run(id)
  open().prepare('DELETE FROM shopping_lists WHERE id = ?').run(id)
}

/** Marks a list completed, which archives it, or reopens it. Returns false if there is no such list. */
export function setShoppingListCompleted(id: string, completed: boolean): boolean {
  const list = shoppingList(id)
  if (!list) return false
  if (Boolean(list.completedAt) === completed) return true
  open()
    .prepare('UPDATE shopping_lists SET completed_at = ? WHERE id = ?')
    .run(completed ? Date.now() : null, id)
  record(
    completed ? 'shopping.list_completed' : 'shopping.list_reopened',
    `${completed ? 'Completed and archived' : 'Reopened'} the shopping list "${list.name}"`,
    list
  )
  return true
}

/** Adds lines to a list and returns the list as it now stands. */
export function addShoppingItems(listId: string, items: NewShoppingItem[]): ShoppingList {
  const list = shoppingList(listId)
  if (!list) throw new Error('No shopping list with that id.')
  const insert = open().prepare(
    'INSERT INTO shopping_items (id, list_id, name, quantity) VALUES (?, ?, ?, ?)'
  )
  const added: string[] = []
  for (const item of items) {
    const name = item.name.trim().slice(0, 200)
    if (!name) continue
    insert.run(randomUUID(), listId, name, item.quantity?.trim().slice(0, 40) || null)
    added.push(name)
  }
  if (added.length > 0) {
    record(
      'shopping.items_added',
      `Added ${added.join(', ')} to the shopping list "${list.name}"`,
      {
        listId,
        items
      }
    )
  }
  return shoppingList(listId)!
}

/** The stored item and the name of the list it is on. */
function shoppingItemRow(id: string): (ShoppingItemRow & { list: string }) | undefined {
  return open()
    .prepare(
      `SELECT i.*, l.name AS list FROM shopping_items i
       JOIN shopping_lists l ON l.id = i.list_id WHERE i.id = ?`
    )
    .get(id) as unknown as (ShoppingItemRow & { list: string }) | undefined
}

/**
 * Renames an item, changes its quantity (empty or null clears it), checks it off or back on,
 * or changes its price estimate (null clears the price, and with it where the price came from).
 * Returns false if there is no such item.
 */
export function updateShoppingItem(
  id: string,
  patch: {
    name?: string
    quantity?: string | null
    done?: boolean
    price?: number | null
    store?: string
    url?: string
  }
): boolean {
  const item = shoppingItemRow(id)
  if (!item) return false
  const name = patch.name?.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (name && name !== item.name) {
    open().prepare('UPDATE shopping_items SET name = ? WHERE id = ?').run(name, id)
    record(
      'shopping.item_renamed',
      `Renamed ${item.name} to ${name} on the shopping list "${item.list}"`,
      { item, name }
    )
  }
  if (patch.quantity !== undefined) {
    const quantity = patch.quantity?.replace(/\s+/g, ' ').trim().slice(0, 60) || null
    if (quantity !== item.quantity) {
      open().prepare('UPDATE shopping_items SET quantity = ? WHERE id = ?').run(quantity, id)
      record(
        'shopping.item_quantity',
        quantity
          ? `Set the quantity of ${name || item.name} to ${quantity} on the shopping list "${item.list}"`
          : `Cleared the quantity of ${name || item.name} on the shopping list "${item.list}"`,
        { item, quantity }
      )
    }
  }
  if (patch.done !== undefined) {
    open()
      .prepare('UPDATE shopping_items SET done_at = ? WHERE id = ?')
      .run(patch.done ? Date.now() : null, id)
    record(
      patch.done ? 'shopping.item_done' : 'shopping.item_reopened',
      `${patch.done ? 'Checked off' : 'Unchecked'} ${item.name} on the shopping list "${item.list}"`,
      item
    )
  }
  if (patch.price !== undefined) {
    const price =
      patch.price !== null && Number.isFinite(patch.price) && patch.price >= 0 && patch.price < 1e9
        ? Math.round(patch.price * 100) / 100
        : null
    open()
      .prepare('UPDATE shopping_items SET price = ?, store = ?, url = ? WHERE id = ?')
      .run(
        price,
        (price !== null && patch.store?.trim().slice(0, 80)) || null,
        (price !== null && patch.url) || null,
        id
      )
    record(
      'shopping.item_priced',
      price === null
        ? `Cleared the price of ${item.name} on the shopping list "${item.list}"`
        : `Priced ${item.name} at ${price} on the shopping list "${item.list}"`,
      { item, price, store: patch.store, url: patch.url }
    )
  }
  return true
}

/**
 * Moves a list to another project with the shopping feature. Throws when there is no such list, or the project
 * is not one that has shopping lists.
 */
export function setShoppingListProject(id: string, projectId: string): void {
  const list = shoppingList(id)
  if (!list) throw new Error('That shopping list no longer exists.')
  const project = getProject(projectId)
  if (!project) throw new Error('That project no longer exists.')
  if (!project.features.includes('shopping')) {
    throw new Error('Shopping lists are not switched on for that project.')
  }
  if (list.projectId === project.id) return
  open().prepare('UPDATE shopping_lists SET project_id = ? WHERE id = ?').run(project.id, id)
  record(
    'shopping.list_filed',
    `Moved the shopping list "${list.name}" to the project "${project.title}"`,
    { id, projectId: project.id, before: list.projectId }
  )
}

export function setShoppingCurrency(listId: string, currency: string): void {
  open().prepare('UPDATE shopping_lists SET currency = ? WHERE id = ?').run(currency, listId)
}

export function removeShoppingItem(id: string): boolean {
  const item = shoppingItemRow(id)
  if (!item) return false
  record(
    'shopping.item_removed',
    `Removed ${item.name} from the shopping list "${item.list}"`,
    item
  )
  open().prepare('DELETE FROM shopping_items WHERE id = ?').run(id)
  return true
}

interface BookmarkRow {
  id: string
  parent_id: string | null
  kind: string
  title: string
  url: string | null
  source: string | null
  story: number
  created_at: number
}

const toBookmark = (r: BookmarkRow): Bookmark => ({
  id: r.id,
  kind: r.kind === 'folder' ? 'folder' : 'link',
  parentId: r.parent_id ?? undefined,
  title: r.title,
  url: r.url ?? undefined,
  source: r.source ?? undefined,
  story: r.story ? true : undefined,
  createdAt: r.created_at
})

/** Every bookmark and folder, in the order they show within their folder. */
export function listBookmarks(): Bookmark[] {
  const rows = open()
    .prepare('SELECT * FROM bookmarks ORDER BY position, rowid')
    .all() as unknown as BookmarkRow[]
  return rows.map(toBookmark)
}

const bookmark = (id: string): Bookmark | undefined => {
  const row = open().prepare('SELECT * FROM bookmarks WHERE id = ?').get(id) as
    BookmarkRow | undefined
  return row && toBookmark(row)
}

/** The address as stored, or undefined if it is not a web page's. */
export function bookmarkUrl(url: string): string | undefined {
  const trimmed = url.trim()
  // "example.com" is taken as a web address, the way a browser's address bar takes it.
  const full = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(full)
    return /^https?:$/.test(parsed.protocol) && parsed.hostname.includes('.')
      ? parsed.href
      : undefined
  } catch {
    return undefined
  }
}

/** The kept copy of a story, marked as opened now; undefined if it was never read. */
export function openSavedArticle(url: string): Article | undefined {
  const row = open().prepare('SELECT data FROM articles WHERE url = ?').get(url) as
    { data: string } | undefined
  if (!row) return undefined
  try {
    const article = JSON.parse(row.data) as Article
    open().prepare('UPDATE articles SET opened_at = ? WHERE url = ?').run(Date.now(), url)
    return article
  } catch {
    // A copy that cannot be read is dropped, and the story is fetched again.
    open().prepare('DELETE FROM articles WHERE url = ?').run(url)
    return undefined
  }
}

/** Keeps a story that has just been fetched for the reader. */
export function saveArticle(url: string, about: ArticleAbout, article: Article): void {
  open()
    .prepare(
      `INSERT OR REPLACE INTO articles (url, title, source, published_at, opened_at, minutes, data)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      url,
      about.title || article.title || url,
      about.source || article.site || null,
      about.at || null,
      Date.now(),
      article.minutes,
      JSON.stringify(article)
    )
}

/** Adds the AI's short points to a kept story. Does nothing if the story is not kept. */
export function saveArticleTldr(url: string, tldr: string[]): void {
  const db = open()
  const row = db.prepare('SELECT data FROM articles WHERE url = ?').get(url) as
    { data: string } | undefined
  if (!row) return
  const article = JSON.parse(row.data) as Article
  db.prepare('UPDATE articles SET data = ? WHERE url = ?').run(
    JSON.stringify({ ...article, tldr }),
    url
  )
}

/** The addresses of every kept story: the ones the user has opened. */
export function readArticleUrls(): Set<string> {
  const rows = open().prepare('SELECT url FROM articles').all() as { url: string }[]
  return new Set(rows.map((r) => r.url))
}

/** Every kept story, the most recently opened first. */
export function listReadArticles(): ReadArticle[] {
  const rows = open()
    .prepare(
      'SELECT url, title, source, published_at, opened_at, minutes FROM articles ORDER BY opened_at DESC'
    )
    .all() as {
    url: string
    title: string
    source: string | null
    published_at: number | null
    opened_at: number
    minutes: number
  }[]
  return rows.map((r) => ({
    url: r.url,
    title: r.title,
    source: r.source ?? undefined,
    at: r.published_at ?? undefined,
    openedAt: r.opened_at,
    minutes: r.minutes
  }))
}

/** Deletes one kept story, by its address. */
export function deleteReadArticle(url: string): void {
  const { changes } = open().prepare('DELETE FROM articles WHERE url = ?').run(url)
  if (changes > 0) record('news.historyRemoved', 'Removed a story from the news history')
}

/** Deletes every kept story. */
export function clearReadArticles(): void {
  const { n } = open().prepare('SELECT COUNT(*) AS n FROM articles').get() as { n: number }
  if (n === 0) return
  open().exec('DELETE FROM articles')
  record('news.historyCleared', `Cleared the news history (${n} ${n === 1 ? 'story' : 'stories'})`)
}

const nextBookmarkPosition = (): number =>
  (
    open().prepare('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM bookmarks').get() as {
      next: number
    }
  ).next

/** The folder with that id, or undefined; throws if the id names something else. */
function bookmarkFolder(id: string | undefined | null): string | null {
  if (!id) return null
  if (bookmark(id)?.kind !== 'folder') throw new Error('That folder no longer exists.')
  return id
}

export function isBookmarked(url: string): boolean {
  return Boolean(open().prepare('SELECT 1 FROM bookmarks WHERE url = ? LIMIT 1').get(url))
}

/** Saves a page. One already saved in the same folder is returned unchanged. */
export function addBookmark(input: NewBookmark): Bookmark {
  const url = bookmarkUrl(input.url)
  if (!url) throw new Error('A bookmark needs a web address, such as https://example.com.')
  const parent = bookmarkFolder(input.parentId)
  const same = open()
    .prepare("SELECT id FROM bookmarks WHERE kind = 'link' AND url = ? AND parent_id IS ?")
    .get(url, parent) as { id: string } | undefined
  if (same) return bookmark(same.id)!
  const id = randomUUID()
  open()
    .prepare(
      `INSERT INTO bookmarks (id, parent_id, kind, title, url, source, story, position, created_at)
       VALUES (?, ?, 'link', ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      parent,
      input.title.trim().slice(0, 300) || new URL(url).hostname,
      url,
      input.source?.trim().slice(0, 120) || null,
      input.story ? 1 : 0,
      nextBookmarkPosition(),
      Date.now()
    )
  const full = bookmark(id)!
  record('bookmark.added', `Bookmarked "${full.title}"`, full)
  return full
}

export function addBookmarkFolder(name: string, parentId?: string): Bookmark {
  const title = name.trim().slice(0, 120)
  if (!title) throw new Error('A folder needs a name.')
  const id = randomUUID()
  open()
    .prepare(
      `INSERT INTO bookmarks (id, parent_id, kind, title, position, created_at)
       VALUES (?, ?, 'folder', ?, ?, ?)`
    )
    .run(id, bookmarkFolder(parentId), title, nextBookmarkPosition(), Date.now())
  const full = bookmark(id)!
  record('bookmark.folder_added', `Created the bookmarks folder "${title}"`, full)
  return full
}

/** A folder's id with the ids of everything inside it, however deep. */
function bookmarkTree(id: string, all: Bookmark[]): string[] {
  return [id, ...all.filter((b) => b.parentId === id).flatMap((b) => bookmarkTree(b.id, all))]
}

/** Renames, re-addresses or moves a bookmark or folder. `parentId: null` is the top level. */
export function updateBookmark(
  id: string,
  change: { title?: string; url?: string; parentId?: string | null }
): void {
  const before = bookmark(id)
  if (!before) throw new Error('That bookmark no longer exists.')
  let { title, url } = before
  let parent = before.parentId ?? null
  if (change.title !== undefined) {
    title = change.title.trim().slice(0, 300)
    if (!title) throw new Error('A name is needed.')
  }
  if (change.url !== undefined && before.kind === 'link') {
    url = bookmarkUrl(change.url)
    if (!url) throw new Error('That is not a web address.')
  }
  if (change.parentId !== undefined) {
    parent = bookmarkFolder(change.parentId)
    if (parent && bookmarkTree(id, listBookmarks()).includes(parent)) {
      throw new Error('A folder cannot be moved into itself.')
    }
  }
  open()
    .prepare('UPDATE bookmarks SET title = ?, url = ?, parent_id = ? WHERE id = ?')
    .run(title, url ?? null, parent, id)
  record('bookmark.changed', `Changed the bookmark "${before.title}"`, { before, change })
}

/** Removes a bookmark, or a folder with everything in it. */
export function removeBookmark(id: string): void {
  const all = listBookmarks()
  const target = all.find((b) => b.id === id)
  if (!target) return
  const ids = bookmarkTree(id, all)
  record(
    'bookmark.removed',
    target.kind === 'folder'
      ? `Removed the bookmarks folder "${target.title}" and the ${ids.length - 1} in it`
      : `Removed the bookmark "${target.title}"`,
    all.filter((b) => ids.includes(b.id))
  )
  const db = open()
  const drop = db.prepare('DELETE FROM bookmarks WHERE id = ?')
  db.exec('BEGIN')
  try {
    for (const each of ids) drop.run(each)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/** Removes every bookmark of one page, wherever it is filed. */
export function removeBookmarkUrl(url: string): void {
  const gone = listBookmarks().filter((b) => b.kind === 'link' && b.url === url)
  if (gone.length === 0) return
  record('bookmark.removed', `Removed the bookmark "${gone[0].title}"`, gone)
  open().prepare("DELETE FROM bookmarks WHERE kind = 'link' AND url = ?").run(url)
}

/** A bookmark or folder being brought in from a browser. */
export interface ImportedBookmark {
  title: string
  url?: string
  createdAt?: number
  /** Present on folders. */
  children?: ImportedBookmark[]
}

/**
 * Merges a browser's bookmarks in under a folder (the top level by default). Folders that
 * already exist by name are reused and pages already in a folder are skipped, so importing
 * twice adds nothing the second time.
 */
export function importBookmarks(
  nodes: ImportedBookmark[],
  from: string,
  parentId?: string
): BookmarkImport {
  const db = open()
  const result: BookmarkImport = { added: 0, folders: 0, skipped: 0 }
  const existing = listBookmarks()
  // What each folder already holds: its links by address and its folders by name.
  const links = new Set<string>()
  const folders = new Map<string, string>()
  const slot = (parent: string | null, name: string): string => `${parent ?? ''}\n${name}`
  for (const b of existing) {
    if (b.kind === 'folder') folders.set(slot(b.parentId ?? null, b.title), b.id)
    else if (b.url) links.add(slot(b.parentId ?? null, b.url))
  }
  let position = nextBookmarkPosition()
  const insert = db.prepare(
    `INSERT INTO bookmarks (id, parent_id, kind, title, url, position, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
  const now = Date.now()
  const stamp = (at?: number): number => (at && at > 0 && at <= now ? Math.round(at) : now)

  const walk = (list: ImportedBookmark[], parent: string | null, depth: number): void => {
    for (const node of list) {
      if (node.children) {
        if (depth > 40) continue
        const name = node.title.trim().slice(0, 120) || 'Untitled folder'
        let id = folders.get(slot(parent, name))
        if (!id) {
          id = randomUUID()
          insert.run(id, parent, 'folder', name, null, position++, stamp(node.createdAt))
          folders.set(slot(parent, name), id)
          result.folders++
        }
        walk(node.children, id, depth + 1)
        continue
      }
      const url = node.url && /^https?:\/\//i.test(node.url) ? bookmarkUrl(node.url) : undefined
      if (!url || links.has(slot(parent, url))) {
        result.skipped++
        continue
      }
      const title = node.title.trim().slice(0, 300) || new URL(url).hostname
      insert.run(randomUUID(), parent, 'link', title, url, position++, stamp(node.createdAt))
      links.add(slot(parent, url))
      result.added++
    }
  }

  const top = bookmarkFolder(parentId)
  db.exec('BEGIN')
  try {
    walk(nodes, top, 0)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  if (result.added > 0 || result.folders > 0) {
    record('bookmark.imported', `Imported ${result.added} bookmarks from ${from}`, result)
  }
  return result
}

/** One bookmark or folder as a Chrome profile holds it now. */
export interface ChromeEntry {
  /** Chrome's own id for it, which it keeps when renamed or moved, on every device. */
  guid: string
  /** The folder it is in, by guid. Null for what is on the bookmarks bar: the top level here. */
  parent: string | null
  folder: boolean
  title: string
  url?: string
  createdAt?: number
}

export interface ChromeSync {
  added: number
  changed: number
  removed: number
}

interface ChromeLink {
  parent: string | null
  title: string
  url: string | null
  bookmarkId: string | null
}

/**
 * Brings the bookmarks here up to date with a Chrome profile, given everything the profile
 * holds now, folders before what is in them. Only what changed in Chrome since the last look
 * is carried over: a page added there is added here, one renamed, moved or removed there is
 * renamed, moved or removed here. What the user did here is left alone: a bookmark deleted
 * here does not come back, and one of the app's own is never touched. The first look at a
 * profile is an import: what is already here in the same folder is taken as the same bookmark.
 */
export function syncChromeBookmarks(profile: string, entries: ChromeEntry[]): ChromeSync {
  const db = open()
  const result: ChromeSync = { added: 0, changed: 0, removed: 0 }
  const known = new Map<string, ChromeLink>()
  const rows = db
    .prepare('SELECT guid, parent, title, url, bookmark_id FROM chrome_nodes WHERE profile = ?')
    .all(profile) as unknown as (Omit<ChromeLink, 'bookmarkId'> & {
    guid: string
    bookmark_id: string | null
  })[]
  for (const r of rows) known.set(r.guid, { ...r, bookmarkId: r.bookmark_id })
  // A profile that suddenly holds no pages has more likely been signed out or reset than
  // emptied by hand, so nothing is removed here on its account.
  if (known.size > 0 && !entries.some((e) => !e.folder)) return result

  const byGuid = new Map(entries.map((e) => [e.guid, e]))
  const remember = db.prepare(
    `INSERT OR REPLACE INTO chrome_nodes (profile, guid, parent, title, url, bookmark_id)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  const note = (e: ChromeEntry, bookmarkId: string | null): void => {
    remember.run(profile, e.guid, e.parent, e.title, e.url ?? null, bookmarkId)
    known.set(e.guid, { parent: e.parent, title: e.title, url: e.url ?? null, bookmarkId })
  }
  const insert = db.prepare(
    `INSERT INTO bookmarks (id, parent_id, kind, title, url, position, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
  const find = db.prepare('SELECT id, parent_id, kind, title FROM bookmarks WHERE id = ?')
  type Found = { id: string; parent_id: string | null; kind: string; title: string }
  const here = (id: string | null): Found | undefined =>
    id ? (find.get(id) as Found | undefined) : undefined
  const folderNamed = db.prepare(
    "SELECT id FROM bookmarks WHERE kind = 'folder' AND parent_id IS ? AND title = ?"
  )
  const linkAt = db.prepare(
    "SELECT id FROM bookmarks WHERE kind = 'link' AND parent_id IS ? AND url = ?"
  )
  let position = nextBookmarkPosition()
  const now = Date.now()
  const stamp = (at?: number): number => (at && at > 0 && at <= now ? Math.round(at) : now)
  const folderName = (e: ChromeEntry): string => e.title.trim().slice(0, 120) || 'Untitled folder'
  const address = (e: ChromeEntry): string | undefined =>
    e.url && /^https?:\/\//i.test(e.url) ? bookmarkUrl(e.url) : undefined
  const added: string[] = []
  const removed: string[] = []

  /**
   * The folder here that stands for one of Chrome's. A folder deleted here is made again only
   * when something new in Chrome has to go into it.
   */
  const folderFor = (guid: string | null, depth = 0): string | null => {
    const e = guid === null ? undefined : byGuid.get(guid)
    if (!e || depth > 40) return null
    const linked = known.get(e.guid)?.bookmarkId ?? null
    if (here(linked)?.kind === 'folder') return linked
    const parent = folderFor(e.parent, depth + 1)
    const name = folderName(e)
    let id = (folderNamed.get(parent, name) as { id: string } | undefined)?.id
    if (!id) {
      id = randomUUID()
      insert.run(id, parent, 'folder', name, null, position++, stamp(e.createdAt))
      result.changed++
    }
    note(e, id)
    return id
  }

  /** Whether a folder here is another one, or somewhere inside it. */
  const within = (folder: string | null, ancestor: string): boolean => {
    for (let at = folder, hops = 0; at && hops < 100; at = here(at)?.parent_id ?? null, hops++) {
      if (at === ancestor) return true
    }
    return false
  }

  db.exec('BEGIN')
  try {
    for (const e of entries) {
      const was = known.get(e.guid)
      if (!was) {
        if (e.folder) {
          folderFor(e.guid)
          continue
        }
        const url = address(e)
        if (!url) {
          note(e, null)
          continue
        }
        const parent = folderFor(e.parent)
        let id = (linkAt.get(parent, url) as { id: string } | undefined)?.id
        if (!id) {
          id = randomUUID()
          const title = e.title.trim().slice(0, 300) || new URL(url).hostname
          insert.run(id, parent, 'link', title, url, position++, stamp(e.createdAt))
          added.push(title)
        }
        note(e, id)
        continue
      }
      const renamed = e.title !== was.title
      const readdressed = (e.url ?? null) !== was.url
      const moved = e.parent !== was.parent
      if (!renamed && !readdressed && !moved) continue
      const target = here(was.bookmarkId)
      if (target && (target.kind === 'folder') === e.folder) {
        let changed = false
        const title = e.folder ? folderName(e) : e.title.trim().slice(0, 300)
        if (renamed && title && title !== target.title) {
          db.prepare('UPDATE bookmarks SET title = ? WHERE id = ?').run(title, target.id)
          changed = true
        }
        const url = address(e)
        if (readdressed && url && !e.folder) {
          db.prepare('UPDATE bookmarks SET url = ? WHERE id = ?').run(url, target.id)
          changed = true
        }
        if (moved) {
          const parent = folderFor(e.parent)
          // A folder rearranged here may no longer be able to go where Chrome put its own.
          if (parent !== target.parent_id && !within(parent, target.id)) {
            db.prepare('UPDATE bookmarks SET parent_id = ? WHERE id = ?').run(parent, target.id)
            changed = true
          }
        }
        if (changed) result.changed++
      }
      note(e, was.bookmarkId)
    }

    // What Chrome no longer has. A bookmark that another of Chrome's entries now stands for
    // stays, and so does a folder that still holds something.
    const gone = [...known].filter(([guid]) => !byGuid.has(guid))
    const inUse = new Set(
      [...known].filter(([guid]) => byGuid.has(guid)).map(([, link]) => link.bookmarkId)
    )
    const drop = db.prepare('DELETE FROM bookmarks WHERE id = ?')
    const children = db.prepare('SELECT 1 FROM bookmarks WHERE parent_id = ? LIMIT 1')
    const folders: Found[] = []
    for (const [, link] of gone) {
      const target = here(link.bookmarkId)
      if (!target || inUse.has(target.id)) continue
      if (target.kind === 'folder') folders.push(target)
      else {
        drop.run(target.id)
        removed.push(target.title)
      }
    }
    // Innermost first, so a folder emptied by the one inside it going can go too.
    for (let left = folders, again = true; again;) {
      again = false
      left = left.filter((f) => {
        if (children.get(f.id)) return true
        drop.run(f.id)
        removed.push(f.title)
        again = true
        return false
      })
    }
    const forget = db.prepare('DELETE FROM chrome_nodes WHERE profile = ? AND guid = ?')
    for (const [guid] of gone) forget.run(profile, guid)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  result.added = added.length
  result.removed = removed.length
  if (result.added > 0) {
    record(
      'bookmark.imported',
      result.added === 1
        ? `Bookmarked "${added[0]}", from Chrome`
        : `Brought in ${result.added} bookmarks from Chrome`,
      { profile, added: added.slice(0, 50) }
    )
  }
  if (result.removed > 0) {
    record(
      'bookmark.removed',
      result.removed === 1
        ? `Removed the bookmark "${removed[0]}", as in Chrome`
        : `Removed ${result.removed} bookmarks that were removed in Chrome`,
      { profile, removed: removed.slice(0, 50) }
    )
  }
  return result
}

/** Every file and folder shared with the file manager, by path. */
export function listFileGrants(): FileGrant[] {
  const rows = open().prepare('SELECT * FROM file_grants ORDER BY path').all() as {
    id: string
    path: string
    permissions: string
    created_at: number
  }[]
  return rows.map((r) => ({
    id: r.id,
    path: r.path,
    permissions: JSON.parse(r.permissions) as FilePermission[],
    createdAt: r.created_at
  }))
}

/** Sets what may be done at a path, adding a grant for it if it has none. */
export function saveFileGrant(path: string, permissions: FilePermission[]): void {
  const before = listFileGrants().find((g) => g.path === path)
  open()
    .prepare(
      `INSERT INTO file_grants (id, path, permissions, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (path) DO UPDATE SET permissions = excluded.permissions`
    )
    .run(randomUUID(), path, JSON.stringify(permissions), Date.now())
  record(
    before ? 'files.access_changed' : 'files.access_added',
    `${before ? 'Changed' : 'Set'} what may be done at ${path}: ${permissions.join(', ') || 'nothing'}`,
    { path, permissions, before: before?.permissions }
  )
}

export function removeFileGrant(id: string): void {
  const grant = listFileGrants().find((g) => g.id === id)
  if (!grant) return
  open().prepare('DELETE FROM file_grants WHERE id = ?').run(id)
  record('files.access_removed', `Stopped sharing ${grant.path}`, grant)
}

/** Staged changes to files: those waiting and those that failed when tried, oldest first. */
export function listFileOps(): FileOp[] {
  const rows = open().prepare('SELECT data FROM file_ops ORDER BY created_at, rowid').all() as {
    data: string
  }[]
  return rows.map((r) => JSON.parse(r.data) as FileOp)
}

export function saveFileOp(op: FileOp): void {
  open()
    .prepare(
      `INSERT INTO file_ops (id, created_at, status, data) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET status = excluded.status, data = excluded.data`
    )
    .run(op.id, op.createdAt, op.status, JSON.stringify(op))
}

export function removeFileOps(ids: string[]): void {
  const remove = open().prepare('DELETE FROM file_ops WHERE id = ?')
  for (const id of ids) remove.run(id)
}

export function listFileScripts(): FileScript[] {
  const rows = open()
    .prepare('SELECT data FROM file_scripts ORDER BY name COLLATE NOCASE')
    .all() as {
    data: string
  }[]
  return rows.map((r) => JSON.parse(r.data) as FileScript)
}

/** Saves a script as it is. `quiet` leaves the history alone, for noting when it last ran. */
export function saveFileScript(script: FileScript, quiet = false): void {
  const before = listFileScripts().some((s) => s.id === script.id)
  open()
    .prepare(
      `INSERT INTO file_scripts (id, name, updated_at, data) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at,
         data = excluded.data`
    )
    .run(script.id, script.name, script.updatedAt, JSON.stringify(script))
  if (!quiet) {
    record(
      before ? 'files.script_changed' : 'files.script_added',
      `${before ? 'Changed' : 'Saved'} the file script "${script.name}"`,
      script
    )
  }
}

export function removeFileScript(id: string): boolean {
  const script = listFileScripts().find((s) => s.id === id)
  if (!script) return false
  open().prepare('DELETE FROM file_scripts WHERE id = ?').run(id)
  record('files.script_removed', `Deleted the file script "${script.name}"`, script)
  return true
}

// Activity: how the app is used. main/activity.ts decides what a row is; this only stores them.

export type ActivityKind = 'app' | 'feature' | 'article' | 'station'

export interface NewActivity {
  kind: ActivityKind
  subject: string
  label: string
  group?: string
  data?: unknown
}

/** Starts a row for something that has just begun, and gives its id. */
export function addActivity(a: NewActivity): number {
  const now = Date.now()
  const { lastInsertRowid } = open()
    .prepare(
      `INSERT INTO activity (at, ended_at, kind, subject, label, grp, seconds, data)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(
      now,
      now,
      a.kind,
      a.subject,
      a.label,
      a.group || null,
      a.data === undefined ? null : JSON.stringify(a.data)
    )
  return Number(lastInsertRowid)
}

/** Sets how long a row has gone on for so far. */
export function setActivityTime(id: number, seconds: number): void {
  open()
    .prepare('UPDATE activity SET seconds = ?, ended_at = ? WHERE id = ?')
    .run(Math.round(seconds), Date.now(), id)
}

export function removeActivity(id: number): void {
  open().prepare('DELETE FROM activity WHERE id = ?').run(id)
}

// Rows that have grown old are moved out of the main file into one file per year,
// activity/<year>.db in the app's data folder, each holding the same table. Nothing is deleted.
// A year's file is attached to the main database when it is to be read.

const ACTIVITY_COLUMNS = 'at, ended_at, kind, subject, label, grp, seconds, data'
/** The year a row started in, by the clock of this computer. */
const ACTIVITY_YEAR = "CAST(strftime('%Y', at / 1000, 'unixepoch', 'localtime') AS INTEGER)"
/** SQLite attaches ten files at most. */
const MAX_ATTACHED = 10

const archiveDir = (): string => join(app.getPath('userData'), 'activity')
const archiveFile = (year: number): string => join(archiveDir(), `${year}.db`)

/** The years that have a file of their own, oldest first. */
function archivedYears(): number[] {
  if (!existsSync(archiveDir())) return []
  return readdirSync(archiveDir())
    .map((name) => /^(\d{4})\.db$/.exec(name)?.[1])
    .filter((year) => year !== undefined)
    .map(Number)
    .sort((x, y) => x - y)
}

const attached = new Set<number>()

function attach(year: number): void {
  if (attached.has(year)) return
  open().prepare(`ATTACH DATABASE ? AS y${year}`).run(archiveFile(year))
  attached.add(year)
}

/** Attaches exactly the given years' files, letting go of the others. */
function attachOnly(years: number[]): void {
  for (const year of [...attached]) {
    if (years.includes(year)) continue
    open().exec(`DETACH DATABASE y${year}`)
    attached.delete(year)
  }
  years.forEach(attach)
}

/** Moves rows that started before the given time into their year's file. */
export function archiveActivity(before: number): void {
  const db = open()
  const years = db
    .prepare(`SELECT DISTINCT ${ACTIVITY_YEAR} AS year FROM activity WHERE at < ?`)
    .all(before) as { year: number }[]
  if (years.length === 0) return
  mkdirSync(archiveDir(), { recursive: true })
  for (const { year } of years) {
    // Room for this one, whatever was attached for reading; the next read attaches its own.
    attachOnly([])
    attach(year)
    db.exec('BEGIN')
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS y${year}.activity (
          at INTEGER NOT NULL, ended_at INTEGER NOT NULL, kind TEXT NOT NULL,
          subject TEXT NOT NULL, label TEXT NOT NULL, grp TEXT, seconds INTEGER NOT NULL, data TEXT
        );
        CREATE INDEX IF NOT EXISTS y${year}.activity_kind_at ON activity (kind, at);
      `)
      const old = `FROM activity WHERE at < ? AND ${ACTIVITY_YEAR} = ?`
      db.prepare(
        `INSERT INTO y${year}.activity (${ACTIVITY_COLUMNS}) SELECT ${ACTIVITY_COLUMNS} ${old}`
      ).run(before, year)
      db.prepare(`DELETE ${old}`).run(before, year)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
}

export interface ActivityFilter {
  kind?: ActivityKind
  since?: number
  until?: number
  /** Years left out, as switched off in Settings. */
  hiddenYears?: number[]
}

/** Every row to read from: the main table and the files of the years not left out. */
function activitySource(hidden: number[] = []): string {
  // With more files than can be attached at once, the latest years are the ones read.
  const years = archivedYears()
    .filter((year) => !hidden.includes(year))
    .slice(-MAX_ATTACHED)
  attachOnly(years)
  const tables = ['activity', ...years.map((year) => `y${year}.activity`)]
  return `(${tables.map((t) => `SELECT ${ACTIVITY_COLUMNS} FROM ${t}`).join(' UNION ALL ')})`
}

function activityWhere(f: ActivityFilter & { query?: string }): {
  sql: string
  values: (string | number)[]
} {
  const where: string[] = []
  const values: (string | number)[] = []
  if (f.kind) {
    where.push('kind = ?')
    values.push(f.kind)
  }
  if (f.since) {
    where.push('at >= ?')
    values.push(f.since)
  }
  if (f.until) {
    where.push('at <= ?')
    values.push(f.until)
  }
  // Rows of a year left out may still be in the main table.
  const hidden = (f.hiddenYears ?? []).filter(Number.isInteger)
  if (hidden.length) where.push(`${ACTIVITY_YEAR} NOT IN (${hidden.join(', ')})`)
  for (const word of f.query?.split(/\s+/).filter(Boolean) ?? []) {
    where.push("(label LIKE ? ESCAPE '\\' OR grp LIKE ? ESCAPE '\\')")
    values.push(like(word), like(word))
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', values }
}

/** Every year with rows, newest first, with how many and whether it has a file of its own. */
export function activityYears(): ActivityYear[] {
  const years = new Map<number, ActivityYear>()
  const add = (year: number, entries: number, archived: boolean): void => {
    const y = years.get(year) ?? { year, entries: 0, archived: false }
    years.set(year, { year, entries: y.entries + entries, archived: y.archived || archived })
  }
  const live = open()
    .prepare(`SELECT ${ACTIVITY_YEAR} AS year, COUNT(*) AS n FROM activity GROUP BY year`)
    .all() as { year: number; n: number }[]
  for (const row of live) add(row.year, row.n, false)
  for (const year of archivedYears()) {
    try {
      const file = new DatabaseSync(archiveFile(year), { readOnly: true })
      const { n } = file.prepare('SELECT COUNT(*) AS n FROM activity').get() as { n: number }
      file.close()
      add(year, n, true)
    } catch (err) {
      console.error(`Could not read the activity file for ${year}:`, err)
    }
  }
  return [...years.values()].sort((x, y) => y.year - x.year)
}

export interface ActivityTotal {
  /** What the rows were grouped by: a subject, a publisher or country, a day or an hour. */
  key: string
  label: string
  group?: string
  data?: unknown
  times: number
  seconds: number
  lastAt: number
}

const ACTIVITY_GROUPS = {
  item: 'subject',
  group: "COALESCE(grp, '')",
  day: "strftime('%Y-%m-%d', at / 1000, 'unixepoch', 'localtime')",
  hour: "strftime('%H', at / 1000, 'unixepoch', 'localtime')"
}

export type ActivityGrouping = keyof typeof ACTIVITY_GROUPS

/**
 * Activity added up: by thing or by group with the most time first, or by day or hour of the
 * day in order. `label`, `group` and `data` come from the latest row of each.
 */
export function sumActivity(
  filter: ActivityFilter,
  by: ActivityGrouping,
  max: number
): ActivityTotal[] {
  const { sql, values } = activityWhere(filter)
  const timed = by === 'day' || by === 'hour'
  const rows = open()
    .prepare(
      // With MAX as the only min/max, SQLite takes the bare columns from the row that has it.
      `SELECT ${ACTIVITY_GROUPS[by]} AS key, label, grp, data,
              COUNT(*) AS times, SUM(seconds) AS seconds, MAX(at) AS lastAt
       FROM ${activitySource(filter.hiddenYears)} ${sql} GROUP BY key
       ORDER BY ${timed ? 'key' : 'seconds DESC, times DESC'} LIMIT ?`
    )
    .all(...values, timed ? 400 : max) as {
    key: string
    label: string
    grp: string | null
    data: string | null
    times: number
    seconds: number
    lastAt: number
  }[]
  return rows.map((r) => ({
    key: r.key,
    label: r.label,
    group: r.grp ?? undefined,
    data: r.data ? (JSON.parse(r.data) as unknown) : undefined,
    times: r.times,
    seconds: r.seconds,
    lastAt: r.lastAt
  }))
}

export interface ActivityRow {
  at: number
  endedAt: number
  kind: ActivityKind
  subject: string
  label: string
  group?: string
  seconds: number
}

/** Single rows, newest first. `query` words must all appear in the name or the group. */
export function listActivity(
  filter: ActivityFilter & { query?: string },
  max: number
): ActivityRow[] {
  const { sql, values } = activityWhere(filter)
  const rows = open()
    .prepare(
      `SELECT at, ended_at, kind, subject, label, grp, seconds
       FROM ${activitySource(filter.hiddenYears)} ${sql} ORDER BY at DESC LIMIT ?`
    )
    .all(...values, max) as {
    at: number
    ended_at: number
    kind: ActivityKind
    subject: string
    label: string
    grp: string | null
    seconds: number
  }[]
  return rows.map((r) => ({
    at: r.at,
    endedAt: r.ended_at,
    kind: r.kind,
    subject: r.subject,
    label: r.label,
    group: r.grp ?? undefined,
    seconds: r.seconds
  }))
}
