import { Star } from 'lucide-react'
import type { NewsItem } from '../../../shared/types'
import { pageAddress, useApp } from '../store'

// The star on a news story: saves it to the bookmarks, or takes it out again.

export default function BookmarkButton(props: {
  item: NewsItem
  size?: number
  className?: string
}): React.JSX.Element {
  const { item, size = 16 } = props
  const url = pageAddress(item.url)
  const saved = useApp((s) => s.bookmarks.some((b) => b.url === url))
  const label = saved ? 'Remove from bookmarks' : 'Bookmark this story'

  const toggle = (): void => {
    const change = saved
      ? window.api.bookmarks.removeUrl(url)
      : window.api.bookmarks.add({
          title: item.title,
          url: item.url,
          // A saved story reopened from the bookmarks carries its publisher as its feed.
          source: item.source ?? (item.at ? undefined : item.feed),
          story: true
        })
    void change.catch((err) => console.error('Could not change the bookmark:', err))
  }

  return (
    <button
      className={
        props.className ??
        `rounded-full p-1.5 hover:bg-line ${saved ? 'text-fire' : 'text-muted hover:text-ink'}`
      }
      aria-label={label}
      aria-pressed={saved}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        toggle()
      }}
    >
      <Star size={size} fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}
