import { z } from 'zod'
import { clip, defineTool, type ToolRecord } from '../ai/tooldef'
import { loadConversation, searchConversations, searchHistory } from '../store/db'

// What the app remembers, for the assistant to look things up in: every saved chat, and the
// history of changes. All read-only; what a search returns goes to the AI provider like any
// other tool result.

const when = (value: string | undefined, name: string): number | undefined => {
  if (!value) return undefined
  const at = new Date(value).getTime()
  if (Number.isNaN(at)) throw new Error(`"${name}" must be an ISO 8601 date such as 2026-11-16.`)
  return at
}

/** The part of a long message around the first word that matched. */
function excerpt(text: string, query: string): string {
  const first = query.toLowerCase().split(/\s+/).find(Boolean) ?? ''
  const at = Math.max(0, text.toLowerCase().indexOf(first))
  const start = Math.max(0, at - 200)
  const piece = text.slice(start, at + 500)
  return `${start > 0 ? '…' : ''}${piece}${start + piece.length < text.length ? '…' : ''}`
}

export const memoryTools: ToolRecord = {
  chats_search: defineTool({
    description:
      "Search every saved chat between the user and you, including earlier ones, for messages containing all the given words. Returns matching messages with the chat's id and title. Follow with chats_read to see a chat in full.",
    input: z.object({
      query: z.string().min(1).describe('Words to look for; a message must contain all of them'),
      max: z.number().int().min(1).max(30).default(10)
    }),
    label: (i) => `Searching earlier chats for "${i.query}"`,
    run: async (i) =>
      searchConversations(i.query, i.max).map((m) => ({
        conversationId: m.conversationId,
        chat: m.title,
        date: new Date(m.at).toISOString(),
        from: m.from,
        text: excerpt(m.text, i.query)
      })),
    summary: (out: unknown[]) => `${out.length} message${out.length === 1 ? '' : 's'}`
  }),

  chats_read: defineTool({
    description:
      'Read a saved chat in full by its id (from chats_search): what the user asked, what you replied and which actions were taken.',
    input: z.object({ conversationId: z.string() }),
    label: () => 'Reading an earlier chat',
    run: async (i) => {
      const chat = loadConversation(i.conversationId)
      if (!chat) throw new Error('No chat with that id.')
      return {
        title: chat.title,
        lastActive: new Date(chat.updatedAt).toISOString(),
        messages: chat.items.map((item) => ({
          date: item.at ? new Date(item.at).toISOString() : undefined,
          from: item.kind === 'tool' ? 'action' : item.kind,
          text:
            item.kind === 'tool'
              ? `${item.label} (${item.status}${item.detail ? `: ${item.detail}` : ''})`
              : clip(item.text, 6_000)
        }))
      }
    },
    summary: (out: { messages: unknown[] }) => `${out.messages.length} messages`
  }),

  history_search: defineTool({
    description:
      "Search the app's history of changes, newest first. It records every change with who made it (user, assistant or app) and the content involved: tasks added, checked off, removed or cleared; update cards that arrived or were cleared (email, GitHub, calendar, post drafts); settings changes; chats deleted; accounts connected; and actions you carried out or the user declined, such as emails sent, events created, issues, comments and commits. Kinds look like todo.added, card.dismissed, settings.changed, action.gmail_send.",
    input: z.object({
      query: z.string().optional().describe('Words that must all appear in the entry'),
      kind: z
        .string()
        .optional()
        .describe('Kind or its first part, e.g. "todo", "card.added", "action"'),
      since: z.string().optional().describe('Only entries after this ISO 8601 date'),
      until: z.string().optional().describe('Only entries before this ISO 8601 date'),
      max: z.number().int().min(1).max(100).default(30)
    }),
    label: (i) => (i.query ? `Searching the history for "${i.query}"` : 'Reading the history'),
    run: async (i) =>
      searchHistory({
        query: i.query,
        kind: i.kind,
        since: when(i.since, 'since'),
        until: when(i.until, 'until'),
        max: i.max
      }).map((h) => ({
        date: new Date(h.at).toISOString(),
        by: h.actor,
        kind: h.kind,
        summary: h.summary,
        data: clip(JSON.stringify(h.data), 3_000)
      })),
    summary: (out: unknown[]) => `${out.length} entr${out.length === 1 ? 'y' : 'ies'}`
  })
}
