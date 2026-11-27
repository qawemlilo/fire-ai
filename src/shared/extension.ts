// What the app and its Chrome extension (in extensions/fire-ai-bookmarker/) say to each other. The app listens on
// this computer only; the extension sends each request with the pairing code from Settings.

/**
 * The port the app listens on. extensions/fire-ai-bookmarker/vite.config.mts reads this line as text to write the
 * extension's manifest, so keep it a plain number.
 */
export const EXTENSION_PORT = 47821

export const EXTENSION_API = `http://127.0.0.1:${EXTENSION_PORT}`

/**
 * Something sent from the browser to be kept. `kind` says what it is, so that quotes and
 * pictures can be added beside pages without changing how a page is saved.
 */
export type SaveRequest = {
  kind: 'page'
  url: string
  title: string
  /** The bookmarks folder to file it in; none is the top level. */
  folderId?: string
}

export interface SaveResult {
  /** `exists`: that page was already in that folder, and nothing changed. */
  status: 'saved' | 'exists'
  id: string
}

/** A bookmarks folder to choose from, with the folders it is inside: "Recipes / Baking". */
export interface FolderChoice {
  id: string
  path: string
}

/**
 * A ticket read from its page in the browser: a Trello card, with the list and the board it is
 * on there. The app puts it on a project's board, in the list the user chose.
 */
export interface ExportedTicket {
  /** The card's id on Trello. */
  id: string
  title: string
  description?: string
  url: string
  /** ISO date. */
  due?: string
  dueDone?: boolean
  labels: { name: string; color?: string }[]
  /** When it last changed on Trello. */
  updatedAt?: number
  /** Where it stands in its list; lower is higher up. */
  pos?: number
  /** Archived on Trello. */
  closed?: boolean
  list?: { id: string; name: string; pos?: number }
  board: { id: string; name: string; url?: string }
  members: string[]
  checklists: { name: string; items: { name: string; done: boolean }[] }[]
  /** The latest comments, newest first. */
  comments: { at: string; by?: string; text: string }[]
}

export interface TicketRequest {
  ticket: ExportedTicket
  /** The project and the list of its board to put it in, as the user chose. */
  projectId: string
  listId: string
}

/** A project a ticket can be saved to, with the lists of its board in order. */
export interface ProjectChoice {
  id: string
  title: string
  lists: { id: string; name: string }[]
}

/** Saved. `updated`: the app already had this card, and now has it as it stands today, in that list. */
export interface TicketResult {
  status: 'saved' | 'updated'
  project: string
  list: string
}

/** A refusal, in words fit to show. */
export interface ExtensionError {
  error: string
}

/** How saving from Chrome stands, for Settings. */
export interface ExtensionStatus {
  /** The code the extension is paired with. None means saving from Chrome is off. */
  code: string | null
  /** Whether the app is taking saves right now. */
  listening: boolean
  /** Why it is not, when it should be. */
  error?: string
}
