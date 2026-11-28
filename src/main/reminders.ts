import type { Reminder } from '../shared/types'
import { sendToSelf } from './connectors/google/gmail'
import { when } from './connectors/reminders'
import { feedChanged, remindersChanged } from './feed'
import { notify } from './notify'
import { actor, addFeedCard, record, takeDueReminders } from './store/db'
import { getSecret, setSecret } from './store/secrets'

// Makes reminders go off: checks twice a minute for ones whose time has come and delivers each
// by the ways the user picked. One that came due while the app was closed goes off at launch.

const CHECK_MS = 30_000
/** Past this, a reminder says when it was meant to go off. */
const LATE_MS = 10 * 60_000

function showCard(reminder: Reminder, note: string): void {
  const about = [reminder.title, reminder.details].filter(Boolean).join('. ')
  addFeedCard(`reminder:${reminder.id}`, {
    source: 'reminder',
    title: reminder.title,
    body:
      [reminder.details, note].filter(Boolean).join('\n\n') || 'You asked to be reminded of this.',
    actions: [
      ...(reminder.url
        ? [{ label: 'Open link', kind: 'open' as const, value: reminder.url, primary: true }]
        : []),
      {
        label: 'Help me with this',
        kind: 'ask',
        primary: !reminder.url,
        value: `My reminder just came due: ${about}${reminder.url ? ` (${reminder.url})` : ''}. Help me get it done.`
      }
    ]
  })
  feedChanged()
}

async function deliver(reminder: Reminder, now: number): Promise<void> {
  const late = now - reminder.dueAt > LATE_MS ? `This was due on ${when(reminder.dueAt)}.` : ''
  let note = late

  if (reminder.channels.includes('email')) {
    try {
      await sendToSelf(
        `Reminder: ${reminder.title}`,
        [reminder.title, reminder.details, reminder.url, late, 'Sent by FireAI, as you asked.']
          .filter(Boolean)
          .join('\n\n')
      )
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      console.error('Could not email a reminder:', err)
      record('reminder.email_failed', `Could not email the reminder "${reminder.title}"`, {
        reminder,
        error: reason
      })
      note = [late, `The email could not be sent: ${reason}`].filter(Boolean).join(' ')
    }
  }

  if (reminder.channels.includes('desktop')) {
    notify(
      `Reminder: ${reminder.title}`,
      [reminder.details, late].filter(Boolean).join('\n').slice(0, 240),
      // Only a reminder that also left a card has something to show in the Updates tab.
      reminder.channels.includes('app')
    )
  }

  // A reminder whose email failed still has to reach the user somewhere, so it gets a card
  // whether or not one was asked for.
  if (reminder.channels.includes('app') || note !== late) showCard(reminder, note)
  record('reminder.fired', `The reminder "${reminder.title}" went off`, reminder)
}

let running = false

async function check(): Promise<void> {
  if (running) return
  running = true
  try {
    const now = Date.now()
    const due = takeDueReminders(now)
    if (due.length === 0) return
    remindersChanged()
    for (const reminder of due) {
      try {
        await deliver(reminder, now)
      } catch (err) {
        console.error('A reminder could not be delivered:', err)
      }
    }
  } finally {
    running = false
  }
}

const checkAsApp = (): void => void actor.run('app', check)

export function startReminders(): void {
  // The mail server password that reminders were emailed with before they went through Gmail.
  try {
    if (getSecret('smtp.password')) setSecret('smtp.password', undefined)
  } catch (err) {
    console.error('Could not forget the old mail server password:', err)
  }
  setInterval(checkAsApp, CHECK_MS)
  // Anything that came due while the app was closed, once the window is up.
  setTimeout(checkAsApp, 3000)
}
