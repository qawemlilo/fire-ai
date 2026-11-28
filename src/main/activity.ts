import { app } from 'electron'
import type { RadioStation } from '../shared/types'
import {
  addActivity,
  archiveActivity,
  removeActivity,
  setActivityTime,
  type NewActivity
} from './store/db'

// How the app is used, kept on this computer for the assistant to read (connectors/activity.ts):
// when the app was open, which screens were up, the stories read and the stations listened to,
// each with how long it went on.
//
// There are four things that can be going on at once, one of each: the app being open, a screen,
// a story in the reader and a station playing. Each is one row, written when it starts and
// topped up once a minute, so a crash loses a minute at most. Nothing leaves the computer here.

type Slot = 'app' | 'screen' | 'article' | 'station'

interface Going {
  id: number
  kind: string
  subject: string
  seconds: number
  /** When time was last added. */
  counted: number
  saved: number
}

const MINUTE = 60_000
/** A longer gap between counts than this means the computer slept; that time is not spent. */
const MAX_GAP = 2.5 * MINUTE
/** Anything shorter was passed through on the way somewhere else, and is not kept. */
const MIN_SECONDS = 3
/** Rows older than this are moved out of the main database into a file for their year. */
const KEEP_DAYS = 400

const going = new Map<Slot, Going>()

/** Tracking must never break what it tracks. */
function quietly(work: () => void): void {
  try {
    work()
  } catch (err) {
    console.error('Could not note activity:', err)
  }
}

function count(g: Going): void {
  const now = Date.now()
  const gap = now - g.counted
  if (gap > 0 && gap < MAX_GAP) g.seconds += gap / 1000
  g.counted = now
  if (Math.round(g.seconds) !== g.saved) {
    setActivityTime(g.id, g.seconds)
    g.saved = Math.round(g.seconds)
  }
}

function end(slot: Slot): void {
  const g = going.get(slot)
  if (!g) return
  going.delete(slot)
  quietly(() => {
    count(g)
    if (slot !== 'app' && g.seconds < MIN_SECONDS) removeActivity(g.id)
  })
}

/** Makes `what` the thing going on in a slot; nothing changes if it already is. */
function begin(slot: Slot, what: NewActivity | null): void {
  const now = going.get(slot)
  if (what && now && now.kind === what.kind && now.subject === what.subject) return
  end(slot)
  if (!what) return
  quietly(() => {
    const id = addActivity(what)
    going.set(slot, {
      id,
      kind: what.kind,
      subject: what.subject,
      seconds: 0,
      counted: Date.now(),
      saved: 0
    })
  })
}

/** Call once, when the app has started: notes the app as open until it quits. */
export function startActivity(): void {
  quietly(() => archiveActivity(Date.now() - KEEP_DAYS * 24 * 60 * MINUTE))
  begin('app', { kind: 'app', subject: 'app', label: app.getName() })
  setInterval(() => quietly(() => going.forEach(count)), MINUTE).unref()
  app.on('will-quit', () => {
    for (const slot of [...going.keys()]) end(slot)
  })
}

export interface Viewing {
  /** The screen in front of the user, e.g. "chat" or "project-board"; empty when none is. */
  screen: string
  /** The story open in the reader, if one is. */
  article?: { url: string; title: string; source?: string }
}

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

/** What the window says it is showing. Comes from the renderer, so nothing in it is trusted. */
export function viewing(input: unknown): void {
  const v = (input ?? {}) as { screen?: unknown; article?: Record<string, unknown> }
  const screen = text(v.screen, 40)
  begin(
    'screen',
    /^[a-z][a-z-]*$/.test(screen) ? { kind: 'feature', subject: screen, label: screen } : null
  )
  const url = text(v.article?.url, 2000)
  begin(
    'article',
    url
      ? {
          kind: 'article',
          subject: url,
          label: text(v.article?.title, 300) || url,
          group: text(v.article?.source, 120) || undefined
        }
      : null
  )
}

/** The station that is playing, or null when the radio is silent. */
export function listening(station: RadioStation | null): void {
  begin(
    'station',
    station && {
      kind: 'station',
      subject: station.id,
      label: station.name,
      group: station.country || undefined,
      data: station.tags.length ? { genres: station.tags.slice(0, 8) } : undefined
    }
  )
}
