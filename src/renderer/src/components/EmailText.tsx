import { useMemo } from 'react'

/**
 * An email's text laid out for reading: paragraphs, headings, lists, quoted replies and links.
 * The email is only ever text. Every element here is made by the app from that text, so nothing
 * the sender wrote can draw markup; a link is the only thing that leaves the app, and only to
 * an http(s) address, which the main process opens in the browser.
 */

type Block =
  | { kind: 'para'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: { marker: string; text: string }[] }
  | { kind: 'quote'; blocks: Block[] }
  /** "On Monday, Sam wrote:" above a quoted reply. */
  | { kind: 'attribution'; text: string }
  | { kind: 'signature'; text: string }

const QUOTE = /^\s*>/
const ITEM = /^\s*([-*•·▪◦‣]|\d{1,3}[.)])\s+(\S.*)$/
const HEADING = /^#{1,6}\s+(\S.*)$/
/** A row of dashes, underscores, equals signs or stars that a sender drew as a divider. */
const RULE = /^\s*([-_=*~–—]\s*){3,}$/
const ATTRIBUTION = /^(on\b.{4,200}\bwrote|.{0,200}\bwrote):\s*$/i
const FORWARDED = /^-{2,}\s*(forwarded|original) message\s*-{2,}$/i

/** Splits an email's text into the blocks it is drawn as. `depth` stops runaway nested quotes. */
function parse(text: string, depth = 0): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []
  const flush = (): void => {
    if (para.length) blocks.push({ kind: 'para', text: para.join('\n') })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, '')
    if (!line.trim()) {
      flush()
      continue
    }
    // "-- " on a line of its own starts the signature, which runs to the end.
    if (depth === 0 && /^-- ?$/.test(line)) {
      flush()
      const rest = lines
        .slice(i + 1)
        .join('\n')
        .trim()
      if (rest) blocks.push({ kind: 'signature', text: rest })
      break
    }
    if (QUOTE.test(line) && depth < 6) {
      flush()
      const quoted: string[] = []
      for (; i < lines.length && QUOTE.test(lines[i]); i++)
        quoted.push(lines[i].replace(/^\s*> ?/, ''))
      i--
      const inner = parse(quoted.join('\n'), depth + 1)
      if (inner.length) blocks.push({ kind: 'quote', blocks: inner })
      continue
    }
    if (RULE.test(line) && !FORWARDED.test(line.trim())) {
      flush()
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      flush()
      blocks.push({ kind: 'heading', text: heading[1] })
      continue
    }
    const item = ITEM.exec(line)
    if (item) {
      flush()
      const last = blocks[blocks.length - 1]
      const list = last?.kind === 'list' ? last : { kind: 'list' as const, items: [] }
      if (list !== last) blocks.push(list)
      const entry = { marker: /\d/.test(item[1]) ? item[1] : '•', text: item[2] }
      // Indented lines that follow belong to the same item.
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1]) && !ITEM.test(lines[i + 1]))
        entry.text += ` ${lines[++i].trim()}`
      list.items.push(entry)
      continue
    }
    if (ATTRIBUTION.test(line.trim()) || FORWARDED.test(line.trim())) {
      flush()
      blocks.push({ kind: 'attribution', text: line.trim() })
      continue
    }
    para.push(line)
  }
  flush()
  return blocks
}

const LINK = /\[([^[\]\n]{1,300})\]\((https?:\/\/[^\s()]+)\)|<?(https?:\/\/[^\s<>"]+)>?/gi

/** A long address cut down to where it goes: the site, and the start of the path. */
function shortUrl(url: string): string {
  try {
    const u = new URL(url)
    const rest = (u.pathname === '/' ? '' : u.pathname) + u.search
    return u.host.replace(/^www\./, '') + (rest.length > 28 ? `${rest.slice(0, 24)}…` : rest)
  } catch {
    return url.length > 60 ? `${url.slice(0, 56)}…` : url
  }
}

/** A run of text with its web addresses and [label](address) pairs made into links. */
function Inline({ text }: { text: string }): React.JSX.Element {
  const parts: React.ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(LINK)) {
    let url = m[2] ?? m[3]
    let end = m.index + m[0].length
    if (!m[2]) {
      // Punctuation after a bare address belongs to the sentence, not the address.
      const trail = /[.,;:!?'")\]]+$/.exec(url)?.[0] ?? ''
      if (trail && !m[0].endsWith('>')) {
        url = url.slice(0, -trail.length)
        end -= trail.length
      }
    }
    const start = m[0].startsWith('<') && !m[0].endsWith('>') ? m.index + 1 : m.index
    if (start > at) parts.push(text.slice(at, start))
    parts.push(
      <a
        key={m.index}
        href={url}
        target="_blank"
        rel="noreferrer"
        title={url}
        className="text-accent underline-offset-2 hover:underline"
      >
        {m[1] ?? shortUrl(url)}
      </a>
    )
    at = end
  }
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts}</>
}

function Blocks({ blocks }: { blocks: Block[] }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2.5">
      {blocks.map((b, i) => {
        switch (b.kind) {
          case 'para':
            return (
              <p key={i} className="whitespace-pre-wrap">
                <Inline text={b.text} />
              </p>
            )
          case 'heading':
            return (
              <p key={i} className="mt-1 font-semibold">
                <Inline text={b.text} />
              </p>
            )
          case 'list':
            return (
              <ul key={i} className="flex flex-col gap-1">
                {b.items.map((item, j) => (
                  <li key={j} className="flex gap-2">
                    <span className="shrink-0 text-muted tabular-nums" aria-hidden>
                      {item.marker}
                    </span>
                    <span className="min-w-0">
                      <Inline text={item.text} />
                    </span>
                  </li>
                ))}
              </ul>
            )
          case 'quote':
            return (
              <blockquote key={i} className="border-l-2 border-line pl-3 text-muted">
                <Blocks blocks={b.blocks} />
              </blockquote>
            )
          case 'attribution':
            return (
              <p key={i} className="text-[13px] text-muted">
                {b.text}
              </p>
            )
          case 'signature':
            return (
              <p
                key={i}
                className="border-t border-line pt-2.5 text-[13px] whitespace-pre-wrap text-muted"
              >
                <Inline text={b.text} />
              </p>
            )
        }
      })}
    </div>
  )
}

export default function EmailText({ text }: { text: string }): React.JSX.Element {
  const blocks = useMemo(() => parse(text), [text])
  return <Blocks blocks={blocks} />
}
