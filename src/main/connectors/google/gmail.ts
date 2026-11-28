import { z } from 'zod'
import type { EmailAttachment, InboxEntry } from '../../../shared/types'
import { clip, defineTool, type ToolRecord } from '../../ai/tooldef'
import { sortMail } from '../../mailSort'
import { getSettings } from '../../store/settings'
import { gjson, googleStatus } from './auth'

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'

interface Part {
  partId?: string
  filename?: string
  mimeType?: string
  body?: { data?: string; attachmentId?: string; size?: number }
  parts?: Part[]
  headers?: { name: string; value: string }[]
}
interface Message {
  id: string
  threadId: string
  snippet: string
  labelIds?: string[]
  payload: Part
}

const header = (m: Message, name: string): string =>
  m.payload.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''

const decode = (data?: string): string =>
  data ? Buffer.from(data, 'base64url').toString('utf8') : ''

function findPart(part: Part, mime: string): string {
  if (part.mimeType === mime && part.body?.data) return decode(part.body.data)
  for (const p of part.parts ?? []) {
    const found = findPart(p, mime)
    if (found) return found
  }
  return ''
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|tr|li|h[1-6])>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*/g, '\n\n')
    .trim()
}

const bodyText = (m: Message): string =>
  findPart(m.payload, 'text/plain') || htmlToText(findPart(m.payload, 'text/html'))

export async function searchMessages(query: string, max: number): Promise<InboxEntry[]> {
  const list = await gjson<{ messages?: { id: string }[] }>(
    `${API}/messages?maxResults=${max}&q=${encodeURIComponent(query)}`
  )
  const messages = await Promise.all(
    (list.messages ?? []).map((m) =>
      gjson<Message>(
        `${API}/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=List-Unsubscribe`
      )
    )
  )
  const rules = getSettings().mailRules
  return messages.map((m) => {
    const from = header(m, 'From')
    const subject = header(m, 'Subject')
    const sorted = sortMail(
      { from, subject, listUnsubscribe: header(m, 'List-Unsubscribe') },
      rules
    )
    return {
      id: m.id,
      threadId: m.threadId,
      from,
      subject: subject || '(no subject)',
      snippet: m.snippet,
      date: header(m, 'Date'),
      unread: m.labelIds?.includes('UNREAD') ?? false,
      ...(sorted.newsletter ? { newsletter: true } : {}),
      sorting: sorted.why,
      ...(sorted.kind ? { kind: sorted.kind } : {})
    }
  })
}

/** The From header of one message. */
export async function messageSender(id: string): Promise<string> {
  return header(
    await gjson<Message>(`${API}/messages/${id}?format=metadata&metadataHeaders=From`),
    'From'
  )
}

const partHeader = (p: Part, name: string): string =>
  p.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? ''

/** The parts of a message that are files the sender attached. */
function attachmentParts(part: Part, out: Part[] = []): Part[] {
  if (part.partId && part.filename && part.body?.attachmentId) {
    // Pictures placed in the text itself (logos in a signature, mostly) are not attachments.
    const inText =
      partHeader(part, 'content-id') &&
      !/^attachment/i.test(partHeader(part, 'content-disposition'))
    if (!inText) out.push(part)
  }
  for (const p of part.parts ?? []) attachmentParts(p, out)
  return out
}

const fullMessage = (id: string): Promise<Message> =>
  gjson<Message>(`${API}/messages/${encodeURIComponent(id)}?format=full`)

/** The files attached to one message. */
export async function messageAttachments(id: string): Promise<EmailAttachment[]> {
  return attachmentParts((await fullMessage(id)).payload)
    .slice(0, 20)
    .map((p) => ({
      id: p.partId!,
      messageId: id,
      name: p.filename!,
      mimeType: p.mimeType ?? 'application/octet-stream',
      size: p.body?.size ?? 0
    }))
}

/** The content of one attachment. */
export async function attachmentBytes(a: EmailAttachment): Promise<Buffer> {
  // Gmail hands out a new attachment id each time a message is fetched, so it is looked up now.
  const part = attachmentParts((await fullMessage(a.messageId)).payload).find(
    (p) => p.partId === a.id && p.filename === a.name
  )
  if (!part) throw new Error('This attachment is no longer on the email.')
  const { data } = await gjson<{ data?: string }>(
    `${API}/messages/${encodeURIComponent(a.messageId)}/attachments/${encodeURIComponent(part.body!.attachmentId!)}`
  )
  return Buffer.from(data ?? '', 'base64url')
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™'
}

const decodeEntities = (s: string): string =>
  s
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, n: string) => {
      const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : parseInt(n, 10)
      // Zero-width and soft-hyphen padding, which senders use to shape the inbox preview.
      if ([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0xad, 0x34f].includes(code)) return ''
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    })
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/&amp;/gi, '&')

/**
 * An HTML email as text that keeps its shape, for showing the email to the user: paragraphs,
 * headings as "# " lines, list items as "• " lines, quoted replies as "> " lines and links as
 * [label](url). Still only text: no tag or attribute of the email survives.
 */
export function htmlToDisplayText(html: string): string {
  const strip = (s: string): string => s.replace(/<[^>]+>/g, ' ')
  let s = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head|noscript|svg|title)\b[\s\S]*?<\/\1>/gi, ' ')
    // Line breaks in the source mean nothing in HTML.
    .replace(/\s+/g, ' ')
    .replace(
      /<a\b[^>]*?\bhref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)[^>]*>(.*?)<\/a>/gi,
      (_m, q: string, inner: string) => {
        const url = q.replace(/^["']|["']$/g, '').trim()
        const label = strip(inner).replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()
        if (!/^https?:\/\//i.test(url)) return label
        // A link around a picture has nothing to show.
        if (!label) return ' '
        const href = url.replace(
          /[()\s]/g,
          (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`
        )
        return /^(https?:\/\/|www\.)/i.test(label) ? href : `[${label}](${href})`
      }
    )
    .replace(/<h[1-6]\b[^>]*>/gi, '\n\n# ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<hr\b[^>]*>/gi, '\n\n')
    .replace(/<\/(p|h[1-6]|table|ul|ol)>/gi, '\n\n')
    .replace(/<\/(div|tr)>|<br\s*\/?>/gi, '\n')
  // Innermost quotes first, so a quote within a quote ends up as "> > ".
  const quote = /<blockquote\b[^>]*>((?:(?!<blockquote\b)[\s\S])*?)<\/blockquote>/i
  for (let i = 0; i < 50 && quote.test(s); i++) {
    s = s.replace(quote, (_m, inner: string) => {
      const lines = strip(inner)
        .split('\n')
        .map((l) => l.trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .split('\n')
      return `\n\n${lines.map((l) => `> ${l}`).join('\n')}\n\n`
    })
  }
  return (
    decodeEntities(strip(s))
      .replace(/[ \t\u00a0]+/g, ' ')
      .split('\n')
      .map((l) => l.trim())
      // A heading or list item that turned out empty.
      .filter((l) => l !== '#' && l !== '•')
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  )
}

/** Plain-text body of one message, for summaries. */
export async function readMessageText(id: string): Promise<string> {
  return bodyText(await gjson<Message>(`${API}/messages/${id}?format=full`))
}

/**
 * The body of one message for the user to read: the text the sender wrote, or else their HTML
 * turned into text that keeps its paragraphs, lists, quotes and links.
 */
export async function readMessageDisplayText(id: string): Promise<string> {
  const m = await gjson<Message>(`${API}/messages/${id}?format=full`)
  return findPart(m.payload, 'text/plain') || htmlToDisplayText(findPart(m.payload, 'text/html'))
}

// Header values must stay on one line, or a crafted value could add extra headers.
const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim()
const encodeHeader = (s: string): string =>
  /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`

function buildRaw(mail: z.infer<typeof mailInput>): string {
  const lines = [
    `To: ${oneLine(mail.to)}`,
    mail.cc ? `Cc: ${oneLine(mail.cc)}` : '',
    `Subject: ${encodeHeader(oneLine(mail.subject))}`,
    mail.inReplyTo ? `In-Reply-To: ${oneLine(mail.inReplyTo)}` : '',
    mail.inReplyTo ? `References: ${oneLine(mail.inReplyTo)}` : '',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(mail.body, 'utf8')
      .toString('base64')
      .replace(/(.{76})/g, '$1\r\n')
  ].filter((l, i) => l !== '' || i === 8)
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url')
}

const mailInput = z.object({
  to: z.string().describe('Recipient addresses, comma separated'),
  cc: z.string().optional(),
  subject: z.string(),
  body: z.string().describe('Plain text body'),
  threadId: z.string().optional().describe('Set when replying, to keep the reply in the thread'),
  inReplyTo: z
    .string()
    .optional()
    .describe('messageIdHeader of the message being replied to (from gmail_read_thread)')
})

/**
 * Sends a plain-text message from the user's Gmail account to that same account. For mail the
 * app sends the user on its own, such as a reminder, so there is no approval step.
 */
export async function sendToSelf(subject: string, text: string): Promise<void> {
  const to =
    googleStatus().email || (await gjson<{ emailAddress?: string }>(`${API}/profile`)).emailAddress
  if (!to) throw new Error('Could not tell which address the Google account has.')
  await gjson(`${API}/messages/send`, {
    method: 'POST',
    body: JSON.stringify({
      raw: buildRaw({ to, subject: subject.replace(/\s+/g, ' ').slice(0, 200), body: text })
    })
  })
}

const mailFields = (m: z.infer<typeof mailInput>): { label: string; value: string }[] => [
  { label: 'To', value: m.to },
  ...(m.cc ? [{ label: 'Cc', value: m.cc }] : []),
  { label: 'Subject', value: m.subject }
]

export const gmailTools: ToolRecord = {
  gmail_search: defineTool({
    description:
      'Search the user\'s Gmail with Gmail search syntax (e.g. "is:unread newer_than:2d", "from:anna invoice"). Returns message summaries; use gmail_read_thread for full text. Each says whether the app sorts it as a newsletter (which get no update card while newsletters are skipped) and, in "sorting", why; mail_rules changes that.',
    input: z.object({
      query: z.string(),
      max: z.number().int().min(1).max(25).default(10)
    }),
    label: (i) => `Searching mail: ${i.query}`,
    run: (i) => searchMessages(i.query, i.max),
    summary: (out: InboxEntry[]) => `${out.length} message${out.length === 1 ? '' : 's'}`
  }),

  gmail_read_thread: defineTool({
    description: 'Read every message in a Gmail thread, with full plain-text bodies.',
    input: z.object({ threadId: z.string() }),
    label: () => 'Reading email thread',
    run: async (i) => {
      const thread = await gjson<{ messages: Message[] }>(
        `${API}/threads/${i.threadId}?format=full`
      )
      return thread.messages.map((m) => ({
        id: m.id,
        messageIdHeader: header(m, 'Message-ID'),
        from: header(m, 'From'),
        to: header(m, 'To'),
        date: header(m, 'Date'),
        subject: header(m, 'Subject'),
        body: clip(bodyText(m), 15_000)
      }))
    },
    summary: (out: unknown[]) => `${out.length} message${out.length === 1 ? '' : 's'}`
  }),

  gmail_create_draft: defineTool({
    description:
      'Save an email as a draft in Gmail for the user to review and send themselves. Prefer this over gmail_send unless the user asked to send.',
    input: mailInput,
    label: (i) => `Saving draft to ${i.to}`,
    approval: (i) => ({
      title: 'Save this draft to Gmail?',
      confirmLabel: 'Save draft',
      fields: mailFields(i),
      body: i.body
    }),
    run: async (i) => {
      const draft = await gjson<{ id: string }>(`${API}/drafts`, {
        method: 'POST',
        body: JSON.stringify({ message: { raw: buildRaw(i), threadId: i.threadId } })
      })
      return { draftId: draft.id, status: 'Draft saved in Gmail' }
    },
    summary: () => 'Draft saved'
  }),

  gmail_send: defineTool({
    description:
      "Send an email from the user's Gmail account. Only use when the user asked to send.",
    input: mailInput,
    label: (i) => `Sending email to ${i.to}`,
    approval: (i) => ({
      title: 'Send this email?',
      confirmLabel: 'Send email',
      fields: mailFields(i),
      body: i.body
    }),
    run: async (i) => {
      const sent = await gjson<{ id: string }>(`${API}/messages/send`, {
        method: 'POST',
        body: JSON.stringify({ raw: buildRaw(i), threadId: i.threadId })
      })
      return { messageId: sent.id, status: 'Email sent' }
    },
    summary: () => 'Email sent'
  })
}
