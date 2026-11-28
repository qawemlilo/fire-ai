import { z } from 'zod'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { listActivity, sumActivity } from '../store/db'
import { getSettings } from '../store/settings'

// The record of how the app is used (main/activity.ts), for the assistant to answer questions
// about habits and to recommend from. Read-only; what it returns goes to the AI provider like
// any other tool result.

const DAY = 24 * 60 * 60_000

const KIND = z
  .enum(['station', 'article', 'feature', 'app'])
  .describe(
    'station: radio stations listened to. article: news stories read in the reader. feature: screens and features of the app used. app: the times the app was open'
  )

const when = (value: string | undefined, name: string): number | undefined => {
  if (!value) return undefined
  const at = new Date(value).getTime()
  if (Number.isNaN(at)) throw new Error(`"${name}" must be an ISO 8601 date such as 2026-11-16.`)
  return at
}

/** The years the user has switched off in Settings > Activity; the assistant does not read them. */
const hidden = (): number[] => getSettings().activityHiddenYears

const minutes = (seconds: number): number => Math.round(seconds / 6) / 10

export const activityTools: ToolRecord = {
  activity_summary: defineTool({
    description:
      "Add up the user's activity in the app over a period (the last 30 days unless told otherwise): which radio stations they listened to most, which news stories or publishers they read most, which features they use most, how long the app was open. Gives each entry's count and minutes, most time first. Group by item (each station, story or feature), by group (a story's publisher, a station's country), or by day or hour of the day to see when. A station's id works with radio_play; a story's id is its address. Use it before recommending stations or reading: find what they favour, then look for more like it that is not already in the list.",
    input: z.object({
      kind: KIND,
      by: z.enum(['item', 'group', 'day', 'hour']).default('item'),
      since: z.string().optional().describe('ISO 8601 date; 30 days ago if left out'),
      until: z.string().optional().describe('ISO 8601 date; now if left out'),
      max: z.number().int().min(1).max(50).default(15)
    }),
    label: (i) =>
      ({
        station: 'Looking at what you listened to',
        article: 'Looking at what you read',
        feature: 'Looking at which features you use',
        app: 'Looking at when the app was open'
      })[i.kind],
    run: async (i) => {
      const since = when(i.since, 'since') ?? Date.now() - 30 * DAY
      const until = when(i.until, 'until')
      const rows = sumActivity({ kind: i.kind, since, until, hiddenYears: hidden() }, i.by, i.max)
      return {
        from: new Date(since).toISOString(),
        to: new Date(until ?? Date.now()).toISOString(),
        ...(hidden().length
          ? {
              leftOut: `The user switched off these years in Settings > Activity: ${hidden().join(', ')}`
            }
          : {}),
        entries: rows.map((r) =>
          i.by === 'item'
            ? {
                name: r.label,
                id: r.key,
                [i.kind === 'article' ? 'publisher' : 'country']: r.group,
                ...(r.data as Record<string, unknown> | undefined),
                times: r.times,
                minutes: minutes(r.seconds),
                last: new Date(r.lastAt).toISOString()
              }
            : {
                [i.by === 'group' ? (i.kind === 'article' ? 'publisher' : 'country') : i.by]:
                  r.key || 'unknown',
                times: r.times,
                minutes: minutes(r.seconds)
              }
        )
      }
    },
    summary: (out: { entries: unknown[] }) =>
      `${out.entries.length} entr${out.entries.length === 1 ? 'y' : 'ies'}`
  }),

  activity_log: defineTool({
    description:
      "List single entries of the user's activity in the app, newest first, each with when it started and ended and how long it lasted: each time the app was opened and closed, a screen or feature was used, a story was read or a station was listened to. For totals and rankings use activity_summary instead.",
    input: z.object({
      kind: KIND.optional(),
      query: z
        .string()
        .optional()
        .describe('Words that must all appear in the name, publisher or country'),
      since: z.string().optional().describe('Only entries after this ISO 8601 date'),
      until: z.string().optional().describe('Only entries before this ISO 8601 date'),
      max: z.number().int().min(1).max(100).default(30)
    }),
    label: () => 'Reading your activity in the app',
    run: async (i) =>
      listActivity(
        {
          kind: i.kind,
          query: i.query,
          since: when(i.since, 'since'),
          until: when(i.until, 'until'),
          hiddenYears: hidden()
        },
        i.max
      ).map((r) => ({
        kind: r.kind,
        name: r.label,
        id: r.kind === 'station' || r.kind === 'article' ? r.subject : undefined,
        group: r.group,
        started: new Date(r.at).toISOString(),
        // The app's own row is topped up each minute, so the latest one may still be going on.
        ended: new Date(r.endedAt).toISOString(),
        minutes: minutes(r.seconds)
      })),
    summary: (out: unknown[]) => `${out.length} entr${out.length === 1 ? 'y' : 'ies'}`
  })
}
