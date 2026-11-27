import type { RadioStation } from '../shared/types'

// Station libraries: addresses the user gives the radio that each list stations, read here
// into names and stream addresses. A library can be:
//   - a page of RadioFeeds (radiofeeds.co.uk), a hand-kept list of UK stations, which has a
//     reader of its own
//   - a playlist: M3U (with or without #EXTINF names) or PLS
//   - JSON: a list of stations, as the Radio Browser directory or most station lists give it
//   - any other web page, where links that look like streams are taken as stations
// The radio (radio.ts) keeps what is found and gives each station its id and country.

/** A station as a library names it, before the radio gives it an id. */
export type FoundStation = Pick<RadioStation, 'name' | 'url'> &
  Partial<Pick<RadioStation, 'homepage' | 'favicon' | 'tags' | 'bitrate' | 'state' | 'codec'>>

export interface LibraryPage {
  /** The page's own title, if it has one, to name the library by. */
  title: string
  stations: FoundStation[]
}

const MAX_BYTES = 8 * 1024 * 1024
const MAX_STATIONS = 3000

const isWeb = (url: unknown): url is string =>
  typeof url === 'string' && url.length < 2000 && /^https?:\/\//i.test(url)

/** HLS is a playlist of short files, which the player cannot play. */
const isHls = (url: string): boolean => /\.m3u8(\?|$)/i.test(url)

const ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
  Eacute: 'É',
  eacute: 'é'
}

/** The text of a piece of a page: tags gone, entities read, spaces tidied. */
function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x?[\da-f]+|\w+);/gi, (whole, code: string) => {
      if (code[0] !== '#') return ENTITIES[code] ?? whole
      const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1))
      // 149 is a bullet in the Windows alphabet, used as decoration.
      return n === 149 || !(n > 0 && n < 0x110000) ? ' ' : String.fromCodePoint(n)
    })
    .replace(/\s+/g, ' ')
    .trim()
}

/** The address a link on the page leads to, or nothing if it is not a web address. */
function resolve(href: string, base: string): string | undefined {
  try {
    const url = new URL(href.trim(), base).toString()
    return isWeb(url) ? url : undefined
  } catch {
    return undefined
  }
}

const tagList = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;/|]/) : [])
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 6)

/** A name for a stream that came with none: the last telling part of its address. */
function nameFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '')
      .replace(/\.(mp3|aac|m3u|pls|ogg|opus|flac)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim()
    return last.length > 2 && !/^(stream|listen|live|;)$/i.test(last) ? last : u.hostname
  } catch {
    return url
  }
}

// RadioFeeds: each station is a table row with the name linked to the station's website, where
// it is on air, its genres, and its streams as links around a picture named for the bitrate
// and stereo or mono ("128s.png").
function readRadioFeeds(html: string): FoundStation[] {
  const stations: FoundStation[] = []
  const rows = html.split(/<tr style="background-color: rgba\(255,255,255,0\.\d\)">/).slice(1)
  for (const row of rows) {
    const title = /&#149;\s*(?:<a href="([^"]*)"[^>]*>)?([^<]+)/.exec(row)
    const name = title ? text(title[2]) : ''
    if (!name) continue
    // The best stream: the highest bitrate, and stereo before mono at the same one.
    let best: { url: string; rate: number; stereo: boolean } | null = null
    for (const [, url, rate, kind] of row.matchAll(
      /<a href="([^"]+)">\s*<img src="(\d+)([sm])\.png"/g
    )) {
      if (!isWeb(url) || isHls(url)) continue
      const found = { url, rate: Number(rate), stereo: kind === 's' }
      if (
        !best ||
        found.rate > best.rate ||
        (found.rate === best.rate && found.stereo && !best.stereo)
      ) {
        best = found
      }
    }
    if (!best) continue
    const [coverage = '', genres = ''] = [...row.matchAll(/<td width="15%">([\s\S]*?)<\/td>/g)].map(
      (cell) => text(cell[1])
    )
    stations.push({
      name,
      url: best.url,
      bitrate: best.rate || undefined,
      state: coverage || undefined,
      tags: tagList(genres),
      homepage: title?.[1] && isWeb(title[1]) ? title[1] : undefined
    })
  }
  return stations
}

function readJson(body: string): FoundStation[] {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return []
  }
  // A bare list, or a list under the first key that holds one ("stations", "items", …).
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
      ? (Object.values(data).find(Array.isArray) ?? [])
      : []
  const stations: FoundStation[] = []
  const first = (o: Record<string, unknown>, keys: string[]): unknown =>
    keys.map((k) => o[k]).find((v) => v !== undefined && v !== null && v !== '')
  for (const item of list as unknown[]) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    const url = first(o, ['url_resolved', 'streamUrl', 'stream_url', 'stream', 'url', 'src'])
    const name = first(o, ['name', 'title', 'station'])
    if (!isWeb(url) || isHls(url) || o.hls === 1 || typeof name !== 'string') continue
    const homepage = first(o, ['homepage', 'website', 'site'])
    const logo = first(o, ['favicon', 'logo', 'image', 'icon'])
    const bitrate = Number(first(o, ['bitrate', 'kbps']))
    stations.push({
      name,
      url,
      homepage: isWeb(homepage) ? homepage : undefined,
      favicon: isWeb(logo) ? logo : undefined,
      tags: tagList(first(o, ['tags', 'genres', 'genre'])),
      bitrate: bitrate > 0 ? bitrate : undefined,
      state: typeof o.state === 'string' ? o.state : undefined,
      codec: typeof o.codec === 'string' ? o.codec : undefined
    })
  }
  return stations
}

/** An M3U playlist: an address per line, each after an optional `#EXTINF:…,Name` line. */
function readM3u(body: string, base: string): FoundStation[] {
  const stations: FoundStation[] = []
  let info = ''
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('#EXTINF')) info = line
    if (!line || line.startsWith('#')) continue
    const url = resolve(line, base)
    if (url && !isHls(url)) {
      const attr = (key: string): string => new RegExp(`${key}="([^"]*)"`).exec(info)?.[1] ?? ''
      const logo = attr('tvg-logo')
      stations.push({
        name: info.slice(info.lastIndexOf(',') + 1).trim() || nameFromUrl(url),
        url,
        favicon: isWeb(logo) ? logo : undefined,
        tags: tagList(attr('group-title'))
      })
    }
    info = ''
  }
  return stations
}

/** A PLS playlist: `File1=address` and `Title1=Name` lines. */
function readPls(body: string): FoundStation[] {
  const files = new Map<string, string>()
  const titles = new Map<string, string>()
  for (const line of body.split(/\r?\n/)) {
    const part = /^\s*(File|Title)(\d+)\s*=\s*(.+?)\s*$/i.exec(line)
    if (part) (part[1].toLowerCase() === 'file' ? files : titles).set(part[2], part[3])
  }
  return [...files]
    .filter(([, url]) => isWeb(url) && !isHls(url))
    .map(([n, url]) => ({ name: titles.get(n) || nameFromUrl(url), url }))
}

/** Whether a link's address looks like sound rather than another page. */
const STREAM_LINK =
  /\.(mp3|aac|aacp|m3u|pls|ogg|oga|opus|flac)(\?|$)|\/(stream|listen|live)(\.\w+)?\/?(\?|$)|\/;(\?|$)|:\d{4,5}\/[^/]*$/i
/** Link words that say what a link does, not which station it is. */
const PLAIN_WORDS =
  /^(listen( live| now)?|play|stream|live|tune in|click here|mp3|aac\+?|ogg|m3u|pls|hq|lq|hi|lo|low|high|\d+ ?k(bps)?)$/i

/**
 * Any other page: links that look like streams. A link's own words name the station, unless
 * they only say "Listen" or the link is a picture; then the words before it in the same row,
 * list item or paragraph do.
 */
function readLinks(html: string, base: string): FoundStation[] {
  const stations: FoundStation[] = []
  for (const link of html.matchAll(
    /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  )) {
    const url = resolve(link[1].replace(/&amp;/g, '&'), base)
    if (!url || isHls(url) || !STREAM_LINK.test(url)) continue
    let name = text(link[2])
    if (!name || PLAIN_WORDS.test(name)) {
      const before = html.slice(Math.max(0, link.index - 1500), link.index)
      const start = Math.max(
        ...['<tr', '<li', '<p', '<h1', '<h2', '<h3', '<h4', '<article', '<section'].map((tag) =>
          before.toLowerCase().lastIndexOf(tag)
        )
      )
      const words = text(start >= 0 ? before.slice(start).replace(/^<[^>]*>?/, '') : '')
      name = words.replace(/[\s:–|[(-]+$/, '').slice(0, 80) || nameFromUrl(url)
    }
    stations.push({ name, url })
  }
  return stations
}

/** The page as text, in the alphabet it says it is written in. */
function decode(bytes: ArrayBuffer, type: string): string {
  const named = /charset=["']?([\w-]+)/i.exec(type)?.[1]
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  const charset = named ?? /<meta[^>]*charset=["']?([\w-]+)/i.exec(utf8.slice(0, 4000))?.[1]
  try {
    if (charset && !/^utf-?8$/i.test(charset)) return new TextDecoder(charset).decode(bytes)
  } catch {
    // An alphabet this computer does not know; the guess below stands in.
  }
  // Old pages that do not say are mostly in the Windows alphabet of western Europe.
  return !charset && utf8.includes('�') ? new TextDecoder('windows-1252').decode(bytes) : utf8
}

/** The stations in what a library's address gave back. `type` is its content type. */
export function readLibrary(body: string, type: string, address: string): LibraryPage {
  const start = body.trimStart().slice(0, 200)
  let stations: FoundStation[] = []
  let title = ''
  if (/scpls/i.test(type) || /^\[playlist\]/i.test(start)) stations = readPls(body)
  else if (/json/i.test(type) || /^[[{]/.test(start)) stations = readJson(body)
  else if (/mpegurl/i.test(type) || start.startsWith('#EXTM3U') || !/<\w+[\s>]/.test(body)) {
    stations = readM3u(body, address)
  } else {
    title = text(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? '').slice(0, 80)
    if (/(^|\.)radiofeeds\.co\.uk$/i.test(new URL(address).hostname)) {
      stations = readRadioFeeds(body)
    }
    if (stations.length === 0) stations = readLinks(body, address)
  }
  // One station per name and per stream; the first of each is kept.
  const names = new Set<string>()
  const urls = new Set<string>()
  const kept: FoundStation[] = []
  for (const s of stations) {
    const name = s.name.replace(/\s+/g, ' ').trim().slice(0, 120)
    const key = name.toLowerCase()
    if (!name || names.has(key) || urls.has(s.url)) continue
    names.add(key)
    urls.add(s.url)
    kept.push({ ...s, name })
    if (kept.length === MAX_STATIONS) break
  }
  return { title, stations: kept }
}

/** Fetches a library's address and reads its stations. Throws a sentence fit to show. */
export async function fetchLibrary(address: string, agent: string): Promise<LibraryPage> {
  const tries = [address]
  // Some systems do not accept an older site's certificate; such a site is asked plainly.
  if (address.startsWith('https://')) tries.push(`http://${address.slice(8)}`)
  let failure = 'The address did not answer.'
  for (const url of tries) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': agent, Accept: '*/*' },
        signal: AbortSignal.timeout(20_000)
      })
      if (!res.ok) {
        failure = `The address answered ${res.status}.`
        break
      }
      const bytes = await res.arrayBuffer()
      if (bytes.byteLength > MAX_BYTES) {
        failure = 'What is at that address is too large to read.'
        break
      }
      const type = res.headers.get('content-type') ?? ''
      if (/^(audio|video|image)\//i.test(type) && !/mpegurl|scpls/i.test(type)) {
        failure = 'That address is a single stream, not a list. Add it as a station instead.'
        break
      }
      return readLibrary(decode(bytes, type), type, url)
    } catch {
      // The next way of asking is tried.
    }
  }
  throw new Error(failure)
}
