import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search
} from 'lucide-react'
import type {
  PodcastDownload,
  PodcastProgress,
  PodcastResult,
  PodcastShow,
  PodcastState,
  RadioState,
  RadioStation
} from '../../../shared/types'
import { episodeFacts, minutes, placeIn, shortDate, showIcon, usePodcasts } from './podcastStore'
import { StationIcon } from './skins/parts'
import { radio, useRadio } from './store'

// The Podcasts tab of the radio's list: the shows the user follows, one show's episodes, and
// the page that finds a show to follow. Picking an episode plays it in the radio's player.

const field =
  'no-drag h-9 rounded-full bg-tile px-3 text-[13.5px] text-ink outline-none focus-visible:outline-2'
const heading = 'px-2 text-[12.5px] font-semibold text-muted'
const small = 'pill py-1.5 text-[13px]'

type View = { at: 'shows' } | { at: 'show'; id: string } | { at: 'add' }

/** Electron prefixes the main process's message; the last sentence is ours. */
const reason = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).split('Error: ').pop() ?? ''

function Back(props: { onClick(): void }): React.JSX.Element {
  return (
    <button className={`${small} self-start pl-2`} onClick={props.onClick}>
      <ChevronLeft size={15} className="shrink-0" />
      Podcasts
    </button>
  )
}

const megabytes = (bytes: number): string =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`

/** Downloads an episode for listening offline, shows how far along it is, or removes it. */
function DownloadButton(props: {
  episode: RadioStation
  download: PodcastDownload | undefined
}): React.JSX.Element {
  const { episode: e, download: d } = props
  const button = 'grid shrink-0 place-items-center rounded-full p-2 hover:bg-tile'
  if (d?.done) {
    const label = `Downloaded (${megabytes(d.bytes)}). Remove the download`
    return (
      <button
        className={`${button} text-ok`}
        aria-label={`${e.name}: downloaded, ${megabytes(d.bytes)}. Remove the download`}
        title={label}
        onClick={() => {
          if (window.confirm(`Remove the download of ${e.name}?`)) {
            void window.api.podcasts.removeDownload(e.id)
          }
        }}
      >
        <ArrowDownToLine size={16} strokeWidth={2.6} />
      </button>
    )
  }
  if (d && !d.error) {
    const part = d.total > 0 ? `${Math.floor((d.bytes / d.total) * 100)}%` : megabytes(d.bytes)
    return (
      <button
        className={`${button} min-w-9 text-[11.5px] font-semibold text-ink tabular-nums`}
        aria-label={`Downloading ${e.name}, ${part}. Stop the download`}
        title={`Downloading, ${part}. Click to stop`}
        onClick={() => void window.api.podcasts.removeDownload(e.id)}
      >
        {part}
      </button>
    )
  }
  return (
    <button
      className={`${button} ${d?.error ? 'text-bad' : 'text-muted hover:text-ink'}`}
      aria-label={
        d?.error
          ? `Download of ${e.name} failed. Try again`
          : `Download ${e.name} to listen offline`
      }
      title={d?.error ? `${d.error} Click to try again` : 'Download to listen offline'}
      onClick={() => void window.api.podcasts.download(e.id).catch(() => {})}
    >
      <ArrowDownToLine size={16} />
    </button>
  )
}

function EpisodeRow(props: {
  episode: RadioStation
  progress: PodcastProgress | undefined
  download: PodcastDownload | undefined
  current: boolean
  sounding: boolean
  /** One of its show's new episodes. */
  fresh?: boolean
  /** Shown with its show's picture and name, where episodes of several shows are listed. */
  withShow?: boolean
  onPlay(): void
  /** Marks it played, or not begun. Left out, the row has no such button. */
  onPlayed?(played: boolean): void
}): React.JSX.Element {
  const { episode: e, progress } = props
  const played = progress?.played ?? false
  const length = progress?.duration || e.podcast?.duration || 0
  const gone = progress && !played && length > 0 ? placeIn(progress) : 0
  const live = props.current && props.sounding
  const facts = props.withShow
    ? [e.podcast?.show, gone > 0 ? `${minutes(length - gone)} left` : '']
        .filter(Boolean)
        .join(' · ')
    : episodeFacts(e, progress)
  return (
    <li
      className={`flex items-center gap-1 rounded-[14px] pr-1 ${props.current ? 'bg-tile' : 'hover:bg-tile/60'}`}
    >
      <button
        className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left"
        aria-current={props.current}
        title={live ? `Pause ${e.name}` : `Play ${e.name}`}
        onClick={props.onPlay}
      >
        {props.withShow && (
          <StationIcon station={e} className="size-9 rounded-[9px] bg-tile text-[15px]" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            {props.fresh && (
              <span className="shrink-0 rounded-full bg-ink px-2 py-px text-[11px] font-semibold text-surface">
                New
              </span>
            )}
            <span className={`truncate text-[14.5px] ${played ? 'text-muted' : 'font-medium'}`}>
              {e.name}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
            {played && (
              <>
                <Check size={13} className="shrink-0" aria-hidden />
                <span className="sr-only">Played.</span>
              </>
            )}
            <span className="truncate">{facts || 'Podcast episode'}</span>
          </span>
          {gone > 0 && (
            <span className="mt-1 block h-1 max-w-56 overflow-hidden rounded-full bg-line">
              <span
                className="block h-full rounded-full bg-fire"
                style={{ width: `${Math.min(100, (gone / length) * 100)}%` }}
              />
            </span>
          )}
        </span>
        <span
          className={`grid size-8 shrink-0 place-items-center rounded-full ${live ? 'bg-ink text-surface' : 'border border-line text-ink'}`}
          aria-hidden
        >
          {live ? <Pause size={14} /> : <Play size={14} className="translate-x-[1px]" />}
        </span>
      </button>
      <DownloadButton episode={e} download={props.download} />
      {props.onPlayed && (
        <button
          className={`shrink-0 rounded-full p-2 hover:bg-tile ${played ? 'text-ink' : 'text-muted hover:text-ink'}`}
          aria-pressed={played}
          aria-label={played ? `Mark ${e.name} as not played` : `Mark ${e.name} as played`}
          title={played ? 'Mark as not played' : 'Mark as played'}
          onClick={() => props.onPlayed!(!played)}
        >
          <CircleCheck size={16} />
        </button>
      )}
    </li>
  )
}

/** Plays an episode, or pauses and resumes it when it is the one already tuned in. */
function pick(state: RadioState, e: RadioStation, list: RadioStation[]): void {
  if (e.id === state.station?.id) return radio.toggle()
  // The list an episode is picked from is what Next and Previous then step through. Only so
  // many are kept, so a long list is cut to the stretch around the episode.
  const at = list.indexOf(e)
  radio.play(e, list.slice(Math.max(0, at - 20), at + 80))
}

function Shows(props: {
  state: RadioState
  pods: PodcastState
  sounding: boolean
  open(view: View): void
}): React.JSX.Element {
  const { pods, state } = props
  const resume = pods.resume.slice(0, 3)
  const downloaded = Object.values(pods.downloads)
    .filter((d) => d.done)
    .map((d) => d.episode)
  if (pods.shows.length === 0 && resume.length === 0 && downloaded.length === 0) {
    return (
      <div className="m-auto flex max-w-xs flex-col items-center gap-4 px-4 py-8 text-center">
        <p className="text-[14px] leading-snug text-muted">
          No podcasts yet. Find a show by name, or add one by the address of its feed.
        </p>
        <button className="pill pill-dark" onClick={() => props.open({ at: 'add' })}>
          <Plus size={16} className="shrink-0" />
          Add a podcast
        </button>
      </div>
    )
  }
  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
      {resume.length > 0 && (
        <>
          <h3 className={heading}>Continue listening</h3>
          <ul className="mb-3 flex flex-col gap-0.5">
            {resume.map((e) => (
              <EpisodeRow
                key={e.id}
                episode={e}
                progress={pods.progress[e.id]}
                download={pods.downloads[e.id]}
                current={e.id === state.station?.id}
                sounding={props.sounding}
                withShow
                onPlay={() => pick(state, e, pods.resume)}
              />
            ))}
          </ul>
        </>
      )}
      {downloaded.length > 0 && (
        <>
          <h3 className={heading}>
            Downloaded ·{' '}
            {megabytes(
              Object.values(pods.downloads).reduce((sum, d) => sum + (d.done ? d.bytes : 0), 0)
            )}
          </h3>
          <ul className="mb-3 flex flex-col gap-0.5">
            {downloaded.map((e) => (
              <EpisodeRow
                key={e.id}
                episode={e}
                progress={pods.progress[e.id]}
                download={pods.downloads[e.id]}
                current={e.id === state.station?.id}
                sounding={props.sounding}
                withShow
                onPlay={() => pick(state, e, downloaded)}
              />
            ))}
          </ul>
        </>
      )}
      <div className="flex items-center gap-2 pr-1">
        <h3 className={`${heading} flex-1`}>Your shows</h3>
        <button className={small} onClick={() => props.open({ at: 'add' })}>
          <Plus size={15} className="shrink-0" />
          Add a podcast
        </button>
      </div>
      {pods.shows.length === 0 ? (
        <p className="px-2 py-3 text-[13.5px] text-muted">You follow no shows yet.</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {pods.shows.map((show) => (
            <li key={show.id}>
              <button
                className="flex w-full min-w-0 items-center gap-3 rounded-[14px] px-2 py-1.5 text-left hover:bg-tile/60"
                title={`Open ${show.name}`}
                onClick={() => props.open({ at: 'show', id: show.id })}
              >
                <StationIcon
                  station={showIcon(show)}
                  className="size-9 rounded-[9px] bg-tile text-[15px]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-medium">{show.name}</span>
                  <span className="block truncate text-[12.5px] text-muted">
                    {[show.author, show.latest ? `latest ${shortDate(show.latest)}` : '']
                      .filter(Boolean)
                      .join(' · ') || 'Podcast'}
                  </span>
                </span>
                {show.fresh.length > 0 && (
                  <span className="shrink-0 rounded-full bg-ink px-2 py-0.5 text-[11.5px] font-semibold text-surface tabular-nums">
                    {show.fresh.length} new
                  </span>
                )}
                <ChevronRight size={16} className="shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Show(props: {
  state: RadioState
  pods: PodcastState
  show: PodcastShow
  sounding: boolean
  back(): void
}): React.JSX.Element {
  const { show, pods, state } = props
  const [episodes, setEpisodes] = useState<RadioStation[] | null>(null)
  const [error, setError] = useState('')
  const [oldestFirst, setOldestFirst] = useState(false)
  const [reading, setReading] = useState(false)

  // Asked for again whenever the feed has been read, which may have brought new episodes.
  useEffect(() => {
    let live = true
    window.api.podcasts
      .episodes(show.id)
      .then((list) => {
        if (!live) return
        setEpisodes(list)
        setError('')
      })
      .catch((err: unknown) => live && setError(reason(err)))
    return () => {
      live = false
    }
  }, [show.id, show.updatedAt])

  const list = useMemo(
    () => (episodes && oldestFirst ? [...episodes].reverse() : episodes),
    [episodes, oldestFirst]
  )
  const fresh = useMemo(() => new Set(show.fresh), [show.fresh])

  const readAgain = (): void => {
    setReading(true)
    void window.api.podcasts
      .refresh(show.id)
      .catch(() => {})
      .finally(() => setReading(false))
  }
  const unfollow = (): void => {
    if (
      !window.confirm(
        `Stop following ${show.name}? Your place in its episodes is forgotten and its downloads are removed.`
      )
    ) {
      return
    }
    void window.api.podcasts.unfollow(show.id)
    props.back()
  }
  const allPlayed = (): void => {
    if (window.confirm(`Mark every episode of ${show.name} as played?`)) {
      void window.api.podcasts.playedAll(show.id)
    }
  }

  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
      <Back onClick={props.back} />
      <div className="flex items-start gap-3 px-1">
        <StationIcon
          station={showIcon(show)}
          className="size-20 rounded-[18px] bg-tile text-[30px] shadow-card"
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-[19px] leading-tight font-semibold">{show.name}</h3>
          <p className="mt-0.5 truncate text-[13px] text-muted">
            {[show.author, show.count ? `${show.count.toLocaleString()} episodes` : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
          {show.description && (
            <p className="mt-1 line-clamp-2 text-[13.5px] leading-snug" title={show.description}>
              {show.description}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-1">
        <button
          className={`${small} pill-dark`}
          aria-pressed
          title="Stop following this show"
          onClick={unfollow}
        >
          <Check size={15} className="shrink-0" />
          Following
        </button>
        <button
          className={small}
          title="Change the order of the episodes"
          onClick={() => setOldestFirst(!oldestFirst)}
        >
          {oldestFirst ? 'Oldest first' : 'Newest first'}
        </button>
        <button className={small} onClick={allPlayed}>
          Mark all played
        </button>
        <button
          className="ml-auto rounded-full p-2 text-muted hover:bg-tile hover:text-ink"
          aria-label="Look for new episodes"
          title="Look for new episodes"
          disabled={reading}
          onClick={readAgain}
        >
          <RefreshCw size={15} className={reading ? 'animate-spin' : ''} />
        </button>
      </div>
      {show.error && (
        <p className="px-2 text-[13px] text-bad" role="status">
          The feed could not be read just now: {show.error}
        </p>
      )}
      {error && !list ? (
        <p className="m-auto max-w-xs px-4 py-8 text-center text-[14px] leading-snug text-muted">
          {error}{' '}
          <button className="font-medium text-accent hover:underline" onClick={readAgain}>
            Try again
          </button>
        </p>
      ) : !list ? (
        <p className="m-auto px-4 py-8 text-center text-[14px] text-muted">Reading the feed…</p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {list.map((e) => (
            <EpisodeRow
              key={e.id}
              episode={e}
              progress={pods.progress[e.id]}
              download={pods.downloads[e.id]}
              current={e.id === state.station?.id}
              sounding={props.sounding}
              fresh={fresh.has(e.id)}
              onPlay={() => pick(state, e, list)}
              onPlayed={(played) => void window.api.podcasts.setPlayed([e.id], played)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function Add(props: { pods: PodcastState; open(view: View): void }): React.JSX.Element {
  const [term, setTerm] = useState('')
  const [found, setFound] = useState<{ term: string; list?: PodcastResult[]; error?: string }>({
    term: ''
  })
  const [attempt, setAttempt] = useState(0)
  const [feed, setFeed] = useState('')
  /** The show being followed right now: its id, or `feed` for the typed address. */
  const [adding, setAdding] = useState('')
  const [problem, setProblem] = useState('')
  const following = useMemo(() => new Set(props.pods.shows.map((s) => s.id)), [props.pods.shows])
  const words = term.trim()

  useEffect(() => {
    if (!words) return
    let live = true
    // Typing waits for a pause before asking.
    const timer = setTimeout(() => {
      window.api.podcasts
        .search(words)
        .then((list) => live && setFound({ term: words, list }))
        .catch((err: unknown) => live && setFound({ term: words, error: reason(err) }))
    }, 350)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [words, attempt])

  const follow = (
    key: string,
    show: { feed: string; name?: string; author?: string; image?: string }
  ): void => {
    setAdding(key)
    setProblem('')
    window.api.podcasts
      .follow(show)
      .then((followed) => {
        if (key !== 'feed') return
        setFeed('')
        props.open({ at: 'show', id: followed.id })
      })
      .catch((err: unknown) => setProblem(reason(err)))
      .finally(() => setAdding(''))
  }

  const current = found.term === words
  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
      <Back onClick={() => props.open({ at: 'shows' })} />
      <h3 className="px-2 text-[19px] font-semibold">Add a podcast</h3>
      <label className={`${field} mx-1 flex shrink-0 items-center gap-2`}>
        <Search size={15} className="shrink-0 text-muted" />
        <input
          className="selectable min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          type="search"
          placeholder="Search podcasts by name"
          aria-label="Search podcasts by name"
          value={term}
          autoFocus
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      {!words ? (
        <p className="m-auto max-w-xs px-4 py-6 text-center text-[14px] leading-snug text-muted">
          Type a show&rsquo;s name to look for it.
        </p>
      ) : !current ? (
        <p className="m-auto px-4 py-6 text-center text-[14px] text-muted">Looking…</p>
      ) : found.error ? (
        <p className="m-auto max-w-xs px-4 py-6 text-center text-[14px] leading-snug text-muted">
          {found.error}{' '}
          <button
            className="font-medium text-accent hover:underline"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Try again
          </button>
        </p>
      ) : found.list!.length === 0 ? (
        <p className="m-auto max-w-xs px-4 py-6 text-center text-[14px] leading-snug text-muted">
          No shows match. Try fewer words, or add the show by its feed address below.
        </p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {found.list!.map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-[14px] px-2 py-1.5">
              <StationIcon
                station={showIcon(r)}
                className="size-9 rounded-[9px] bg-tile text-[15px]"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-medium">{r.name}</span>
                <span className="block truncate text-[12.5px] text-muted">
                  {[r.author, r.count ? `${r.count.toLocaleString()} episodes` : '']
                    .filter(Boolean)
                    .join(' · ') || 'Podcast'}
                </span>
              </span>
              {following.has(r.id) ? (
                <button
                  className={`${small} pill-dark shrink-0`}
                  title={`Open ${r.name}`}
                  onClick={() => props.open({ at: 'show', id: r.id })}
                >
                  <Check size={15} className="shrink-0" />
                  Following
                </button>
              ) : (
                <button
                  className={`${small} shrink-0`}
                  disabled={adding !== ''}
                  onClick={() => follow(r.id, r)}
                >
                  {adding === r.id ? 'Following…' : 'Follow'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex shrink-0 flex-col gap-2 border-t border-line px-1 pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (feed.trim()) follow('feed', { feed: feed.trim() })
        }}
      >
        <label htmlFor="podcast-feed" className="px-1 text-[13.5px] font-medium">
          Or paste the show&rsquo;s feed address
        </label>
        <div className="flex gap-2">
          <input
            id="podcast-feed"
            className={`${field} selectable min-w-0 flex-1 placeholder:text-muted`}
            type="url"
            placeholder="https://example.com/feed.xml"
            value={feed}
            onChange={(e) => setFeed(e.target.value)}
          />
          <button className={`${small} pill-dark`} disabled={!feed.trim() || adding !== ''}>
            {adding === 'feed' ? 'Adding…' : 'Add'}
          </button>
        </div>
        {problem && (
          <p className="px-1 text-[13px] text-bad" role="alert">
            {problem}
          </p>
        )}
        <p className="px-1 text-[12px] text-muted">
          Search results come from Apple&rsquo;s podcast directory.
        </p>
      </form>
    </div>
  )
}

export default function Podcasts({ state }: { state: RadioState }): React.JSX.Element {
  const pods = usePodcasts((s) => s.state)
  const sounding = useRadio((s) => s.status === 'playing' || s.status === 'loading')
  const [view, setView] = useState<View>({ at: 'shows' })
  if (!pods) {
    return <p className="m-auto px-4 py-8 text-center text-[14px] text-muted">Loading…</p>
  }
  const show = view.at === 'show' ? pods.shows.find((s) => s.id === view.id) : undefined
  if (show) {
    return (
      <Show
        // A different show starts with its own list, not the last one's.
        key={show.id}
        state={state}
        pods={pods}
        show={show}
        sounding={sounding}
        back={() => setView({ at: 'shows' })}
      />
    )
  }
  if (view.at === 'add') return <Add pods={pods} open={setView} />
  return <Shows state={state} pods={pods} sounding={sounding} open={setView} />
}
