import { create } from 'zustand'
import type {
  PodcastProgress,
  PodcastShow,
  PodcastState,
  RadioStation
} from '../../../shared/types'

// Podcasts in a window: the shows the user follows and how far they are through each episode,
// kept by the main process and shared by both windows. An episode itself is played by the
// radio's player (store.ts), as a `RadioStation` with `podcast` set.

interface Store {
  state: PodcastState | null
  init(): Promise<void>
}

let started = false

export const usePodcasts = create<Store>((set) => ({
  state: null,
  async init() {
    if (started) return
    started = true
    window.api.podcasts.onChanged((state) => set({ state }))
    set({ state: await window.api.podcasts.state() })
  }
}))

/** An episode this close to its end, in seconds, starts again from the beginning. */
const END_SECONDS = 15

/** Where an episode should start from, in seconds: where it was left, unless that is the end. */
export function placeIn(progress: PodcastProgress | undefined): number {
  if (!progress) return 0
  return progress.duration > 0 && progress.position >= progress.duration - END_SECONDS
    ? 0
    : progress.position
}

/** "18:42", or "1:02:03" past an hour. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const two = (n: number): string => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** "42 min", or "1 h 5 min" past an hour. */
export function minutes(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60))
  return m < 60
    ? `${m} min`
    : m % 60 === 0
      ? `${m / 60} h`
      : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** "24 Nov", with the year when it is not this one. */
export function shortDate(at: number): string {
  const date = new Date(at)
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' })
  })
}

/** One line under an episode's title: when it came out, and how long it is or how much is left. */
export function episodeFacts(e: RadioStation, progress: PodcastProgress | undefined): string {
  const length = progress?.duration || e.podcast?.duration || 0
  const left = progress && !progress.played && length > 0 ? length - placeIn(progress) : 0
  return [
    e.podcast?.published ? shortDate(e.podcast.published) : '',
    left > 0 && progress!.position > 0 ? `${minutes(left)} left` : length > 0 ? minutes(length) : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A show as the station-shaped thing `StationIcon` draws: its picture, or its initial. */
export const showIcon = (
  show: Pick<PodcastShow, 'id' | 'name' | 'feed' | 'image'>
): RadioStation => ({
  id: show.id,
  name: show.name,
  country: '',
  countryCode: '',
  tags: [],
  url: show.feed,
  favicon: show.image
})
