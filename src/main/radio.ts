import { app, BrowserWindow, net, protocol, shell } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { createHash, randomUUID } from 'crypto'
import type {
  RadioCountry,
  RadioEpisodeFacts,
  RadioLibrary,
  RadioLibraryDetails,
  RadioMode,
  RadioQuery,
  RadioState,
  RadioStation,
  RadioStationDetails,
  RadioStreamCheck
} from '../shared/types'
import { fetchLibrary } from './radioLibrary'
import { listening } from './activity'
import { episodeStarted, openEpisode, podcastPicture, podcastStation } from './podcasts'

// Radio: internet radio stations from the Radio Browser directory (radio-browser.info), a free
// community directory that needs no account or key. The user can add libraries of their own:
// addresses that list stations (read by radioLibrary.ts), whose stations join the search.
//
// The window plays and shows nothing from the network itself. It uses the app's own `radio:`
// scheme, which this file answers by fetching on its behalf:
//   radio://stream/<station id>   the station's sound
//   radio://icon/<station id>     the station's logo
// Only stations this file already knows (search results, favourites, the queue, recent ones)
// can be fetched that way, and the podcast episodes and shows that podcasts.ts knows.
//
// What is remembered lives in <userData>/radio.json, apart from the settings, since it changes
// with every station and volume nudge.

export const RADIO_SCHEME = 'radio'

const AGENT = `FireAI/${app.getVersion()}`
/** Asked for the directory's servers; any of them answers the same questions. */
const SERVER_LIST = 'https://all.api.radio-browser.info/json/servers'
const FALLBACK_SERVER = 'de1.api.radio-browser.info'
const PAGE = 80
/** The most stations a search gives once the user's libraries have added their own. */
const PAGE_WITH_MORE = 240
const MAX_QUEUE = 100
const MAX_FAVOURITES = 300
const MAX_RECENT = 20

// The directory

let server: string | null = null

async function pickServer(): Promise<string> {
  if (server) return server
  try {
    const res = await fetch(SERVER_LIST, {
      headers: { 'User-Agent': AGENT },
      signal: AbortSignal.timeout(8_000)
    })
    const names = [...new Set(((await res.json()) as { name: string }[]).map((s) => s.name))]
    server = names[Math.floor(Math.random() * names.length)] || FALLBACK_SERVER
  } catch {
    server = FALLBACK_SERVER
  }
  return server
}

async function directory<T>(path: string): Promise<T> {
  const host = await pickServer()
  try {
    const res = await fetch(`https://${host}/json/${path}`, {
      headers: { 'User-Agent': AGENT },
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) throw new Error(`The station directory answered ${res.status}.`)
    return (await res.json()) as T
  } catch (err) {
    // Another server is tried next time.
    server = null
    if (err instanceof Error && err.message.startsWith('The station directory')) throw err
    throw new Error('The station directory could not be reached. Check your connection.', {
      cause: err
    })
  }
}

interface DirectoryStation {
  stationuuid: string
  name: string
  url: string
  url_resolved: string
  homepage: string
  favicon: string
  tags: string
  country: string
  countrycode: string
  state: string
  codec: string
  bitrate: number
  hls: number
}

const isWeb = (url: unknown): url is string =>
  typeof url === 'string' && url.length < 2000 && /^https?:\/\//i.test(url)

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

/** What makes a station a podcast episode, if it is one. */
function cleanEpisodeFacts(input: unknown): RadioEpisodeFacts | undefined {
  const p = input as Partial<RadioEpisodeFacts> | null | undefined
  if (!p || typeof p.showId !== 'string' || !/^[\w-]{1,64}$/.test(p.showId)) return undefined
  const positive = (n: unknown): number | undefined =>
    typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
  return {
    showId: p.showId,
    show: text(p.show, 120),
    published: positive(p.published),
    duration: positive(p.duration)
  }
}

/** A station as the window may hold it: well-formed, with nothing but web addresses in it. */
function cleanStation(input: unknown): RadioStation | null {
  const s = input as Partial<RadioStation> | null
  if (!s || typeof s.id !== 'string' || !/^[\w-]{1,64}$/.test(s.id)) return null
  if (typeof s.name !== 'string' || !isWeb(s.url)) return null
  const podcast = cleanEpisodeFacts(s.podcast)
  return {
    id: s.id,
    name: text(s.name, podcast ? 200 : 120) || (podcast ? 'Untitled episode' : 'Unnamed station'),
    country: text(s.country, 80),
    countryCode: /^[A-Za-z]{2}$/.test(text(s.countryCode, 2)) ? s.countryCode!.toUpperCase() : '',
    state: text(s.state, 80) || undefined,
    tags: Array.isArray(s.tags)
      ? s.tags.filter((t): t is string => typeof t === 'string' && t.length > 0).slice(0, 6)
      : [],
    codec: text(s.codec, 16) || undefined,
    bitrate: typeof s.bitrate === 'number' && s.bitrate > 0 ? Math.round(s.bitrate) : undefined,
    url: s.url,
    homepage: isWeb(s.homepage) ? s.homepage : undefined,
    favicon: isWeb(s.favicon) ? s.favicon : undefined,
    ...(podcast ? { podcast } : {})
  }
}

function cleanList(input: unknown, max: number): RadioStation[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const out: RadioStation[] = []
  for (const item of input) {
    const station = cleanStation(item)
    if (!station || seen.has(station.id)) continue
    seen.add(station.id)
    out.push(station)
    if (out.length === max) break
  }
  return out
}

/** Stations from searches this session, so their streams and logos can be fetched by id. */
const seen = new Map<string, RadioStation>()

/** A station's name as two libraries might both write it: "KISS (London)" and "Kiss London". */
const nameKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '')

/**
 * Stations matching the query: the directory's, most listened to first, then those of the
 * user's libraries that the directory did not give (matched by name). If only one of the two
 * answers, its stations are given alone.
 */
export async function searchStations(query: RadioQuery): Promise<RadioStation[]> {
  const [main, more] = await Promise.allSettled([searchDirectory(query), libraryStations(query)])
  if (main.status === 'rejected' && (more.status === 'rejected' || more.value.length === 0)) {
    throw main.reason
  }
  const stations = main.status === 'fulfilled' ? main.value : []
  const have = new Set(stations.map((s) => nameKey(s.name)))
  const extra = (more.status === 'fulfilled' ? more.value : [])
    .filter((s) => !have.has(nameKey(s.name)))
    .slice(0, PAGE_WITH_MORE - stations.length)
  return [...stations, ...extra]
}

async function searchDirectory(query: RadioQuery): Promise<RadioStation[]> {
  const params = new URLSearchParams({
    limit: String(PAGE),
    hidebroken: 'true',
    order: 'clickcount',
    reverse: 'true'
  })
  const name = typeof query?.name === 'string' ? query.name.trim().slice(0, 80) : ''
  const tag = typeof query?.tag === 'string' ? query.tag.trim().slice(0, 40) : ''
  if (name) params.set('name', name)
  if (tag) params.set('tag', tag)
  if (typeof query?.country === 'string' && /^[A-Za-z]{2}$/.test(query.country)) {
    params.set('countrycode', query.country.toUpperCase())
  }
  const found = await directory<DirectoryStation[]>(`stations/search?${params}`)
  const stations = cleanList(
    found
      // HLS streams are playlists of short files, which the player cannot play.
      .filter((s) => s.hls !== 1)
      .map((s) => ({
        id: s.stationuuid,
        name: s.name,
        country: s.country,
        countryCode: s.countrycode,
        state: s.state,
        tags: (s.tags ?? '').split(',').map((t) => t.trim()),
        codec: s.codec,
        bitrate: s.bitrate,
        url: s.url_resolved || s.url,
        homepage: s.homepage,
        favicon: s.favicon
      })),
    PAGE
  )
  if (seen.size > 3000) seen.clear()
  for (const s of stations) seen.set(s.id, s)
  return stations
}

let countries: RadioCountry[] | null = null

export async function radioCountries(): Promise<RadioCountry[]> {
  if (countries) return countries
  const found = await directory<{ iso_3166_1: string; stationcount: number }[]>(
    'countries?hidebroken=true'
  )
  countries = found
    .filter((c) => /^[A-Za-z]{2}$/.test(c.iso_3166_1) && c.stationcount > 0)
    .map((c) => ({ code: c.iso_3166_1.toUpperCase(), stations: c.stationcount }))
  return countries
}

// What is remembered

const file = (): string => join(app.getPath('userData'), 'radio.json')
const MODES: RadioMode[] = ['closed', 'full', 'mini', 'side', 'window']

let state: RadioState | null = null
let changed: (state: RadioState) => void = () => {}

/** Called with the state after every change, to tell the windows. */
export function onRadioChanged(listener: (state: RadioState) => void): void {
  changed = listener
}

export function radioState(): RadioState {
  if (state) return state
  let saved: Partial<RadioState> = {}
  if (existsSync(file())) {
    try {
      saved = JSON.parse(readFileSync(file(), 'utf8')) as Partial<RadioState>
    } catch (err) {
      console.error('Could not read the radio file; starting fresh.', err)
    }
  }
  const station = cleanStation(saved.station)
  const dock = saved.dock === 'mini' ? 'mini' : 'side'
  state = {
    station,
    queue: cleanList(saved.queue, MAX_QUEUE),
    favourites: cleanList(saved.favourites, MAX_FAVOURITES),
    recent: cleanList(saved.recent, MAX_RECENT),
    skin: typeof saved.skin === 'string' ? saved.skin.slice(0, 40) : 'studio',
    volume: typeof saved.volume === 'number' ? Math.min(1, Math.max(0, saved.volume)) : 0.8,
    // The app opens with the last station loaded and silent, put away small if the radio was out.
    mode: station && saved.mode && saved.mode !== 'closed' ? dock : 'closed',
    dock,
    playing: false,
    // First time: the country this computer is set to.
    country:
      typeof saved.country === 'string'
        ? saved.country.slice(0, 2).toUpperCase()
        : app.getLocaleCountryCode().toUpperCase(),
    sleepAt: null,
    onTop: saved.onTop === true,
    speed: cleanSpeed(saved.speed) ?? 1,
    libraries: cleanLibraries(saved.libraries)
  }
  return state
}

const cleanSpeed = (speed: unknown): number | undefined =>
  typeof speed === 'number' && Number.isFinite(speed)
    ? Math.min(3, Math.max(0.5, speed))
    : undefined

function change(patch: Partial<RadioState>): void {
  state = { ...radioState(), ...patch }
  // The small placement last used is the one the player returns to.
  if (state.mode === 'side' || state.mode === 'mini') state.dock = state.mode
  try {
    writeFileSync(file(), JSON.stringify({ ...state, playing: false, sleepAt: null }, null, 2))
  } catch (err) {
    console.error('Could not save the radio file.', err)
  }
  // The record of what was listened to is of stations; podcast episodes are left out of it.
  listening(state.playing && !state.station?.podcast ? state.station : null)
  changed(state)
}

export function playStation(input: unknown, queue?: unknown): void {
  const station = cleanStation(input)
  if (!station) return
  const s = radioState()
  const list = queue === undefined ? s.queue : cleanList(queue, MAX_QUEUE)
  change({
    station,
    playing: true,
    mode: s.mode === 'closed' ? 'full' : s.mode,
    queue: list,
    // Recent is a list of stations; an episode's place is kept by podcasts.ts instead.
    recent: station.podcast
      ? s.recent
      : [station, ...s.recent.filter((r) => r.id !== station.id)].slice(0, MAX_RECENT)
  })
  if (station.podcast) return episodeStarted(station)
  // The directory ranks stations by how often they are played, and asks players to say so.
  void directory(`url/${station.id}`).catch(() => {})
}

export function setRadioPlaying(playing: unknown): void {
  const s = radioState()
  if (!s.station) return
  if (!playing) stopStream()
  change({ playing: Boolean(playing), ...(playing ? {} : { sleepAt: null }) })
  if (!playing) clearTimeout(sleepTimer)
}

export function toggleFavourite(input: unknown): void {
  const station = cleanStation(input)
  // Favourites are stations; a podcast is kept by following its show.
  if (!station || station.podcast) return
  const { favourites } = radioState()
  change({
    favourites: favourites.some((f) => f.id === station.id)
      ? favourites.filter((f) => f.id !== station.id)
      : [station, ...favourites].slice(0, MAX_FAVOURITES)
  })
}

// Libraries: addresses the user added that each list stations. What they are is part of the
// state (`libraries`); the stations each one gave when last read are kept beside it, in
// <userData>/radio-libraries.json, and join the directory's in a search.

const MAX_LIBRARIES = 30
/** A library older than this is read again, quietly, the next time stations are searched. */
const LIBRARY_STALE_MS = 24 * 60 * 60_000

/** The library a new install starts with: every UK station RadioFeeds has an MP3 stream for. */
const FIRST_LIBRARIES: RadioLibrary[] = [
  {
    id: 'radiofeeds-uk',
    name: 'RadioFeeds UK',
    url: 'https://www.radiofeeds.co.uk/mp3.asp',
    country: 'GB',
    enabled: true,
    count: 0,
    updatedAt: null
  }
]

const regions = new Intl.DisplayNames(['en'], { type: 'region' })
const countryOf = (code: string): string => {
  try {
    return (code && regions.of(code)) || ''
  } catch {
    return ''
  }
}

function cleanLibraries(input: unknown): RadioLibrary[] {
  // Nothing saved yet: the starting library. An empty list is the user's own choice.
  if (!Array.isArray(input)) return FIRST_LIBRARIES
  const out: RadioLibrary[] = []
  for (const l of input as Partial<RadioLibrary>[]) {
    if (!l || typeof l.id !== 'string' || !/^[\w-]{1,40}$/.test(l.id) || !isWeb(l.url)) continue
    if (out.some((o) => o.id === l.id) || out.length === MAX_LIBRARIES) continue
    out.push({
      id: l.id,
      name: (typeof l.name === 'string' && l.name.trim().slice(0, 80)) || new URL(l.url).hostname,
      url: l.url,
      country: typeof l.country === 'string' && /^[A-Z]{2}$/.test(l.country) ? l.country : '',
      enabled: l.enabled !== false,
      count: typeof l.count === 'number' && l.count > 0 ? Math.round(l.count) : 0,
      updatedAt: typeof l.updatedAt === 'number' ? l.updatedAt : null,
      error: typeof l.error === 'string' ? l.error.slice(0, 200) : undefined
    })
  }
  return out
}

const shelfFile = (): string => join(app.getPath('userData'), 'radio-libraries.json')

/** Each library's stations as last read, by the library's id. */
let shelf: Map<string, RadioStation[]> | null = null

function shelves(): Map<string, RadioStation[]> {
  if (shelf) return shelf
  shelf = new Map()
  if (existsSync(shelfFile())) {
    try {
      const saved = JSON.parse(readFileSync(shelfFile(), 'utf8')) as Record<string, unknown>
      for (const [id, list] of Object.entries(saved)) shelf.set(id, cleanList(list, 5000))
    } catch (err) {
      console.error('Could not read the radio libraries file; they will be read again.', err)
    }
  }
  return shelf
}

function saveShelves(): void {
  try {
    writeFileSync(shelfFile(), JSON.stringify(Object.fromEntries(shelves())))
  } catch (err) {
    console.error('Could not save the radio libraries file.', err)
  }
}

/** A station of a library that is switched on, by its id. */
function shelfStation(id: string): RadioStation | undefined {
  if (!id.startsWith('lib-')) return undefined
  for (const library of radioState().libraries) {
    const found =
      library.enabled &&
      shelves()
        .get(library.id)
        ?.find((s) => s.id === id)
    if (found) return found
  }
  return undefined
}

/** Libraries being read right now, so one is never read twice at once. */
const reading = new Map<string, Promise<RadioLibrary>>()

/** Reads a library's address and keeps its stations. Throws if nothing can be read there. */
async function readInto(library: RadioLibrary): Promise<{ title: string; count: number }> {
  const page = await fetchLibrary(library.url, AGENT)
  const stations = cleanList(
    page.stations.map((s) => ({
      ...s,
      // The same station keeps its id from one reading to the next, so a favourite stays one.
      id: `lib-${createHash('sha1').update(`${library.id}|${s.name.toLowerCase()}`).digest('hex').slice(0, 24)}`,
      country: countryOf(library.country),
      countryCode: library.country
    })),
    5000
  )
  if (stations.length === 0) throw new Error('No stations were found at that address.')
  shelves().set(library.id, stations)
  saveShelves()
  return { title: page.title, count: stations.length }
}

const setLibrary = (id: string, patch: Partial<RadioLibrary>): void =>
  change({
    libraries: radioState().libraries.map((l) => (l.id === id ? { ...l, ...patch } : l))
  })

/**
 * Reads a library again. If it cannot be read its last stations stay, and the reason is kept
 * with it. Throws only if there is no such library.
 */
export function refreshLibrary(id: unknown): Promise<RadioLibrary> {
  const library = radioState().libraries.find((l) => l.id === id)
  if (!library) return Promise.reject(new Error('There is no such library.'))
  const already = reading.get(library.id)
  if (already) return already
  const job = readInto(library)
    .then(({ count }) => setLibrary(library.id, { count, updatedAt: Date.now(), error: undefined }))
    .catch((err: unknown) =>
      // Marked as tried, so a library that is down is not asked again with every search.
      setLibrary(library.id, {
        updatedAt: Date.now(),
        error: err instanceof Error ? err.message : 'The address did not answer.'
      })
    )
    .then(() => {
      reading.delete(library.id)
      return radioState().libraries.find((l) => l.id === library.id) ?? library
    })
  reading.set(library.id, job)
  return job
}

/** Reads every library that is switched on again. */
export async function refreshLibraries(): Promise<RadioLibrary[]> {
  await Promise.all(
    radioState()
      .libraries.filter((l) => l.enabled)
      .map((l) => refreshLibrary(l.id))
  )
  return radioState().libraries
}

/** Adds a library by its address and reads it. Throws if nothing can be read there. */
export async function addLibrary(input: unknown): Promise<RadioLibrary> {
  const d = (input ?? {}) as RadioLibraryDetails
  const url = typeof d.url === 'string' ? d.url.trim() : ''
  if (!isWeb(url)) {
    throw new Error('A library is a web address starting with http or https.')
  }
  const { libraries } = radioState()
  if (libraries.length >= MAX_LIBRARIES) throw new Error('There is no room for another library.')
  const same = libraries.find((l) => l.url === url)
  if (same) throw new Error(`"${same.name}" is already that address.`)
  const country = typeof d.country === 'string' ? d.country.trim().toUpperCase() : ''
  if (country && (!/^[A-Z]{2}$/.test(country) || !countryOf(country))) {
    throw new Error('The country is a two-letter code such as GB, or left empty.')
  }
  const library: RadioLibrary = {
    id: randomUUID(),
    name: '',
    url,
    country,
    enabled: true,
    count: 0,
    updatedAt: Date.now()
  }
  const { title, count } = await readInto(library)
  library.count = count
  library.name =
    (typeof d.name === 'string' && d.name.trim().slice(0, 80)) || title || new URL(url).hostname
  change({ libraries: [...radioState().libraries, library] })
  return library
}

/** Renames a library, switches it on or off, or says which country its stations are in. */
export function editLibrary(id: unknown, input: unknown): RadioLibrary {
  const library = radioState().libraries.find((l) => l.id === id)
  if (!library) throw new Error('There is no such library.')
  const d = (input ?? {}) as RadioLibraryDetails
  const patch: Partial<RadioLibrary> = {}
  if (typeof d.name === 'string' && d.name.trim()) patch.name = d.name.trim().slice(0, 80)
  if (typeof d.enabled === 'boolean') patch.enabled = d.enabled
  if (typeof d.country === 'string') {
    const country = d.country.trim().toUpperCase()
    if (country && (!/^[A-Z]{2}$/.test(country) || !countryOf(country))) {
      throw new Error('The country is a two-letter code such as GB, or left empty.')
    }
    patch.country = country
    const stations = shelves().get(library.id)
    if (stations && country !== library.country) {
      shelves().set(
        library.id,
        stations.map((s) => ({ ...s, country: countryOf(country), countryCode: country }))
      )
      saveShelves()
    }
  }
  setLibrary(library.id, patch)
  return { ...library, ...patch }
}

/** Takes a library and its stations away. Stations kept as favourites stay. True if it was there. */
export function removeLibrary(id: unknown): boolean {
  const { libraries } = radioState()
  const left = libraries.filter((l) => l.id !== id)
  if (left.length === libraries.length) return false
  if (typeof id === 'string' && shelves().delete(id)) saveShelves()
  change({ libraries: left })
  return true
}

/** Genres the radio offers that libraries tend to call something else. */
const ALSO_CALLED: Record<string, string[]> = {
  talk: ['speech', 'talk'],
  sports: ['sport'],
  electronic: ['electronic', 'dance', 'house'],
  gospel: ['gospel', 'christian'],
  'hip hop': ['hip hop', 'hip-hop', 'rap'],
  oldies: ['oldies', 'gold']
}

/**
 * The libraries' stations that match a query. A library with a country joins searches of that
 * country and of every country; one without joins them all. A library never read, or read
 * long ago, is read first, or again in the background.
 */
async function libraryStations(query: RadioQuery): Promise<RadioStation[]> {
  const country =
    typeof query?.country === 'string' && /^[A-Za-z]{2}$/.test(query.country)
      ? query.country.toUpperCase()
      : ''
  const name = typeof query?.name === 'string' ? query.name.trim().toLowerCase().slice(0, 80) : ''
  const tag = typeof query?.tag === 'string' ? query.tag.trim().toLowerCase().slice(0, 40) : ''
  const words = tag ? (ALSO_CALLED[tag] ?? [tag]) : []
  const out: RadioStation[] = []
  for (const library of radioState().libraries) {
    if (!library.enabled || (country && library.country && library.country !== country)) continue
    if (library.updatedAt === null) await refreshLibrary(library.id)
    else if (Date.now() - library.updatedAt > LIBRARY_STALE_MS) void refreshLibrary(library.id)
    for (const s of shelves().get(library.id) ?? []) {
      if (name && !s.name.toLowerCase().includes(name)) continue
      if (words.length && !s.tags.some((t) => words.some((w) => t.includes(w)))) continue
      out.push(s)
    }
  }
  return out
}

// The user's own stations: the favourites, each with the address its sound comes from. The
// radio's settings and the chat's tools add, change and remove them through these.

/** The id of a station that was typed in rather than found in the directory. */
const OWN_ID = /^my-/

/** The parts of a station that may be typed in, checked. Throws a sentence fit to show. */
function cleanDetails(input: unknown, whole: boolean): Partial<RadioStation> {
  const d = (input ?? {}) as RadioStationDetails
  const out: Partial<RadioStation> = {}
  if (whole || d.name !== undefined) {
    const name = typeof d.name === 'string' ? d.name.trim().slice(0, 120) : ''
    if (!name) throw new Error('The station needs a name.')
    out.name = name
  }
  if (whole || d.url !== undefined) {
    const url = typeof d.url === 'string' ? d.url.trim() : ''
    if (!isWeb(url)) {
      throw new Error('The stream address has to be a web address starting with http or https.')
    }
    out.url = url
  }
  for (const key of ['homepage', 'favicon'] as const) {
    if (d[key] === undefined) continue
    const address = typeof d[key] === 'string' ? d[key].trim() : ''
    if (address && !isWeb(address)) {
      throw new Error(
        `The ${key === 'homepage' ? 'website' : 'logo address'} has to be a web address starting with http or https.`
      )
    }
    // An empty one takes the address away.
    out[key] = address || undefined
  }
  return out
}

/**
 * Keeps a station among the favourites: one from the directory as it is (`station`), or one
 * of the user's own from a name and the address of its stream. Throws if it cannot be kept.
 */
export function addStation(input: unknown): RadioStation {
  const { favourites } = radioState()
  if (favourites.length >= MAX_FAVOURITES) throw new Error('The list of stations is full.')
  const given = (input ?? {}) as RadioStationDetails & { id?: unknown }
  let station: RadioStation | null
  if (typeof given.id === 'string') {
    station = known(given.id) ?? null
    if (!station) throw new Error('That station is not known. Search for it again.')
  } else {
    const details = cleanDetails(input, true)
    const same = favourites.find((f) => f.url === details.url)
    if (same) throw new Error(`"${same.name}" already has that stream address.`)
    station = cleanStation({
      id: `my-${randomUUID()}`,
      country: '',
      countryCode: '',
      tags: [],
      ...details
    })
  }
  if (!station) throw new Error('That station cannot be kept.')
  const kept = station
  change({ favourites: [kept, ...favourites.filter((f) => f.id !== kept.id)] })
  return kept
}

/** Changes a station wherever it is remembered. Throws if it is not, or the details are wrong. */
export function editStation(id: unknown, input: unknown): RadioStation {
  const before = typeof id === 'string' ? known(id) : undefined
  if (!before) throw new Error('That station is not among the ones remembered.')
  const after = cleanStation({ ...before, ...cleanDetails(input, false) })
  if (!after) throw new Error('That station cannot be changed.')
  const swap = (list: RadioStation[]): RadioStation[] =>
    list.map((s) => (s.id === after.id ? after : s))
  const s = radioState()
  if (seen.has(after.id)) seen.set(after.id, after)
  const current = s.station?.id === after.id
  change({
    station: current ? after : s.station,
    queue: swap(s.queue),
    favourites: swap(s.favourites),
    recent: swap(s.recent)
  })
  // A station that is playing is let go of, and the window opens it again at its new address.
  if (current && s.playing && after.url !== before.url) stopStream()
  return after
}

/** Takes a station out of the favourites. True if it was there. */
export function removeStation(id: unknown): boolean {
  const { favourites } = radioState()
  const left = favourites.filter((f) => f.id !== id)
  if (left.length === favourites.length) return false
  change({ favourites: left })
  return true
}

/** Whether a station was typed in by the user rather than found in the directory. */
export const isOwnStation = (station: RadioStation): boolean => OWN_ID.test(station.id)

/** A station this file knows by its id: the one tuned in, a search result, or one remembered. */
export const findStation = (id: string): RadioStation | undefined => known(id)

/** Asks an address whether it answers with sound, following a playlist file to what it names. */
export async function checkStream(input: unknown): Promise<RadioStreamCheck> {
  if (!isWeb(input)) return { ok: false, reason: 'That is not a web address.' }
  const stop = new AbortController()
  const waiting = setTimeout(() => stop.abort(), 12_000)
  try {
    let url = input
    for (let hop = 0; hop < 3; hop++) {
      const res = await net.fetch(url, { signal: stop.signal, headers: { 'User-Agent': AGENT } })
      if (!res.ok) return { ok: false, reason: `The address answered ${res.status}.` }
      const type = (res.headers.get('content-type') ?? '').toLowerCase()
      if (/mpegurl|scpls|pls\+xml|text\/plain/.test(type)) {
        const text = (await res.text()).slice(0, 20_000)
        // A playlist of short files is HLS, which the player cannot play.
        if (/#EXT-X-/.test(text)) {
          return { ok: false, reason: 'That is an HLS stream, which the radio cannot play.' }
        }
        const next = playlistTarget(text)
        if (!next) return { ok: false, reason: 'The playlist there names no stream.' }
        url = next
        continue
      }
      if (/^(audio\/|application\/ogg)/.test(type)) return { ok: true, type }
      return { ok: false, reason: `The address answered with ${type || 'something'}, not sound.` }
    }
    return { ok: false, reason: 'The address leads from one playlist to another without end.' }
  } catch {
    return { ok: false, reason: 'The address did not answer.' }
  } finally {
    clearTimeout(waiting)
    stop.abort()
  }
}

export function updateRadio(input: unknown): void {
  const p = (input ?? {}) as Partial<RadioState>
  const patch: Partial<RadioState> = {}
  if (typeof p.skin === 'string') patch.skin = p.skin.slice(0, 40)
  if (typeof p.volume === 'number' && Number.isFinite(p.volume)) {
    patch.volume = Math.min(1, Math.max(0, p.volume))
  }
  if (typeof p.country === 'string' && /^([A-Za-z]{2})?$/.test(p.country)) {
    patch.country = p.country.toUpperCase()
  }
  const speed = cleanSpeed(p.speed)
  if (speed) patch.speed = speed
  if (typeof p.onTop === 'boolean') {
    patch.onTop = p.onTop
    radioWindow?.setAlwaysOnTop(p.onTop)
  }
  change(patch)
}

export function clearRecent(): void {
  change({ recent: [] })
}

let sleepTimer: ReturnType<typeof setTimeout> | undefined

/** Stops the station after `minutes`; 0 cancels. */
export function sleepRadio(minutes: unknown): void {
  clearTimeout(sleepTimer)
  const m = typeof minutes === 'number' && Number.isFinite(minutes) ? Math.min(minutes, 720) : 0
  if (m <= 0) return change({ sleepAt: null })
  sleepTimer = setTimeout(() => setRadioPlaying(false), m * 60_000)
  change({ sleepAt: Date.now() + m * 60_000 })
}

// The player's own window

let radioWindow: BrowserWindow | null = null

function openRadioWindow(): void {
  if (radioWindow) {
    radioWindow.show()
    return
  }
  const win = new BrowserWindow({
    width: 440,
    height: 740,
    minWidth: 420,
    minHeight: 480,
    show: false,
    title: 'Radio',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    alwaysOnTop: radioState().onTop,
    fullscreenable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  radioWindow = win
  win.on('ready-to-show', () => win.show())
  // Closing the window brings the player back to the app, put away small.
  win.on('closed', () => {
    radioWindow = null
    if (radioState().mode === 'window') change({ mode: radioState().dock })
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })
  // The same bundle as the app's window; `#radio` tells it to show only the player.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#radio`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'radio' })
  }
}

export function setRadioMode(mode: unknown): void {
  if (!MODES.includes(mode as RadioMode)) return
  const next = mode as RadioMode
  if (next === 'window') {
    change({ mode: next })
    openRadioWindow()
    return
  }
  if (next === 'closed') {
    stopStream()
    clearTimeout(sleepTimer)
    change({ mode: next, playing: false, sleepAt: null })
  } else change({ mode: next })
  radioWindow?.close()
}

export const isRadioWindow = (win: BrowserWindow): boolean => win === radioWindow

// The radio: scheme

function known(id: string): RadioStation | undefined {
  const s = radioState()
  return (
    (s.station?.id === id ? s.station : undefined) ??
    seen.get(id) ??
    [...s.queue, ...s.favourites, ...s.recent].find((x) => x.id === id) ??
    shelfStation(id) ??
    podcastStation(id)
  )
}

/** The stream being played. Only one plays at a time, so a new one ends the last. */
let stream: AbortController | null = null

function stopStream(): void {
  stream?.abort()
  stream = null
}

/** Some stations give a playlist file that names the real stream; this finds the name. */
const playlistTarget = (text: string): string | undefined =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^File\d+=/i, '').trim())
    .find(isWeb)

async function openStream(station: RadioStation): Promise<Response> {
  stopStream()
  const mine = new AbortController()
  stream = mine
  // The wait is only for the station to answer; after that the stream runs until stopped.
  const waiting = setTimeout(() => mine.abort(), 20_000)
  try {
    let url = station.url
    for (let hop = 0; hop < 3; hop++) {
      const res = await net.fetch(url, { signal: mine.signal, headers: { 'User-Agent': AGENT } })
      if (!res.ok || !res.body) break
      const type = (res.headers.get('content-type') ?? '').toLowerCase()
      if (/mpegurl|scpls|pls\+xml|text\/plain/.test(type)) {
        const next = playlistTarget((await res.text()).slice(0, 20_000))
        if (!next) break
        url = next
        continue
      }
      clearTimeout(waiting)
      const source = res.body.getReader()
      // Passed on by hand so that the window letting go of the stream ends the download.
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
          mine.abort()
          if (stream === mine) stream = null
        }
      })
      return new Response(body, {
        headers: {
          'content-type': type || 'audio/mpeg',
          'cache-control': 'no-store',
          // Lets the window measure the sound for its moving bars, not only play it.
          'access-control-allow-origin': '*'
        }
      })
    }
  } catch {
    // Unreachable, too slow to answer, or stopped: the window shows that it cannot play.
  }
  clearTimeout(waiting)
  if (stream === mine) stream = null
  return new Response(null, { status: 502 })
}

async function openIcon(station: RadioStation): Promise<Response> {
  if (station.podcast || station.id.startsWith('show-')) return podcastPicture(station.favicon)
  if (!station.favicon) return new Response(null, { status: 404 })
  try {
    const res = await net.fetch(station.favicon, { signal: AbortSignal.timeout(10_000) })
    const type = res.headers.get('content-type') ?? ''
    if (res.ok && /^image\//i.test(type)) {
      const bytes = await res.arrayBuffer()
      if (bytes.byteLength <= 2 * 1024 * 1024) {
        return new Response(bytes, {
          headers: {
            'content-type': type,
            'cache-control': 'max-age=86400',
            // Lets the window redraw the logo as the picture the system's Now Playing shows.
            'access-control-allow-origin': '*'
          }
        })
      }
    }
  } catch {
    // No logo; the window shows the station's initial instead.
  }
  return new Response(null, { status: 404 })
}

/** Once the app is ready: answers `radio:` addresses. */
export function serveRadio(): void {
  protocol.handle(RADIO_SCHEME, async (request) => {
    const url = new URL(request.url)
    const station = known(decodeURIComponent(url.pathname.slice(1)))
    if (!station) return new Response(null, { status: 404 })
    if (url.host === 'stream') {
      return station.podcast ? openEpisode(station, request) : openStream(station)
    }
    if (url.host === 'icon') return openIcon(station)
    return new Response(null, { status: 404 })
  })
}
