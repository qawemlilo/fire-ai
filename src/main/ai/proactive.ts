import type { FeedCard, InboxEntry } from '../../shared/types'
import { readMessageText } from '../connectors/google/gmail'
import { chatEvent, feedChanged } from '../feed'
import { appInFront, notify } from '../notify'
import {
  createConversation,
  deleteConversation,
  feedCardByKey,
  listFeed,
  saveConversation,
  saveFeedCard
} from '../store/db'
import { runTurn, stopTurn } from './chat'

// The assistant getting a head start: when a new email is something it can usefully begin on,
// it does the groundwork in a chat of its own and the email's card says so. These runs are
// unattended, so they get read-only tools (see `unattendedTools` in chat.ts).

export interface HeadStart {
  /** The key of the email's update card. */
  cardKey: string
  mail: InboxEntry
  sender: string
  /** What to prepare, as worked out when the email was sorted. */
  brief: string
}

/** The card as an ordinary one again. (An undefined field is left out when the card is saved.) */
const withoutWork = (card: FeedCard): FeedCard => ({ ...card, prepared: undefined })

async function prepare(job: HeadStart): Promise<void> {
  const { mail, sender, brief } = job
  if (!feedCardByKey(job.cardKey)) return // cleared before its turn came

  const conversation = createConversation()
  conversation.title =
    mail.subject.length > 48 ? `${mail.subject.slice(0, 48).trimEnd()}…` : mail.subject
  saveConversation(conversation)
  const working = feedCardByKey(job.cardKey)
  if (working) {
    saveFeedCard({
      ...working,
      prepared: { state: 'working', note: brief, conversationId: conversation.id }
    })
  }

  let done = false
  try {
    const body = await readMessageText(mail.id)
    done = await runTurn(
      conversation.id,
      `New email from ${sender}: "${mail.subject}". Get a head start on it for me: ${brief}`,
      [
        {
          id: `gmail:${mail.id}`,
          label: `Email: ${mail.subject}`,
          text: `From: ${mail.from}\nSubject: ${mail.subject}\nThread id: ${mail.threadId}\n\n${body.slice(0, 12_000)}`
        }
      ],
      chatEvent,
      { unattended: true }
    )
  } catch (err) {
    console.error('Could not get a head start on an email:', err)
  }

  // Read again: the card may have been changed or cleared while the work ran.
  const card = feedCardByKey(job.cardKey)
  if (!done) {
    // Half-finished work is no use to anyone; the card goes back to an ordinary one.
    stopTurn(conversation.id)
    deleteConversation(conversation.id)
    if (card) saveFeedCard(withoutWork(card))
  } else if (card) {
    saveFeedCard({
      ...card,
      prepared: { state: 'ready', note: brief, conversationId: conversation.id }
    })
    if (!appInFront()) notify(`Ready for you: ${mail.subject}`, brief)
  }
  feedChanged()
}

let queue: Promise<void> = Promise.resolve()

/** Starts on the given emails one after another, in the background. Returns straight away. */
export function startHeadStarts(jobs: HeadStart[]): void {
  for (const job of jobs) {
    queue = queue.then(() => prepare(job)).catch((err) => console.error(err))
  }
}

/**
 * Work that was under way when the app last closed will never finish. Its cards go back to
 * ordinary ones and the half-written chats are removed.
 */
export function clearStalledHeadStarts(): void {
  for (const card of listFeed()) {
    if (card.prepared?.state !== 'working') continue
    if (card.prepared.conversationId) deleteConversation(card.prepared.conversationId)
    saveFeedCard(withoutWork(card))
  }
}
