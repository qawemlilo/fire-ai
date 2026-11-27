import type { TicketResult } from '../../../src/shared/extension'
import { fileTicket, getCode, getFolder, isWebPage, projects, save } from './api'
import {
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

const kept = (result: TicketResult): string =>
  `Ticket ${result.status === 'updated' ? 'updated in' : 'saved to'} ${result.project} · ${result.list}.`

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
    fileTicket({
      ticket: message.ticket!,
      projectId: message.projectId ?? '',
      listId: message.listId ?? ''
    })
      .then((result) => reply({ ok: true, text: kept(result) }))
      .catch((err: unknown) => reply({ ok: false, text: `Not saved. ${reason(err)}` }))
    // The answer comes later.
    return true
  }
)
