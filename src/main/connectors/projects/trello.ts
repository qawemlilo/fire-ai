import { extname } from 'path'
import type { ExportedTicket } from '../../../shared/extension'

// Turning a Trello card's description into the ticket's. Both are Markdown, but Trello reads
// it a little differently from the way the app shows it, and a card's pictures are addresses
// only someone signed in to Trello can open. Nothing here talks to Trello.

const MAX_DESCRIPTION = 200_000
/** Pictures the window can show itself (the same as attachments.ts). */
const PICTURES = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.svg']

/** A file kept with the ticket that came from the card: its id here and its id on Trello. */
export interface KeptFile {
  id: string
  name: string
  trelloId?: string
}

/**
 * Trello's Markdown as the app's.
 * - Trello starts a new line wherever the text does. Standard Markdown joins such lines into
 *   one paragraph, so each gets the two trailing spaces that mean "new line here".
 * - Trello marks pasted links that it shows as cards with a made-up title; the title goes.
 * Fenced code is left exactly as it is.
 */
export function trelloMarkdown(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let fence: string | null = null
  return lines
    .map((line, i) => {
      const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
      if (fence) {
        if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null
        return line
      }
      if (mark) {
        fence = mark
        return line
      }
      const next = lines[i + 1]
      const tidy = line.replace(/\]\((<[^>]*>|[^\s)]+)\s+"(?:smartCard-[\w-]+|‌)"\)/g, ']($1)')
      // Only a line of text followed by another one needs telling to break.
      if (!tidy.trim() || next === undefined || !next.trim()) return tidy
      if (/( {2}|\\)$/.test(tidy)) return tidy
      return `${tidy.replace(/\s+$/, '')}  `
    })
    .join('\n')
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Points the description's pictures at the copies kept with the ticket. On Trello a picture in
 * a description is one of the card's attachments, at an address that needs the user's session;
 * once the file is here, the window shows it through `attachment://file/<id>`.
 */
export function withKeptPictures(text: string, files: KeptFile[]): string {
  let out = text
  for (const file of files) {
    if (!file.trelloId || !PICTURES.includes(extname(file.name).toLowerCase())) continue
    out = out.replace(
      new RegExp(
        `https://(?:api\\.)?trello\\.com/1/cards/[^/\\s)]+/attachments/${escapeRegExp(file.trelloId)}/[^\\s)"<>]*`,
        'g'
      ),
      `attachment://file/${file.id}`
    )
  }
  return out
}

/** A link as Markdown, whatever is in its words or its address. */
const link = (name: string, url: string): string =>
  `[${name.replace(/[\\[\]]/g, '\\$&').replace(/\s+/g, ' ')}](<${url.replace(/[<>\s]/g, encodeURIComponent)}>)`

/**
 * The ticket's description for a card: the card's own, as the app's Markdown, with its
 * pictures shown from the files kept so far, and the links attached to the card listed
 * under it (files attached to the card are kept with the ticket instead).
 */
export function describeCard(card: ExportedTicket, files: KeptFile[]): string | undefined {
  let text = withKeptPictures(trelloMarkdown(card.description ?? ''), files).trim()
  const links = (card.attachments ?? []).filter((a) => !a.upload && !text.includes(a.url))
  if (links.length > 0) {
    text = [
      text,
      '**Links on the Trello card**',
      links.map((a) => `- ${link(a.name || a.url, a.url)}`).join('\n')
    ]
      .filter(Boolean)
      .join('\n\n')
  }
  return text.slice(0, MAX_DESCRIPTION) || undefined
}
