import { ThumbsDown, ThumbsUp } from 'lucide-react'
import type { NewsItem } from '../../../shared/types'
import { useApp } from '../store'

// Thumbs up and down on a story. The vote counts for its publisher: the headlines then show
// more or less from it. Pressing the same thumb again takes the vote back.

export default function NewsVote(props: {
  item: NewsItem
  /** Stacked for the narrow headlines list, side by side elsewhere. */
  stacked?: boolean
  size?: number
}): React.JSX.Element | null {
  const { item, stacked, size = 14 } = props
  const vote = useApp((s) => s.settings?.newsVotes.stories[item.id]?.vote ?? 0)
  const setSettings = useApp((s) => s.setSettings)
  if (!item.source) return null
  const publisher = item.source

  const cast = (v: 1 | -1): void => {
    void window.api.news
      .vote(item.id, vote === v ? 0 : v)
      .then(setSettings)
      .catch((err) => console.error('Could not record the vote:', err))
  }

  const thumb = (v: 1 | -1): React.JSX.Element => {
    const on = vote === v
    const label = v === 1 ? `More from ${publisher}` : `Less from ${publisher}`
    return (
      <button
        className={`rounded-full p-1.5 hover:bg-line ${on ? (v === 1 ? 'text-accent' : 'text-bad') : 'text-muted hover:text-ink'}`}
        aria-label={label}
        aria-pressed={on}
        title={on ? `${label} (press again to take back)` : label}
        onClick={(e) => {
          e.stopPropagation()
          cast(v)
        }}
      >
        {v === 1 ? (
          <ThumbsUp size={size} fill={on ? 'currentColor' : 'none'} />
        ) : (
          <ThumbsDown size={size} fill={on ? 'currentColor' : 'none'} />
        )}
      </button>
    )
  }

  return (
    <span
      className={`flex shrink-0 ${stacked ? 'flex-col' : 'items-center'}`}
      role="group"
      aria-label={`Your vote on ${publisher}`}
    >
      {thumb(1)}
      {thumb(-1)}
    </span>
  )
}
