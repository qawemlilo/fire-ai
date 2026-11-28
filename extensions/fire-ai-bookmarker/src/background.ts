import type { ExportedTicket, TicketResult } from '../../../src/shared/extension'
import { fileTicket, getCode, getFolder, isWebPage, projects, save, sendAttachment } from './api'
import {
  attachmentPart,
  holdAttachment,
  readCard,
  showInPage,
  type FileTicketMessage,
  type FileTicketReply,
  type PageView
} from './page'

// The part that is always there: the two right-click entries. One saves the page straight to
// the bookmarks folder last used and says how it went on the toolbar button. The other, on an
// open Trello ticket, slides a panel in from the right of the page, where the project and the
// list of its board are chosen and the outcome is shown.

const SAVE_PAGE = 'save-page'
/** The entry on a Trello ticket. */
const TICKET = 'ticket'
/** A Trello card's own page, which is also what the address shows while a card is open on a board. */
const CARD_PAGE = /^https:\/\/trello\.com\/c\/([A-Za-z0-9]+)/

const create = (entry: chrome.contextMenus.CreateProperties): Promise<void> =>
  new Promise((done) => {
    chrome.contextMenus.create(entry, () => {
      if (chrome.runtime.lastError) {
        console.warn('Could not add a right-click entry.', chrome.runtime.lastError.message)
      }
      done()
    })
  })

/** One write of the entries at a time, so two never write over each other. */
let queue: Promise<void> = Promise.resolve()

/**
 * Writes the right-click entries. Chrome keeps them from then on. Nothing hangs under either:
 * with two entries Chrome shows them in one menu under the extension's name, and everything
 * after the click happens in the page.
 */
function build(): Promise<void> {
  queue = queue
    .then(async () => {
      await chrome.contextMenus.removeAll()
      await create({ id: SAVE_PAGE, title: 'Save page to FireAI', contexts: ['page'] })
      await create({
        id: TICKET,
        title: 'Save ticket to FireAI',
        // Wherever on the open ticket the click lands: its text, a link, a picture.
        contexts: ['all'],
        documentUrlPatterns: ['https://trello.com/c/*']
      })
    })
    .catch((err: unknown) => console.warn('Could not write the right-click entries.', err))
  return queue
}

chrome.runtime.onInstalled.addListener((details) => {
  // Entries from the version before are still there after an update; start from none.
  void build()
  // A fresh install can do nothing until it has the app's pairing code.
  if (details.reason === 'install') {
    void getCode().then((code) => {
      if (!code) void chrome.runtime.openOptionsPage()
    })
  }
})
chrome.runtime.onStartup.addListener(() => void build())

/** Shows the outcome on the toolbar button for a moment; a failure also says why on hover. */
async function flash(tabId: number | undefined, ok: boolean, why?: string): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ color: ok ? '#2e7d32' : '#b3261e', tabId })
  await chrome.action.setBadgeText({ text: ok ? '✓' : '!', tabId })
  await chrome.action.setTitle({ title: why ?? 'Save to FireAI', tabId })
  if (ok) setTimeout(() => void chrome.action.setBadgeText({ text: '', tabId }), 2500)
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Shows something in the ticket's page. A page that cannot be written in still gets the badge. */
async function show(tabId: number, view: PageView): Promise<void> {
  await chrome.scripting
    .executeScript({ target: { tabId }, func: showInPage, args: [view] })
    .catch((err: unknown) => console.warn('Could not show the outcome in the page.', err))
}

/** How much of a file is carried from the page to the extension at a time. */
const PART_BYTES = 3 * 1024 * 1024

/** Runs one of page.ts's functions in the ticket's page and gives what it returned. */
async function inPage<Args extends unknown[], Result>(
  tabId: number,
  func: (...args: Args) => Result,
  args: Args
): Promise<Awaited<Result>> {
  const [ran] = await chrome.scripting.executeScript({ target: { tabId }, func, args })
  if (!ran) throw new Error('The page did not answer.')
  return ran.result as Awaited<Result>
}

/** Fetches one of the card's files in its page, where the user is signed in, and brings it here. */
async function fetchAttachment(tabId: number, url: string): Promise<Blob> {
  const held = await inPage(tabId, holdAttachment, [url])
  if ('error' in held) throw new Error(held.error)
  try {
    const parts: Uint8Array<ArrayBuffer>[] = []
    for (let at = 0; at < held.size; at += PART_BYTES) {
      const binary = atob(await inPage(tabId, attachmentPart, [held.key, at, at + PART_BYTES]))
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      parts.push(bytes)
    }
    const file = new Blob(parts)
    if (file.size !== held.size) throw new Error('did not arrive whole.')
    return file
  } finally {
    // The page lets go of its copy.
    await inPage(tabId, attachmentPart, [held.key, 0]).catch(() => {})
  }
}

/**
 * Sends the app the card's files it asked for, one after another. Gives how many it now has
 * and, for each that could not be copied, its name and why.
 */
async function sendFiles(
  tabId: number,
  ticket: ExportedTicket,
  result: TicketResult
): Promise<{ sent: number; failed: string[] }> {
  let sent = 0
  const failed: string[] = []
  for (const id of result.wanted ?? []) {
    const file = ticket.attachments?.find((a) => a.id === id)
    if (!file) continue
    try {
      await sendAttachment(result.ticketId, id, await fetchAttachment(tabId, file.url))
      sent++
    } catch (err) {
      const why = reason(err)
      // The app names the file itself when it is the one refusing.
      failed.push(why.startsWith(file.name) ? why : `${file.name} ${why}`)
    }
  }
  return { sent, failed }
}

const count = (n: number): string => `${n} ${n === 1 ? 'file' : 'files'}`

const kept = (result: TicketResult, files: { sent: number; failed: string[] }): string =>
  [
    `Ticket ${result.status === 'updated' ? 'updated in' : 'saved to'} ${result.project} · ${result.list}`,
    files.sent > 0 ? `, with ${count(files.sent)}` : '',
    '.',
    files.failed.length > 0
      ? ` ${count(files.failed.length)} could not be copied: ${files.failed.join(' ')}`
      : ''
  ].join('')

/**
 * Reads the ticket open in a tab and slides the panel in for choosing its project and list.
 * The choice comes back through the message listener below.
 */
async function saveTicket(tabId: number, address: string): Promise<void> {
  const fail = async (text: string): Promise<void> => {
    await show(tabId, { kind: 'done', ok: false, text })
    await flash(tabId, false, text)
  }
  const shortLink = CARD_PAGE.exec(address)?.[1]
  if (!shortLink) return fail('Open a ticket on Trello first, then save it.')
  try {
    const [read] = await chrome.scripting.executeScript({
      target: { tabId },
      func: readCard,
      args: [shortLink]
    })
    const card = read?.result
    if (!card) return await fail('The ticket could not be read from this page.')
    if ('error' in card) return await fail(card.error)
    await show(tabId, { kind: 'choose', ticket: card.ticket, projects: await projects() })
  } catch (err) {
    await fail(`Not saved. ${reason(err)}`)
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId)
  if (id === TICKET) {
    if (tab?.id !== undefined) void saveTicket(tab.id, tab.url ?? info.pageUrl ?? '')
    return
  }
  if (id !== SAVE_PAGE) return
  if (!isWebPage(tab?.url)) {
    void flash(tab?.id, false, 'This page cannot be bookmarked.')
    return
  }
  const { url, title, id: tabId } = tab
  getFolder()
    .then((folderId) =>
      save({ kind: 'page', url, title: title ?? '', folderId: folderId || undefined })
    )
    .then(() => flash(tabId, true))
    .catch((err: unknown) => flash(tabId, false, `Not saved. ${reason(err)}`))
})

// The project and list chosen in the page.
chrome.runtime.onMessage.addListener(
  (message: Partial<FileTicketMessage> | undefined, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.type !== 'fireai-file-ticket') return
    const tabId = sender.tab?.id
    const reply = (answer: FileTicketReply): void => {
      respond(answer)
      void flash(tabId, answer.ok, answer.ok ? undefined : answer.text)
    }
    const ticket = message.ticket!
    fileTicket({ ticket, projectId: message.projectId ?? '', listId: message.listId ?? '' })
      .then(async (result) => {
        // The ticket is saved; its files follow, fetched in the page the click came from.
        const files =
          tabId === undefined ? { sent: 0, failed: [] } : await sendFiles(tabId, ticket, result)
        // Saved either way; a file left behind is said, and the panel stays up to be read.
        reply({ ok: files.failed.length === 0, text: kept(result, files) })
      })
      .catch((err: unknown) => reply({ ok: false, text: `Not saved. ${reason(err)}` }))
    // The answer comes later.
    return true
  }
)
