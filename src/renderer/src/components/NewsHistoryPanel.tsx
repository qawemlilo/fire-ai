import { useEffect, useRef, useState } from 'react'
import { History, Newspaper, Trash2, X } from 'lucide-react'
import type { ReadArticle } from '../../../shared/types'
import { ago } from '../glance'
import { useApp } from '../store'

// The stories read before, opened from the clock icon on the headlines card. Like the story
// reader it is a panel over the updates and chat column. Every story opened in the reader is
// kept on this computer, so one picked here opens from that copy rather than the network.

const iconButton = 'rounded-full p-2 text-muted hover:bg-line hover:text-ink'

function Panel(): React.JSX.Element {
  const close = useApp((s) => s.closeNewsHistory)
  const openArticle = useApp((s) => s.openArticle)
  /** Null while the list is being read. */
  const [stories, setStories] = useState<ReadArticle[] | null>(null)
  const [closing, setClosing] = useState(false)
  // True once the panel has finished sliding in and fully covers what is under it.
  const [settled, setSettled] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panel.current?.focus()
    void window.api.news.history().then(setStories)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setClosing(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const count = stories?.length ?? 0
  const clear = async (): Promise<void> => {
    const what = count === 1 ? 'the 1 story' : `all ${count} stories`
    if (!window.confirm(`Clear your news history? This deletes ${what} kept on this computer.`)) {
      return
    }
    await window.api.news.clearHistory()
    setStories([])
  }
  const remove = async (url: string): Promise<void> => {
    await window.api.news.removeFromHistory(url)
    setStories((list) => list?.filter((s) => s.url !== url) ?? null)
  }

  return (
    // Starts below the header so the tabs and window buttons stay in reach.
    <div className="no-drag absolute inset-x-0 top-14 bottom-0 z-[5] overflow-hidden px-3 pb-3">
      <div
        ref={panel}
        role="dialog"
        aria-label="News history"
        tabIndex={-1}
        data-closing={closing || undefined}
        data-reader-settled={(settled && !closing) || undefined}
        className="reader flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card outline-none"
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return
          if (closing) close()
          else setSettled(true)
        }}
      >
        <header className="flex shrink-0 items-center gap-2 py-2.5 pr-3 pl-8">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13.5px] font-medium text-muted">
            <History size={15} className="shrink-0" />
            News history
            {count > 0 && <span className="font-normal">· {count}</span>}
          </span>
          <button
            className="pill shrink-0"
            title="Delete every story kept on this computer"
            disabled={count === 0}
            onClick={() => void clear()}
          >
            <Trash2 size={15} className="shrink-0" />
            Clear history
          </button>
          <button
            className={iconButton}
            aria-label="Close the news history"
            title="Close (Esc)"
            onClick={() => setClosing(true)}
          >
            <X size={18} />
          </button>
        </header>

        <div className="reader-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[68ch] px-8 pt-2 pb-14">
            {stories && count === 0 && (
              <p className="py-3 text-[15px] text-muted">
                No stories yet. Each story you open is kept here, and opens from this computer the
                next time.
              </p>
            )}
            <ul className="flex flex-col gap-1.5">
              {stories?.map((s) => (
                <li
                  key={s.url}
                  className="group flex items-center rounded-[var(--radius-tile)] bg-tile hover:bg-bubble"
                >
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-2 pl-3.5 text-left"
                    title="Read the story"
                    onClick={() =>
                      openArticle({
                        id: s.url,
                        title: s.title,
                        url: s.url,
                        at: s.at ?? 0,
                        source: s.source
                      })
                    }
                  >
                    <Newspaper size={17} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] leading-snug">{s.title}</span>
                      <span className="block truncate text-[13px] text-muted">
                        {[
                          s.source,
                          `${s.minutes} min read`,
                          `Opened ${ago(s.openedAt).toLowerCase()}`
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </button>
                  {/* Shown on hover, and when reached with the keyboard. */}
                  <button
                    className={`${iconButton} mr-2 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
                    aria-label={`Delete “${s.title}” from the news history`}
                    title="Delete from history"
                    onClick={() => void remove(s.url)}
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function NewsHistoryPanel(): React.JSX.Element | null {
  const open = useApp((s) => s.newsHistoryOpen)
  // Mounted only while open, so each opening reads the list afresh.
  return open ? <Panel /> : null
}
