import { z } from 'zod'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { remindersChanged } from '../feed'
import { googleStatus } from './google/auth'
import { addReminder, listReminders, removeReminder, rescheduleReminder } from '../store/db'

// Reminders live inside the app and reach only the user, so these need no approval step.
// They go off from main/reminders.ts.

export const CHANNEL_NAMES = {
  email: 'email',
  desktop: 'desktop notification',
  app: 'update in the app'
} as const

export const when = (at: number): string =>
  new Date(at).toLocaleString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })

export const reminderTools: ToolRecord = {
  reminder_create: defineTool({
    description:
      'Set a reminder that goes off at a date and time, by email, desktop notification, an update card in the app, or several of these. Call it only once the user has settled what the reminder is for, when it should go off and how they want to be told; ask with ask_user for whichever of those is still open.',
    input: z.object({
      title: z
        .string()
        .min(1)
        .max(200)
        .describe(
          'What to do, starting with a verb, e.g. "Buy tickets for South Africa v Australia"'
        ),
      details: z
        .string()
        .max(1500)
        .optional()
        .describe(
          'What the user will need when it goes off, written to be read then: the event with its date, time and place, where to act, anything worth knowing'
        ),
      at: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
        .describe(
          "When it goes off, in the user's own time zone, as YYYY-MM-DDTHH:MM. Use 09:00 unless the user gave a time"
        ),
      channels: z
        .array(z.enum(['email', 'desktop', 'app']))
        .min(1)
        .describe('How the user chose to be reminded'),
      url: z.string().url().optional().describe('Page to act on, e.g. where tickets are sold')
    }),
    label: (i) => `Setting the reminder "${i.title}"`,
    run: async (i) => {
      const dueAt = new Date(i.at).getTime()
      if (Number.isNaN(dueAt)) throw new Error('That is not a date and time.')
      if (dueAt <= Date.now()) {
        throw new Error(`${when(dueAt)} has already passed. Ask the user for a later time.`)
      }
      if (i.channels.includes('email') && !googleStatus().connected) {
        throw new Error(
          "Reminders are emailed through the user's Google account, which is not connected. Tell the user to connect Google in Settings > Google, or to choose another way to be reminded."
        )
      }
      const reminder = addReminder({
        title: i.title,
        details: i.details,
        url: i.url && /^https?:\/\//.test(i.url) ? i.url : undefined,
        dueAt,
        channels: i.channels
      })
      remindersChanged()
      return {
        status: 'Reminder set',
        id: reminder.id,
        goesOff: when(dueAt),
        by: reminder.channels.map((c) => CHANNEL_NAMES[c]),
        note: 'A reminder that comes due while the app is closed goes off when it is next opened.'
      }
    },
    summary: (out: { goesOff: string }) => out.goesOff
  }),

  reminder_list: defineTool({
    description:
      'List the reminders that have not gone off yet, soonest first. Use before cancelling one to find its id.',
    input: z.object({}),
    label: () => 'Reading the reminders',
    run: async () =>
      listReminders().map((r) => ({
        id: r.id,
        title: r.title,
        details: r.details,
        url: r.url,
        goesOff: when(r.dueAt),
        by: r.channels.map((c) => CHANNEL_NAMES[c])
      })),
    summary: (out: unknown[]) => `${out.length} reminder${out.length === 1 ? '' : 's'}`
  }),

  reminder_reschedule: defineTool({
    description:
      'Move a waiting reminder to another date and time, by id (from reminder_list). Everything else about it stays as it was.',
    input: z.object({
      id: z.string(),
      at: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
        .describe("The new time, in the user's own time zone, as YYYY-MM-DDTHH:MM")
    }),
    label: () => 'Moving a reminder',
    run: async (i) => {
      const dueAt = new Date(i.at).getTime()
      if (Number.isNaN(dueAt)) throw new Error('That is not a date and time.')
      if (dueAt <= Date.now()) {
        throw new Error(`${when(dueAt)} has already passed. Ask the user for a later time.`)
      }
      const moved = rescheduleReminder(i.id, dueAt)
      if (!moved) throw new Error('No waiting reminder with that id.')
      remindersChanged()
      return { status: 'Moved', title: moved.title, goesOff: when(dueAt) }
    },
    summary: (out: { goesOff: string }) => out.goesOff
  }),

  reminder_cancel: defineTool({
    description:
      'Cancel a reminder by id (from reminder_list). To change what it says or how it is delivered, cancel it and set it again.',
    input: z.object({ id: z.string() }),
    label: () => 'Cancelling a reminder',
    run: async (i) => {
      if (!removeReminder(i.id)) throw new Error('No waiting reminder with that id.')
      remindersChanged()
      return { status: 'Cancelled' }
    },
    summary: () => 'Cancelled'
  })
}
