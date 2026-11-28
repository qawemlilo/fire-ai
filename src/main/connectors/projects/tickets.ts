import type { ExportedTicket, ProjectChoice, TicketResult } from '../../../shared/extension'
import type { BoardList, Project, Ticket } from '../../../shared/types'
import {
  addBoardList,
  addTicket,
  getBoardList,
  getProject,
  getTicket,
  listAttachments,
  listBoardLists,
  listBoardTickets,
  listProjects,
  moveBoardList,
  moveTicket,
  removeBoardList,
  removeTicket,
  renameBoardList,
  saveTrelloTicket,
  ticketAttachments,
  trelloTicketId,
  updateTicket,
  type StoredAttachment,
  type StoredList,
  type StoredTicket
} from '../../store/db'
import { getSecret, setSecret } from '../../store/secrets'
import { isPicture, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from './attachments'
import { describeCard } from './trello'

// Project management: every project has a board of lists (To Do, In Progress, Done to begin
// with), and tickets in them. All of it is the app's own data, so it works with no connection.
// A ticket is written in the app, by the assistant, or saved from a Trello card in Chrome into
// the list the user picks; nothing here talks to Trello. A ticket's description is Markdown,
// and files can be attached to it (attachments.ts).

/** Ids of Trello cards, lists and boards, which must look like ids. */
export const TRELLO_ID = /^[A-Za-z0-9]{8,32}$/

const MAX_LISTS = 30
const MAX_TITLE = 500
const MAX_DESCRIPTION = 200_000

const oneLine = (value: unknown, max: number): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

function listName(value: unknown): string {
  const name = oneLine(value, 80)
  if (!name) throw new Error('A list needs a name.')
  return name
}

function ticketTitle(value: unknown): string {
  const title = oneLine(value, MAX_TITLE)
  if (!title) throw new Error('A ticket needs a title.')
  return title
}

const ticketText = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .slice(0, MAX_DESCRIPTION)

function listOrThrow(id: unknown): StoredList {
  const list = getBoardList(String(id))
  if (!list) throw new Error('That list no longer exists.')
  return list
}

const brief = (t: StoredTicket, files: StoredAttachment[]): Ticket => ({
  id: t.id,
  listId: t.listId,
  title: t.title,
  description: t.description,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
  url: t.trello?.url,
  due: t.trello?.due,
  dueDone: t.trello?.dueDone,
  labels: t.trello?.labels ?? [],
  closed: t.trello?.closed,
  exportedAt: t.exportedAt,
  attachments: files
    .filter((f) => f.ticketId === t.id)
    .map((f) => ({
      id: f.id,
      name: f.name,
      bytes: f.bytes,
      addedAt: f.addedAt,
      image: isPicture(f.name)
    }))
})

/** The project's board: its lists in order, each with its tickets in order. */
export function board(project: Project): BoardList[] {
  const tickets = listBoardTickets(project.id)
  const files = listAttachments(project.id)
  return listBoardLists(project.id).map((l) => ({
    id: l.id,
    name: l.name,
    tickets: tickets.filter((t) => t.listId === l.id).map((t) => brief(t, files))
  }))
}

export function newList(project: Project, name: unknown): StoredList {
  if (listBoardLists(project.id).length >= MAX_LISTS) {
    throw new Error(`A board can have ${MAX_LISTS} lists at most.`)
  }
  return addBoardList(project.id, listName(name))
}

export const renameList = (listId: unknown, name: unknown): void =>
  renameBoardList(listOrThrow(listId).id, listName(name))

export const removeList = (listId: unknown): void => removeBoardList(String(listId))

export const moveList = (listId: unknown, index: unknown): void =>
  moveBoardList(String(listId), Number(index))

export const newTicket = (listId: unknown, title: unknown, description?: unknown): StoredTicket =>
  addTicket(listOrThrow(listId), ticketTitle(title), ticketText(description))

export function changeTicket(
  ticketId: unknown,
  patch: { title?: unknown; description?: unknown } | undefined
): void {
  updateTicket(String(ticketId), {
    ...(patch?.title !== undefined ? { title: ticketTitle(patch.title) } : {}),
    ...(patch?.description !== undefined ? { description: ticketText(patch.description) } : {})
  })
}

export function placeTicket(ticketId: unknown, listId: unknown, index: unknown): void {
  if (!moveTicket(String(ticketId), String(listId), Number(index))) {
    throw new Error('That ticket or list no longer exists.')
  }
}

export const deleteTicket = (ticketId: unknown): boolean => removeTicket(String(ticketId))

/** The list of this project with that name (however it is capitalised) or id. Throws with the names there are. */
export function findList(project: Project, nameOrId: string): StoredList {
  const lists = listBoardLists(project.id)
  const wanted = nameOrId.trim().toLowerCase()
  const list = lists.find((l) => l.id === nameOrId || l.name.toLowerCase() === wanted)
  if (!list) {
    throw new Error(
      `This project's board has no list "${nameOrId}". Its lists: ${lists.map((l) => l.name).join(', ')}.`
    )
  }
  return list
}

/** Every project with the lists of its board: what a ticket from Chrome can be saved to. */
export const projectChoices = (): ProjectChoice[] =>
  listProjects().map((p) => ({
    id: p.id,
    title: p.title,
    lists: listBoardLists(p.id).map((l) => ({ id: l.id, name: l.name }))
  }))

/** Keeps a card sent from the browser in the list the user chose. Throws with what is wrong. */
export function fileTicket(card: ExportedTicket, projectId: string, listId: string): TicketResult {
  const project = getProject(projectId)
  if (!project) throw new Error('That project no longer exists in FireAI.')
  const list = getBoardList(listId)
  if (!list || list.projectId !== project.id) {
    throw new Error(`That list is no longer on the board of ${project.title}.`)
  }
  // Files the app already has from this card, if it was saved before: the description's
  // pictures point at those copies from the start.
  const before = trelloTicketId(card.id)
  const files = before ? ticketAttachments(before) : []
  const had = saveTrelloTicket(list, card, describeCard(card, files))
  const ticketId = trelloTicketId(card.id)
  if (!ticketId) throw new Error('The ticket could not be saved.')
  const have = new Set(files.map((f) => f.trelloId))
  const room = Math.max(0, MAX_ATTACHMENTS - files.length)
  return {
    status: had ? 'updated' : 'saved',
    project: project.title,
    list: list.name,
    ticketId,
    // The card's files the app has no copy of yet, as many as the ticket has room for.
    wanted: (card.attachments ?? [])
      .filter((a) => a.upload && !have.has(a.id) && (a.bytes ?? 0) <= MAX_ATTACHMENT_BYTES)
      .slice(0, room)
      .map((a) => a.id)
  }
}

/** One of the project's tickets in full; for one saved from Trello, with its checklists, members and comments as they stood then. */
export function readTicket(project: Project, id: string): unknown {
  const kept = getTicket(id)
  if (!kept || kept.projectId !== project.id) {
    throw new Error('This project has no ticket with that id. Use tickets_list for the ids.')
  }
  const t = kept.trello
  return {
    id: kept.id,
    title: kept.title,
    description: kept.description,
    list: getBoardList(kept.listId)?.name,
    attachments: ticketAttachments(kept.id).map((f) => f.name),
    createdAt: new Date(kept.createdAt).toISOString(),
    updatedAt: new Date(kept.updatedAt).toISOString(),
    ...(t
      ? {
          trello: {
            url: t.url,
            board: t.board.name,
            list: t.list?.name,
            due: t.due,
            dueDone: t.dueDone,
            archived: t.closed,
            labels: t.labels.map((l) => l.name),
            members: t.members,
            checklists: t.checklists,
            comments: t.comments,
            savedAt: kept.exportedAt && new Date(kept.exportedAt).toISOString()
          }
        }
      : {})
  }
}

/**
 * Tickets once came through Trello's API, with a key and a token for each project. Whatever is
 * left of those is deleted. Called once at launch.
 */
export function forgetTrelloSecrets(): void {
  for (const { id } of listProjects()) {
    for (const key of [`project.${id}.trello.key`, `project.${id}.trello.token`]) {
      if (getSecret(key)) setSecret(key, undefined)
    }
  }
}
