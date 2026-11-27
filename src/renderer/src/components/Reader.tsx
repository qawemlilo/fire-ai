import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Sparkles, X } from 'lucide-react'
import type {
  Article,
  ArticleBlock,
  ArticleSpan,
  NewsItem,
  PanelResult
} from '../../../shared/types'
import { useApp } from '../store'
import BookmarkButton from './BookmarkButton'
import NewsVote from './NewsVote'

// The story reader: a panel that slides in from the right over the updates and chat column
// when a headline is clicked. The main process extracts the story from its page and sends
// plain blocks of text, which are drawn here; nothing from the page is loaded by the window.

const iconButton = 'rounded-full p-2 text-muted hover:bg-line hover:text-ink'

function Spans({ spans }: { spans: ArticleSpan[] }): React.JSX.Element {
  return (
    <>
      {spans.map((s, n) => {
        const style = `${s.bold ? 'font-semibold' : ''} ${s.italic ? 'italic' : ''}`
        return s.href ? (
          <a
            key={n}
            href={s.href}
            className={`text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent ${style}`}
            onClick={(e) => {
              e.preventDefault()
              void window.api.openExternal(s.href!)
            }}
          >
            {s.text}
          </a>
        ) : s.bold || s.italic ? (
          <span key={n} className={style}>
            {s.text}
          </span>
        ) : (
          s.text
        )
      })}
    </>
  )
}

function Block({ block }: { block: ArticleBlock }): React.JSX.Element {
  if (block.kind === 'list') {
    const List = block.ordered ? 'ol' : 'ul'
    return (
      <List className={`flex flex-col gap-2 pl-6 ${block.ordered ? 'list-decimal' : 'list-disc'}`}>
        {block.items.map((item, n) => (
          <li key={n} className="pl-1 marker:text-muted">
            <Spans spans={item} />
          </li>
        ))}
      </List>
    )
  }
  if (block.kind === 'heading') {
    return (
      <h2 className="mt-3 text-[19px] leading-snug font-semibold">
        <Spans spans={block.spans} />
      </h2>
    )
  }
  if (block.kind === 'quote') {
    return (
      <blockquote className="border-l-[3px] border-fire pl-4 text-ink/85 italic">
        <Spans spans={block.spans} />
      </blockquote>
    )
  }
  return (
    <p>
      <Spans spans={block.spans} />
    </p>
  )
}

function Skeleton(): React.JSX.Element {
  return (
    <div className="flex animate-pulse flex-col gap-3" role="status" aria-label="Loading the story">
      <div className="mb-3 aspect-[16/9] w-full rounded-[18px] bg-line" />
      {[100, 96, 88, 100, 92, 60].map((w, n) => (
        <div key={n} className="h-3.5 rounded-full bg-line" style={{ width: `${w}%` }} />
      ))}
    </div>
  )
}

/**
 * The story in a few points, written by the AI model when asked for. Points written before
 * come with the story and are shown straight away.
 */
function Tldr({ id, kept }: { id: string; kept?: string[] }): React.JSX.Element {
  const [points, setPoints] = useState<string[] | null>(kept?.length ? kept : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const write = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const r = await window.api.news
      .tldr(id)
      .catch((err): PanelResult<string[]> => ({ ok: false, reason: 'error', message: String(err) }))
    setBusy(false)
    if (r.ok) setPoints(r.data)
    else setError(r.message ?? 'The summary could not be written.')
  }

  if (points) {
    return (
      <section
        aria-label="TL;DR"
        className="rounded-[18px] border border-line bg-line/40 px-5 py-4 text-[15px] leading-[1.55]"
      >
        <h2 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold tracking-[0.08em] text-muted uppercase">
          <Sparkles size={13} aria-hidden />
          TL;DR
        </h2>
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {points.map((point, n) => (
            <li key={n} className="pl-0.5 marker:text-muted">
              {point}
            </li>
          ))}
        </ul>
      </section>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className="pill self-start" disabled={busy} onClick={() => void write()}>
        <Sparkles size={15} aria-hidden className={busy ? 'animate-pulse' : ''} />
        {busy ? 'Summarising…' : 'TL;DR'}
      </button>
      {error && (
        <span role="alert" className="text-[13.5px] text-muted">
          {error}
        </span>
      )}
    </div>
  )
}

/** One story's content. Remounted (via `key`) when another headline is clicked. */
function Story({ item }: { item: NewsItem }): React.JSX.Element {
  const [result, setResult] = useState<PanelResult<Article> | null>(null)
  useEffect(() => {
    let stale = false
    window.api.news
      .article(item.id, { title: item.title, source: item.source, at: item.at })
      .catch((err): PanelResult<Article> => ({ ok: false, reason: 'error', message: String(err) }))
      .then((r) => !stale && setResult(r))
    return () => {
      stale = true
    }
    // The story's details go with the first request only, to be kept with its saved copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  const article = result?.ok ? result.data : null
  const published = item.at
    ? new Date(item.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
    : ''
  const facts = [article?.byline, published, article ? `${article.minutes} min read` : ''].filter(
    Boolean
  )

  return (
    <article className="selectable mx-auto w-full max-w-[68ch] px-8 pt-2 pb-14">
      <h1 className="text-[28px] leading-[1.18] font-semibold tracking-[-0.015em] text-balance">
        {item.title}
      </h1>
      {facts.length > 0 && <p className="mt-3 text-[13.5px] text-muted">{facts.join(' · ')}</p>}

      <div className="mt-6 flex flex-col gap-[1.05em] text-[16.5px] leading-[1.65]">
        {!result && <Skeleton />}
        {article && (
          <>
            <Tldr id={item.id} kept={article.tldr} />
            {article.image && (
              <img src={article.image} alt="" className="mb-2 w-full rounded-[18px] bg-line" />
            )}
            {article.blocks.map((block, n) => (
              <Block key={n} block={block} />
            ))}
          </>
        )}
        {result && !result.ok && (
          <>
            {item.summary && <p>{item.summary}</p>}
            <p className="text-[14.5px] text-muted">
              {result.message ?? 'The story could not be loaded.'} Some publishers only show their
              stories in a browser.
            </p>
          </>
        )}
        {result && (
          <button
            className={`pill mt-3 self-start ${result.ok ? '' : 'pill-dark'}`}
            onClick={() => void window.api.openExternal(item.url)}
          >
            <ExternalLink size={15} aria-hidden />
            {result.ok ? 'Read on the publisher’s site' : 'Open in your browser'}
          </button>
        )}
      </div>
    </article>
  )
}

export default function Reader(): React.JSX.Element | null {
  const item = useApp((s) => s.article)
  // Mounted only while a story is open, so each opening starts fresh.
  return item && <Panel item={item} />
}

function Panel({ item }: { item: NewsItem }): React.JSX.Element {
  const closeArticle = useApp((s) => s.closeArticle)
  // The story being put away. Clicking another headline meanwhile keeps the reader open.
  const [closingId, setClosingId] = useState<string | null>(null)
  const closing = closingId === item.id
  // True once the panel has finished sliding in and fully covers what is under it.
  const [settled, setSettled] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panel.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setClosingId(item.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item.id])

  return (
    // Starts below the header so the tabs and window buttons stay in reach.
    <div className="no-drag absolute inset-x-0 top-14 bottom-0 z-[5] overflow-hidden px-3 pb-3">
      <div
        ref={panel}
        role="dialog"
        aria-label={item.title}
        tabIndex={-1}
        data-closing={closing || undefined}
        data-reader-settled={(settled && !closing) || undefined}
        className="reader flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card outline-none"
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return
          if (closing) closeArticle()
          else setSettled(true)
        }}
      >
        <header className="flex shrink-0 items-center gap-1 py-2.5 pr-3 pl-8">
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-muted">
            {[item.feed, item.source].filter(Boolean).join(' · ')}
          </span>
          <NewsVote item={item} size={16} />
          <BookmarkButton item={item} size={17} />
          <button
            className={iconButton}
            aria-label="Open the story in your browser"
            title="Open in your browser"
            onClick={() => void window.api.openExternal(item.url)}
          >
            <ExternalLink size={17} />
          </button>
          <button
            className={iconButton}
            aria-label="Close the story"
            title="Close (Esc)"
            onClick={() => setClosingId(item.id)}
          >
            <X size={18} />
          </button>
        </header>
        <div className="reader-scroll min-h-0 flex-1 overflow-y-auto bg-surface">
          <Story key={item.id} item={item} />
        </div>
      </div>
    </div>
  )
}
