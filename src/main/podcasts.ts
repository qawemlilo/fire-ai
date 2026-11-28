import { app, nativeImage, net } from 'electron'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { join } from 'path'
import { createHash } from 'crypto'
import { once } from 'events'
import { Readable } from 'stream'
import type {
  PodcastDownload,
  PodcastProgress,
  PodcastResult,
  PodcastShow,
  PodcastState,
  RadioStation
} from '../shared/types'

// Podcasts in the radio's player. The user follows shows, found through Apple's podcast
// directory (the iTunes Search API, which needs no account or key) or named by the address of
// their feed. A show's episodes are read from its feed, and an episode plays as a
// `RadioStation` with `podcast` set, so the player, its skins and its placements serve both.
//
// What is remembered lives in <userData>/podcasts.json: the shows, how far the user is through
// each episode they started, and the episodes left unfinished. Each show's list of episodes, as
// last read, is kept apart in <userData>/podcast-episodes.json, since it is large and changes
// only when a feed is read. Episodes downloaded for listening offline are files in
// <userData>/podcast-downloads/, one each, named by the episode's id.

const AGENT = `FireAI/${app.getVersion()}`
const SEARCH = 'https://itunes.apple.com/search?media=podcast&entity=podcast&limit=25&term='
const MAX_SHOWS = 100
/** The newest episodes of a show that are kept. */
const MAX_EPISODES = 300
const MAX_RESUME = 12
const MAX_PROGRESS = 1000
const MAX_FRESH = 100
/** The most of a feed that is read; the newest episodes come first in it. */
const MAX_FEED_BYTES = 12 * 1024 * 1024
/** A show opened in the window is read again if its list is older than this. */
const STALE_OPENED_MS = 30 * 60_000
/** Every show is read again, in the background, when its list is older than this. */
const STALE_MS = 3 * 60 * 60_000
/** An episode this close to its end, in seconds, counts as played. */
const END_SECONDS = 15
/** No single episode larger than this is downloaded. */
const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024

const file = (): string => join(app.getPath('userData'), 'podcasts.json')
const episodesFile = (): string => join(app.getPath('userData'), 'podcast-episodes.json')

const isWeb = (url: unknown): url is string =>
  typeof url === 'string' && url.length < 2000 && /^https?:\/\//i.test(url)
const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''
const hash = (value: string, length: number): string =>
  createHash('sha1').update(value).digest('hex').slice(0, length)

/** A show's id, made from its feed's address, so the same show is the same wherever it is found. */
const showId = (feed: string): string => `show-${hash(feed.trim(), 16)}`

// What is remembered

let state: PodcastState | null = null
let shelves: Record<string, RadioStation[]> | null = null
/** Every kept episode by its id, built when first asked for and after any feed is read. */
let index: Map<string, RadioStation> | null = null
let changed: (state: PodcastState) => void = () => {}

/** Called with the state after every change, to tell the windows. */
export function onPodcastsChanged(listener: (state: PodcastState) => void): void {
  changed = listener
}

function readJson(path: string): unknown {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    console.error(`Could not read ${path}; starting fresh.`, err)
    return null
  }
}

function cleanEpisode(input: unknown): RadioStation | null {
  const e = input as Partial<RadioStation> | null
  if (!e || typeof e.id !== 'string' || !/^[\w-]{1,64}$/.test(e.id)) return null
  if (typeof e.name !== 'string' || !isWeb(e.url) || !e.podcast) return null
  const p = e.podcast
  if (typeof p.showId !== 'string' || !/^[\w-]{1,64}$/.test(p.showId)) return null
  return {
    id: e.id,
    name: text(e.name, 200) || 'Untitled episode',
    country: '',
    countryCode: '',
    tags: [],
    url: e.url,
    favicon: isWeb(e.favicon) ? e.favicon : undefined,
    podcast: {
      showId: p.showId,
      show: text(p.show, 120),
      published: typeof p.published === 'number' && p.published > 0 ? p.published : undefined,
      duration: typeof p.duration === 'number' && p.duration > 0 ? p.duration : undefined
    }
  }
}

const cleanEpisodes = (input: unknown, max: number): RadioStation[] =>
  Array.isArray(input)
    ? input
        .map(cleanEpisode)
        .filter((e): e is RadioStation => e !== null)
        .slice(0, max)
    : []

function cleanShow(input: unknown): PodcastShow | null {
  const s = input as Partial<PodcastShow> | null
  if (!s || !isWeb(s.feed)) return null
  return {
    id: showId(s.feed),
    name: text(s.name, 120) || 'Untitled show',
    author: text(s.author, 120),
    feed: s.feed,
    image: isWeb(s.image) ? s.image : undefined,
    description: text(s.description, 600),
    count: typeof s.count === 'number' && s.count > 0 ? Math.round(s.count) : 0,
    latest: typeof s.latest === 'number' ? s.latest : null,
    fresh: Array.isArray(s.fresh)
      ? s.fresh.filter((id): id is string => typeof id === 'string').slice(0, MAX_FRESH)
      : [],
    updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : null,
    error: text(s.error, 200) || undefined
  }
}

export function podcastState(): PodcastState {
  if (state) return state
  const saved = (readJson(file()) ?? {}) as Partial<PodcastState>
  const progress: Record<string, PodcastProgress> = {}
  for (const [id, value] of Object.entries(saved.progress ?? {})) {
    const p = value as Partial<PodcastProgress> | null
    if (!p || !/^[\w-]{1,64}$/.test(id) || typeof p.position !== 'number') continue
    progress[id] = {
      position: Math.max(0, p.position),
      duration: typeof p.duration === 'number' && p.duration > 0 ? p.duration : 0,
      played: p.played === true,
      at: typeof p.at === 'number' ? p.at : 0
    }
  }
  state = {
    shows: (Array.isArray(saved.shows) ? saved.shows : [])
      .map(cleanShow)
      .filter((s): s is PodcastShow => s !== null)
      .slice(0, MAX_SHOWS),
    resume: cleanEpisodes(saved.resume, MAX_RESUME),
    progress,
    downloads: keptDownloads(saved.downloads)
  }
  return state
}

/** The downloads that were finished and whose files are still there. Unfinished files are cleared. */
function keptDownloads(input: unknown): Record<string, PodcastDownload> {
  const out: Record<string, PodcastDownload> = {}
  for (const value of Object.values((input ?? {}) as Record<string, unknown>)) {
    const d = value as Partial<PodcastDownload> | null
    const e = cleanEpisode(d?.episode)
    if (!d || !e || d.done !== true || !existsSync(downloadPath(e.id))) continue
    const bytes = statSync(downloadPath(e.id)).size
    out[e.id] = { episode: e, bytes, total: bytes, done: true, type: text(d.type, 60) || undefined }
  }
  try {
    for (const name of readdirSync(downloadsFolder())) {
      if (name.endsWith('.part')) rmSync(join(downloadsFolder(), name), { force: true })
    }
  } catch {
    // No downloads folder yet.
  }
  return out
}

function change(patch: Partial<PodcastState>): void {
  state = { ...podcastState(), ...patch }
  try {
    // Only finished downloads are remembered; one under way starts again if asked for again.
    const done = Object.fromEntries(Object.entries(state.downloads).filter(([, d]) => d.done))
    writeFileSync(file(), JSON.stringify({ ...state, downloads: done }))
  } catch (err) {
    console.error('Could not save the podcasts file.', err)
  }
  changed(state)
}

function episodeShelves(): Record<string, RadioStation[]> {
  if (shelves) return shelves
  shelves = {}
  const saved = readJson(episodesFile())
  if (saved && typeof saved === 'object') {
    for (const [id, list] of Object.entries(saved)) {
      shelves[id] = cleanEpisodes(list, MAX_EPISODES)
    }
  }
  return shelves
}

function saveShelves(): void {
  index = null
  try {
    writeFileSync(episodesFile(), JSON.stringify(episodeShelves()))
  } catch (err) {
    console.error('Could not save the podcast episodes file.', err)
  }
}

function episode(id: string): RadioStation | undefined {
  if (!index) {
    index = new Map()
    for (const list of Object.values(episodeShelves())) for (const e of list) index.set(e.id, e)
  }
  const s = podcastState()
  return index.get(id) ?? s.resume.find((e) => e.id === id) ?? s.downloads[id]?.episode
}

/** Shows from searches this session, so their pictures can be fetched by id. */
const found = new Map<string, PodcastResult>()

/**
 * What the `radio:` scheme may fetch for this id: an episode's sound and picture, or the picture
 * of a show that is followed or was found by a search.
 */
export function podcastStation(id: string): RadioStation | undefined {
  if (!id.startsWith('show-')) return episode(id)
  const show = podcastState().shows.find((s) => s.id === id) ?? found.get(id)
  if (!show) return undefined
  return {
    id,
    name: show.name,
    country: '',
    countryCode: '',
    tags: [],
    url: show.feed,
    favicon: show.image
  }
}

// Reading a feed

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
}
const entities = (s: string): string =>
  s
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) =>
      String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff))
    )
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_m, name) => ENTITIES[name])

/** The words in a piece of a feed: without CDATA wrapping, markup or doubled-up spaces. */
const plain = (s: string): string =>
  entities(entities(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()

const escaped = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** What is inside the first `<name>` in the block. */
function tag(block: string, name: string): string {
  const m = new RegExp(`<${escaped(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped(name)}>`, 'i').exec(
    block
  )
  return m ? m[1] : ''
}

function attr(opening: string, name: string): string {
  const m = new RegExp(`\\s${escaped(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(opening)
  return m ? entities(m[1] ?? m[2] ?? '').trim() : ''
}

/** "1:02:03", "62:03" or "3723" as seconds. */
function seconds(value: string): number | undefined {
  const parts = value.trim().split(':').map(Number)
  if (parts.length === 0 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return undefined
  }
  const total = parts.reduce((sum, n) => sum * 60 + n, 0)
  return total > 0 ? Math.round(total) : undefined
}

async function fetchFeed(url: string): Promise<string> {
  let res: Response
  try {
    res = await net.fetch(url, {
      signal: AbortSignal.timeout(30_000),
      headers: {
        'User-Agent': AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml, */*'
      }
    })
  } catch {
    throw new Error('The address did not answer.')
  }
  if (!res.ok || !res.body) throw new Error('The address did not answer.')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let xml = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      xml += decoder.decode(value, { stream: true })
      if (size >= MAX_FEED_BYTES) {
        void reader.cancel().catch(() => {})
        break
      }
    }
  } catch {
    // A feed cut short is still read as far as it came.
  }
  return xml + decoder.decode()
}

interface Feed {
  name: string
  author: string
  image?: string
  description: string
  count: number
  episodes: RadioStation[]
}

function parseFeed(xml: string, id: string, fallbackName: string): Feed {
  const firstItem = xml.search(/<item[\s>]/i)
  const head = firstItem < 0 ? xml : xml.slice(0, firstItem)
  const name = plain(tag(head, 'title')).slice(0, 120) || fallbackName || 'Untitled show'
  const picture =
    attr(/<itunes:image\b[^>]*>/i.exec(head)?.[0] ?? '', 'href') ||
    plain(tag(tag(head, 'image'), 'url'))

  const episodes: RadioStation[] = []
  const ids = new Set<string>()
  let count = 0
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    count++
    if (episodes.length >= MAX_EPISODES) continue
    const item = m[0]
    const url = attr(/<enclosure\b[^>]*>/i.exec(item)?.[0] ?? '', 'url')
    if (!isWeb(url)) continue
    const episodeId = `ep-${hash(`${id}\n${plain(tag(item, 'guid')) || url}`, 24)}`
    if (ids.has(episodeId)) continue
    ids.add(episodeId)
    const published = Date.parse(plain(tag(item, 'pubDate')))
    episodes.push({
      id: episodeId,
      name: plain(tag(item, 'title')).slice(0, 200) || 'Untitled episode',
      country: '',
      countryCode: '',
      tags: [],
      url,
      podcast: {
        showId: id,
        show: name,
        published: Number.isFinite(published) && published > 0 ? published : undefined,
        duration: seconds(plain(tag(item, 'itunes:duration')))
      }
    })
  }
  // Newest first, which is how nearly every feed is written already.
  if (episodes.every((e) => e.podcast?.published)) {
    episodes.sort((a, b) => b.podcast!.published! - a.podcast!.published!)
  }
  return {
    name,
    author: plain(tag(head, 'itunes:author')).slice(0, 120),
    image: isWeb(picture) ? picture : undefined,
    description: plain(tag(head, 'description') || tag(head, 'itunes:summary')).slice(0, 600),
    count,
    episodes
  }
}

// Shows

/**
 * Reads a show's feed and keeps what it gave. Episodes that were not there the last time are
 * the show's new ones. Rejects, with the reason, if the feed cannot be read or has no episodes.
 */
async function readShow(show: PodcastShow, first: boolean): Promise<PodcastShow> {
  const feed = parseFeed(await fetchFeed(show.feed), show.id, show.name)
  if (feed.episodes.length === 0) throw new Error('No episodes were found at that address.')
  const picture = show.image ?? feed.image
  const episodes = feed.episodes.map((e) => ({ ...e, favicon: picture }))
  const before = new Set((episodeShelves()[show.id] ?? []).map((e) => e.id))
  const { progress } = podcastState()
  const kept = new Set(episodes.map((e) => e.id))
  const arrived = first
    ? []
    : episodes.filter((e) => !before.has(e.id) && !progress[e.id]).map((e) => e.id)
  episodeShelves()[show.id] = episodes
  saveShelves()
  return {
    ...show,
    name: feed.name,
    author: feed.author || show.author,
    image: picture,
    description: feed.description,
    count: Math.max(feed.count, episodes.length),
    latest: episodes[0].podcast?.published ?? null,
    fresh: [...arrived, ...show.fresh.filter((id) => kept.has(id) && !arrived.includes(id))].slice(
      0,
      MAX_FRESH
    ),
    updatedAt: Date.now(),
    error: undefined
  }
}

const sentence = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).slice(0, 200)

/** Shows whose feed is being read right now, so one is never read twice at once. */
const reading = new Map<string, Promise<PodcastShow>>()

/** Reads a followed show's feed again. A failure is kept in the show's `error`. */
export function refreshPodcast(id: unknown): Promise<PodcastShow> {
  const show = podcastState().shows.find((s) => s.id === id)
  if (!show) return Promise.reject(new Error('That show is not followed.'))
  const busy = reading.get(show.id)
  if (busy) return busy
  const job = readShow(show, false)
    .catch((err: unknown): PodcastShow => ({
      ...show,
      updatedAt: Date.now(),
      error: sentence(err)
    }))
    .then((next) => {
      reading.delete(show.id)
      // Unfollowed while its feed was being read: it stays gone.
      const { shows } = podcastState()
      if (!shows.some((s) => s.id === show.id)) return next
      // Episodes may have been started meanwhile; those are no longer new.
      const now = podcastState().progress
      const settled = { ...next, fresh: next.fresh.filter((e) => !now[e]) }
      change({ shows: shows.map((s) => (s.id === show.id ? settled : s)) })
      return settled
    })
  reading.set(show.id, job)
  return job
}

export async function followPodcast(input: unknown): Promise<PodcastShow> {
  const details = (input ?? {}) as {
    feed?: unknown
    name?: unknown
    author?: unknown
    image?: unknown
  }
  const feed = text(details.feed, 2000)
  if (!isWeb(feed)) throw new Error('A feed address starts with http:// or https://.')
  const id = showId(feed)
  const already = podcastState().shows.find((s) => s.id === id)
  if (already) return already
  if (podcastState().shows.length >= MAX_SHOWS) {
    throw new Error(`No more than ${MAX_SHOWS} shows can be followed.`)
  }
  const show = await readShow(
    {
      id,
      name: text(details.name, 120),
      author: text(details.author, 120),
      feed,
      image: isWeb(details.image) ? details.image : undefined,
      description: '',
      count: 0,
      latest: null,
      fresh: [],
      updatedAt: null
    },
    true
  )
  const { shows } = podcastState()
  if (!shows.some((s) => s.id === id)) change({ shows: [show, ...shows] })
  return show
}

export function unfollowPodcast(id: unknown): boolean {
  const s = podcastState()
  if (!s.shows.some((show) => show.id === id)) return false
  const gone = episodeShelves()[id as string] ?? []
  const progress = { ...s.progress }
  for (const e of gone) delete progress[e.id]
  delete episodeShelves()[id as string]
  saveShelves()
  // Its downloads go with it.
  for (const d of Object.values(s.downloads)) {
    if (d.episode.podcast?.showId === id) removeDownload(d.episode.id)
  }
  change({
    shows: s.shows.filter((show) => show.id !== id),
    resume: s.resume.filter((e) => e.podcast?.showId !== id),
    progress
  })
  return true
}

/**
 * A followed show's episodes, newest first, as last read. A list that has grown old is read
 * again in the background; the show's `updatedAt` changes when that is done.
 */
export async function podcastEpisodes(id: unknown): Promise<RadioStation[]> {
  const show = podcastState().shows.find((s) => s.id === id)
  if (!show) return []
  const kept = episodeShelves()[show.id]
  if (!kept) {
    const read = await refreshPodcast(show.id)
    if (read.error) throw new Error(read.error)
    return episodeShelves()[show.id] ?? []
  }
  if ((show.updatedAt ?? 0) < Date.now() - STALE_OPENED_MS) {
    void refreshPodcast(show.id).catch(() => {})
  }
  return kept
}

/** Reads every show whose list has grown old, one after another. */
async function refreshOld(): Promise<void> {
  for (const show of podcastState().shows) {
    if ((show.updatedAt ?? 0) < Date.now() - STALE_MS) {
      await refreshPodcast(show.id).catch(() => {})
    }
  }
}

/** Once the app is up: looks for new episodes shortly after, and every hour from then on. */
export function watchPodcasts(): void {
  setTimeout(() => void refreshOld(), 30_000)
  setInterval(() => void refreshOld(), 60 * 60_000)
}

// Finding shows

interface DirectoryShow {
  collectionName?: unknown
  artistName?: unknown
  feedUrl?: unknown
  artworkUrl600?: unknown
  artworkUrl100?: unknown
  trackCount?: unknown
}

export async function searchPodcasts(term: unknown): Promise<PodcastResult[]> {
  const words = text(term, 120)
  if (!words) return []
  let results: DirectoryShow[]
  try {
    const res = await net.fetch(SEARCH + encodeURIComponent(words), {
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': AGENT }
    })
    if (!res.ok) throw new Error(String(res.status))
    results = ((await res.json()) as { results?: DirectoryShow[] }).results ?? []
  } catch {
    throw new Error("Apple's podcast directory did not answer.")
  }
  if (found.size > 400) found.clear()
  const out: PodcastResult[] = []
  for (const r of results) {
    if (!isWeb(r.feedUrl) || typeof r.collectionName !== 'string') continue
    const picture = isWeb(r.artworkUrl600) ? r.artworkUrl600 : r.artworkUrl100
    const result: PodcastResult = {
      id: showId(r.feedUrl),
      name: text(r.collectionName, 120) || 'Untitled show',
      author: text(r.artistName, 120),
      feed: r.feedUrl,
      image: isWeb(picture) ? picture : undefined,
      count: typeof r.trackCount === 'number' && r.trackCount > 0 ? r.trackCount : undefined
    }
    if (out.some((o) => o.id === result.id)) continue
    found.set(result.id, result)
    out.push(result)
  }
  return out
}

// How far the user is through each episode

function trimmed(progress: Record<string, PodcastProgress>): Record<string, PodcastProgress> {
  const entries = Object.entries(progress)
  if (entries.length <= MAX_PROGRESS) return progress
  // The ones noted longest ago are let go.
  entries.sort((a, b) => b[1].at - a[1].at)
  return Object.fromEntries(entries.slice(0, MAX_PROGRESS))
}

const withoutFresh = (shows: PodcastShow[], ids: Set<string>): PodcastShow[] =>
  shows.map((show) =>
    show.fresh.some((id) => ids.has(id))
      ? { ...show, fresh: show.fresh.filter((id) => !ids.has(id)) }
      : show
  )

/** An episode was picked to play: it is no longer one of its show's new ones. */
export function episodeStarted(station: RadioStation): void {
  const s = podcastState()
  if (!s.shows.some((show) => show.fresh.includes(station.id))) return
  change({ shows: withoutFresh(s.shows, new Set([station.id])) })
}

/** Notes how far into an episode the user is. Within a few seconds of the end counts as played. */
export function saveProgress(id: unknown, position: unknown, duration: unknown): void {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return
  if (typeof position !== 'number' || !Number.isFinite(position) || position < 0) return
  const s = podcastState()
  const e = episode(id)
  const prior = s.progress[id]
  const length =
    typeof duration === 'number' && Number.isFinite(duration) && duration > 0
      ? duration
      : (prior?.duration ?? e?.podcast?.duration ?? 0)
  const finished = length > END_SECONDS * 2 && position >= length - END_SECONDS
  // A few seconds into an episode never begun before is not yet worth remembering.
  if (!prior && !finished && position < 10) return
  const played = finished || (prior?.played ?? false)
  const rest = s.resume.filter((r) => r.id !== id)
  change({
    progress: trimmed({
      ...s.progress,
      [id]: { position: finished ? 0 : position, duration: length, played, at: Date.now() }
    }),
    resume: played || !e ? rest : [e, ...rest].slice(0, MAX_RESUME),
    shows: withoutFresh(s.shows, new Set([id]))
  })
}

/** Marks episodes as played, or as not begun. */
export function setPlayed(input: unknown, played: unknown): void {
  if (!Array.isArray(input)) return
  const ids = new Set(
    input.filter((id): id is string => typeof id === 'string' && /^[\w-]{1,64}$/.test(id))
  )
  if (ids.size === 0) return
  const s = podcastState()
  const progress = { ...s.progress }
  for (const id of ids) {
    if (!played) delete progress[id]
    else {
      progress[id] = {
        position: 0,
        duration: progress[id]?.duration ?? episode(id)?.podcast?.duration ?? 0,
        played: true,
        at: Date.now()
      }
    }
  }
  change({
    progress: trimmed(progress),
    resume: s.resume.filter((r) => !ids.has(r.id)),
    shows: played ? withoutFresh(s.shows, ids) : s.shows
  })
}

/** Marks every kept episode of a show as played. */
export function playedAll(showIdGiven: unknown): void {
  if (typeof showIdGiven !== 'string') return
  setPlayed(
    (episodeShelves()[showIdGiven] ?? []).map((e) => e.id),
    true
  )
}

// Downloads, for listening offline

const downloadsFolder = (): string => join(app.getPath('userData'), 'podcast-downloads')
const downloadPath = (id: string): string => join(downloadsFolder(), `${id}.audio`)

/** Downloads under way, each with the means to stop it. */
const downloading = new Map<string, AbortController>()

/** Notes how a download stands. `remember` saves it too; progress is only told to the windows. */
function noteDownload(id: string, download: PodcastDownload | null, remember: boolean): void {
  const downloads = { ...podcastState().downloads }
  if (download) downloads[id] = download
  else delete downloads[id]
  if (remember) return change({ downloads })
  state = { ...podcastState(), downloads }
  changed(state)
}

/** Fetches an episode's sound into its file. Gives its size and kind; rejects with the reason. */
async function fetchEpisode(
  e: RadioStation,
  stop: AbortController
): Promise<{ bytes: number; type: string }> {
  mkdirSync(downloadsFolder(), { recursive: true })
  let res: Response
  try {
    res = await net.fetch(e.url, {
      signal: stop.signal,
      headers: { 'User-Agent': AGENT, 'Accept-Encoding': 'identity' }
    })
  } catch {
    throw new Error('The episode did not answer.')
  }
  if (!res.ok || !res.body) throw new Error('The episode did not answer.')
  const total = Number(res.headers.get('content-length')) || 0
  const type = soundType((res.headers.get('content-type') ?? '').toLowerCase(), e.url)
  if (total > MAX_DOWNLOAD_BYTES) throw new Error('The episode is too large to download.')
  const part = `${downloadPath(e.id)}.part`
  const out = createWriteStream(part)
  const reader = res.body.getReader()
  let bytes = 0
  let told = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_DOWNLOAD_BYTES) throw new Error('The episode is too large to download.')
      if (!out.write(value)) await once(out, 'drain')
      if (Date.now() - told > 500) {
        told = Date.now()
        noteDownload(e.id, { episode: e, bytes, total, done: false }, false)
      }
    }
  } catch (err) {
    void reader.cancel().catch(() => {})
    throw stop.signal.aborted || !(err instanceof Error) || !/too large/.test(err.message)
      ? new Error('The download was cut short.')
      : err
  } finally {
    await new Promise<void>((resolve) => out.end(() => resolve()))
  }
  if (bytes === 0 || (total > 0 && bytes < total)) throw new Error('The download was cut short.')
  renameSync(part, downloadPath(e.id))
  return { bytes, type }
}

/** Starts keeping an episode on this computer. How it is going shows in the state's `downloads`. */
export function downloadEpisode(id: unknown): void {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return
  const e = episode(id)
  if (!e) throw new Error('That episode is not known.')
  if (downloading.has(id) || podcastState().downloads[id]?.done) return
  const stop = new AbortController()
  downloading.set(id, stop)
  noteDownload(id, { episode: e, bytes: 0, total: 0, done: false }, false)
  fetchEpisode(e, stop)
    .then(({ bytes, type }) => {
      downloading.delete(id)
      noteDownload(id, { episode: e, bytes, total: bytes, done: true, type }, true)
    })
    .catch((err: unknown) => {
      downloading.delete(id)
      rmSync(`${downloadPath(id)}.part`, { force: true })
      // Stopped by the user: nothing is left of it. Failed: it says why, and can be tried again.
      noteDownload(
        id,
        stop.signal.aborted
          ? null
          : { episode: e, bytes: 0, total: 0, done: false, error: sentence(err) },
        false
      )
    })
}

/** Stops a download under way, or deletes one that is done. */
export function removeDownload(id: unknown): void {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return
  const under = downloading.get(id)
  // One under way clears itself up as it stops.
  if (under) return under.abort()
  rmSync(downloadPath(id), { force: true })
  if (podcastState().downloads[id]) noteDownload(id, null, true)
}

/** A downloaded episode's sound from its file: the part asked for, or all of it. */
function openDownload(
  station: RadioStation,
  download: PodcastDownload,
  request: Request
): Response | null {
  const path = downloadPath(station.id)
  let size: number
  try {
    size = statSync(path).size
  } catch {
    // The file was taken away behind the app's back: it plays from its host again.
    noteDownload(station.id, null, true)
    return null
  }
  const headers = new Headers({
    'content-type': download.type || soundType('', station.url),
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*'
  })
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
  let start = 0
  let end = size - 1
  if (asked && (asked[1] || asked[2])) {
    if (asked[1]) {
      start = Number(asked[1])
      if (asked[2]) end = Math.min(end, Number(asked[2]))
    } else start = Math.max(0, size - Number(asked[2]))
    if (start > end || start >= size) {
      headers.set('content-range', `bytes */${size}`)
      return new Response(null, { status: 416, headers })
    }
    headers.set('content-range', `bytes ${start}-${end}/${size}`)
  }
  headers.set('content-length', String(end - start + 1))
  const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>
  return new Response(body, { status: asked ? 206 : 200, headers })
}

// The radio: scheme, for episodes

const soundType = (given: string, url: string): string => {
  if (/^(audio|video)\//.test(given) || given === 'application/ogg') return given
  const path = url.split(/[?#]/)[0].toLowerCase()
  if (/\.(m4a|mp4|m4b)$/.test(path)) return 'audio/mp4'
  if (/\.(ogg|oga|opus)$/.test(path)) return 'audio/ogg'
  return 'audio/mpeg'
}

/**
 * An episode's sound. Unlike a station's, it has a length, so the part the player asks for
 * (`Range`) is asked of the episode's host and passed on with its place in the whole; that is
 * what lets the player wind to any moment.
 */
export async function openEpisode(station: RadioStation, request: Request): Promise<Response> {
  // A downloaded episode plays from its file, with or without the internet.
  const local = podcastState().downloads[station.id]
  if (local?.done) {
    const kept = openDownload(station, local, request)
    if (kept) return kept
  }
  const stop = new AbortController()
  const waiting = setTimeout(() => stop.abort(), 30_000)
  try {
    const range = request.headers.get('range')
    const res = await net.fetch(station.url, {
      signal: stop.signal,
      headers: {
        'User-Agent': AGENT,
        // As stored, so the lengths the host states are the lengths that arrive.
        'Accept-Encoding': 'identity',
        ...(range ? { Range: range } : {})
      }
    })
    clearTimeout(waiting)
    if (!res.ok || !res.body) {
      stop.abort()
      return new Response(null, { status: 502 })
    }
    const headers = new Headers({
      'content-type': soundType((res.headers.get('content-type') ?? '').toLowerCase(), station.url),
      'cache-control': 'no-store',
      // Lets the window measure the sound for its moving bars, not only play it.
      'access-control-allow-origin': '*'
    })
    for (const name of ['content-length', 'content-range']) {
      const value = res.headers.get(name)
      if (value) headers.set(name, value)
    }
    if (res.status === 206 || /bytes/i.test(res.headers.get('accept-ranges') ?? '')) {
      headers.set('accept-ranges', 'bytes')
    }
    const source = res.body.getReader()
    // Passed on by hand so that the window letting go of the sound ends the download.
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await source.read()
          if (done) controller.close()
          else controller.enqueue(value)
        } catch {
          controller.close()
        }
      },
      cancel() {
        stop.abort()
      }
    })
    return new Response(body, { status: res.status, headers })
  } catch {
    clearTimeout(waiting)
    return new Response(null, { status: 502 })
  }
}

/** Pictures already fetched this session, made small, by their address. */
const pictures = new Map<string, { type: string; bytes: Uint8Array<ArrayBuffer> }>()

/**
 * A show's picture. Feeds often name one several megabytes large, so a big picture is made
 * small before it is handed to the window.
 */
export async function podcastPicture(url: string | undefined): Promise<Response> {
  const answer = (p: { type: string; bytes: Uint8Array<ArrayBuffer> }): Response =>
    new Response(p.bytes, {
      headers: {
        'content-type': p.type,
        'cache-control': 'max-age=86400',
        // Lets the window redraw the picture as the one the system's Now Playing shows.
        'access-control-allow-origin': '*'
      }
    })
  if (!url) return new Response(null, { status: 404 })
  const kept = pictures.get(url)
  if (kept) return answer(kept)
  try {
    const res = await net.fetch(url, { signal: AbortSignal.timeout(15_000) })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !/^image\//i.test(type)) return new Response(null, { status: 404 })
    const whole = new Uint8Array(await res.arrayBuffer())
    if (whole.byteLength > 24 * 1024 * 1024) return new Response(null, { status: 404 })
    let picture = { type, bytes: whole }
    if (whole.byteLength > 200 * 1024) {
      const image = nativeImage.createFromBuffer(Buffer.from(whole))
      if (image.isEmpty()) {
        if (whole.byteLength > 2 * 1024 * 1024) return new Response(null, { status: 404 })
      } else {
        const small =
          image.getSize().width > 600 ? image.resize({ width: 600, quality: 'good' }) : image
        picture = { type: 'image/jpeg', bytes: new Uint8Array(small.toJPEG(86)) }
      }
    }
    if (pictures.size >= 80) pictures.delete(pictures.keys().next().value!)
    pictures.set(url, picture)
    return answer(picture)
  } catch {
    // No picture; the window shows the show's initial instead.
    return new Response(null, { status: 404 })
  }
}
