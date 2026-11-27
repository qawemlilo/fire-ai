import { z } from 'zod'
import type { CalendarAttendee, CalendarEntry } from '../../../shared/types'
import { defineTool, type ToolRecord } from '../../ai/tooldef'
import { gjson } from './auth'

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'

interface GEvent {
  id: string
  summary?: string
  location?: string
  description?: string
  htmlLink?: string
  recurringEventId?: string
  start: { dateTime?: string; date?: string }
  end: { dateTime?: string; date?: string }
  hangoutLink?: string
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
  organizer?: { email?: string; displayName?: string }
  attendees?: {
    email: string
    displayName?: string
    self?: boolean
    resource?: boolean
    responseStatus?: string
  }[]
}

const RESPONSES = ['accepted', 'declined', 'tentative', 'needsAction'] as const
const response = (status?: string): CalendarAttendee['response'] =>
  RESPONSES.find((r) => r === status)

async function listEvents(timeMin: string, timeMax: string, query?: string): Promise<GEvent[]> {
  const params = new URLSearchParams({
    timeMin: new Date(timeMin).toISOString(),
    timeMax: new Date(timeMax).toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '50'
  })
  if (query) params.set('q', query)
  return (await gjson<{ items?: GEvent[] }>(`${API}?${params}`)).items ?? []
}

/** From this hour (local time) the panel also looks ahead to tomorrow. */
const TOMORROW_FROM_HOUR = 15

export async function calendarPanel(): Promise<CalendarEntry[]> {
  const start = new Date()
  const lookAhead = start.getHours() >= TOMORROW_FROM_HOUR
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + (lookAhead ? 2 : 1)) // today, plus tomorrow late in the day
  const events = await listEvents(start.toISOString(), end.toISOString())
  return events.map((e) => ({
    id: e.id,
    title: e.summary ?? '(no title)',
    start: e.start.dateTime ?? e.start.date ?? '',
    end: e.end.dateTime ?? e.end.date ?? '',
    allDay: !e.start.dateTime,
    location: e.location,
    link: e.htmlLink,
    seriesId: e.recurringEventId,
    description: e.description,
    meetingLink:
      e.hangoutLink ??
      e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri,
    organizer: e.organizer?.displayName ?? e.organizer?.email,
    attendees: e.attendees
      ?.filter((a) => !a.resource)
      .map((a) => ({
        email: a.email,
        name: a.displayName,
        self: a.self,
        response: response(a.responseStatus)
      }))
  }))
}

const when = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })

export const calendarTools: ToolRecord = {
  calendar_list_events: defineTool({
    description: "List events on the user's primary Google Calendar between two times.",
    input: z.object({
      timeMin: z.string().describe('ISO 8601 start, e.g. 2026-03-01T00:00:00+02:00'),
      timeMax: z.string().describe('ISO 8601 end'),
      query: z.string().optional().describe('Free-text filter')
    }),
    label: () => 'Checking calendar',
    run: async (i) =>
      (await listEvents(i.timeMin, i.timeMax, i.query)).map((e) => ({
        id: e.id,
        title: e.summary,
        start: e.start.dateTime ?? e.start.date,
        end: e.end.dateTime ?? e.end.date,
        location: e.location,
        description: e.description?.slice(0, 500),
        attendees: e.attendees?.map((a) => a.email)
      })),
    summary: (out: unknown[]) => `${out.length} event${out.length === 1 ? '' : 's'}`
  }),

  calendar_create_event: defineTool({
    description:
      "Create an event on the user's primary Google Calendar. Attendees are emailed an invitation.",
    input: z.object({
      title: z.string(),
      start: z.string().describe('ISO 8601 start with UTC offset, e.g. 2026-03-01T14:00:00+02:00'),
      end: z.string().describe('ISO 8601 end with UTC offset'),
      description: z.string().optional(),
      location: z.string().optional(),
      attendees: z.array(z.string()).optional().describe('Email addresses to invite')
    }),
    label: (i) => `Creating event: ${i.title}`,
    approval: (i) => ({
      title: 'Create this calendar event?',
      confirmLabel: 'Create event',
      fields: [
        { label: 'Title', value: i.title },
        { label: 'Starts', value: when(i.start) },
        { label: 'Ends', value: when(i.end) },
        ...(i.location ? [{ label: 'Where', value: i.location }] : []),
        ...(i.attendees?.length
          ? [{ label: 'Invites sent to', value: i.attendees.join(', ') }]
          : [])
      ],
      body: i.description
    }),
    run: async (i) => {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      const event = await gjson<GEvent>(
        `${API}?sendUpdates=${i.attendees?.length ? 'all' : 'none'}`,
        {
          method: 'POST',
          body: JSON.stringify({
            summary: i.title,
            description: i.description,
            location: i.location,
            start: { dateTime: new Date(i.start).toISOString(), timeZone },
            end: { dateTime: new Date(i.end).toISOString(), timeZone },
            attendees: i.attendees?.map((email) => ({ email }))
          })
        }
      )
      return { eventId: event.id, link: event.htmlLink, status: 'Event created' }
    },
    summary: () => 'Event created'
  })
}
