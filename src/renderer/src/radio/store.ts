import { create } from 'zustand'
import type { RadioMode, RadioState, RadioStation } from '../../../shared/types'
import { minutes, placeIn, shortDate, usePodcasts } from './podcastStore'

// The radio in a window: the state both windows share (kept by the main process) and the one
// <audio> element that makes the sound.
//
// Only one window sounds at a time. The player's own window does while the player is there
// (`mode: 'window'`); otherwise the app's window does. A window that is not the one simply
// lets go of the stream.
//
// What plays is a station or a podcast episode (a station with `podcast` set). A station's sound
// has no beginning or end. An episode's has: it starts where it was left, can be wound, stays
// in the element while stopped, and gives way to the next episode when it ends.

/** Whether this is the player's own window, which the main process opens with `#radio`. */
export const IS_RADIO_WINDOW = location.hash === '#radio'

/** What the sound is doing in this window. */
export type RadioStatus = 'idle' | 'loading' | 'playing' | 'error'

interface Store {
  state: RadioState | null
  status: RadioStatus
  /** How far into the episode tuned in the player is, in whole seconds; 0 for a station. */
  time: number
  /** The episode's length in whole seconds; 0 for a station, or when not yet known. */
  duration: number
  init(): Promise<void>
}

export const useRadio = create<Store>(() => ({
  state: null,
  status: 'idle',
  time: 0,
  duration: 0,
  async init() {
    if (started) return
    started = true
    // Where each episode was left is needed before one can be opened.
    await usePodcasts.getState().init()
    usePodcasts.subscribe(() => {
      const { state } = useRadio.getState()
      if (state) showPlace(state)
    })
    window.api.radio.onChanged(apply)
    apply(await window.api.radio.state())
  }
}))

let started = false
const audio = new Audio()
audio.preload = 'none'
// Asked for with CORS, which the radio: scheme allows, so the sound can also be measured.
audio.crossOrigin = 'anonymous'

// The sound passes through an analyser on its way out, for the moving bars (skins/Waves.tsx).
let context: AudioContext | null = null
let analyser: AnalyserNode | null = null

function listenIn(): void {
  if (context) return void context.resume()
  try {
    context = new AudioContext()
    analyser = context.createAnalyser()
    analyser.fftSize = 256
    analyser.smoothingTimeConstant = 0.75
    context.createMediaElementSource(audio).connect(analyser)
    analyser.connect(context.destination)
  } catch {
    // Without it the station still plays; the bars just rest.
    analyser = null
  }
}

/**
 * Fills `into` with how loud each band of the sound is right now, low notes first, 0 to 255.
 * False when nothing is sounding in this window.
 */
export function soundLevels(into: Uint8Array<ArrayBuffer>): boolean {
  if (!analyser || !loaded) return false
  analyser.getByteFrequencyData(into)
  return true
}
/** Id of the station whose stream the element holds, if any. */
let loaded: string | null = null
/**
 * Whether the element is holding on to a stream that was stopped. The stream itself has ended,
 * but while the element keeps it the system's Now Playing keeps showing the station, with a
 * play button that starts it again.
 */
let parked = false
/** Times the stream has been reopened since it last sounded. */
let retries = 0
/** Whether what the element holds is a podcast episode. */
let episodeLoaded = false
/** Whether the element knows the episode's length yet, and so can be wound and asked its place. */
let ready = false
/** Where the episode being opened starts, in seconds, once the element is ready. */
let startAt = 0
/** The place last sent to be remembered, which is known here before the answer comes back. */
let kept: { id: string; at: number; when: number } | null = null

/** Where an episode should start: where it was left, by this window or as remembered. */
function placeOf(id: string): number {
  if (kept && kept.id === id && Date.now() - kept.when < 15_000) return kept.at
  return placeIn(usePodcasts.getState().state?.progress[id])
}

/** Has the place in the episode the element holds remembered. */
function keepPlace(): void {
  if (!loaded || !episodeLoaded || !ready) return
  const length = Number.isFinite(audio.duration) ? audio.duration : 0
  kept = { id: loaded, at: audio.currentTime, when: Date.now() }
  void window.api.podcasts.progress(loaded, audio.currentTime, length)
}

/** Tells the window where the element is in its episode, when the second changes. */
function showTime(): void {
  if (!episodeLoaded || !ready) return
  const time = Math.floor(audio.currentTime)
  const duration = Number.isFinite(audio.duration) ? Math.floor(audio.duration) : 0
  const now = useRadio.getState()
  if (now.time !== time || now.duration !== duration) useRadio.setState({ time, duration })
}

/** For an episode this window is not playing: shows where it was left. */
function showPlace(state: RadioState): void {
  const s = state.station
  const now = useRadio.getState()
  if (!s?.podcast) {
    if (now.time || now.duration) useRadio.setState({ time: 0, duration: 0 })
    return
  }
  if (loaded === s.id && episodeLoaded) return
  const progress = usePodcasts.getState().state?.progress[s.id]
  const time = Math.floor(placeOf(s.id))
  const duration = Math.floor(progress?.duration || s.podcast.duration || 0)
  if (now.time !== time || now.duration !== duration) useRadio.setState({ time, duration })
}

const setStatus = (status: RadioStatus): void => useRadio.setState({ status })

audio.addEventListener('playing', () => {
  retries = 0
  setStatus('playing')
})
audio.addEventListener('waiting', () => loaded && setStatus('loading'))
audio.addEventListener('error', () => loaded && setStatus('error'))
audio.addEventListener('loadedmetadata', () => {
  if (!episodeLoaded) return
  const length = Number.isFinite(audio.duration) ? audio.duration : Infinity
  if (startAt > 0 && startAt < length) audio.currentTime = startAt
  startAt = 0
  ready = true
  showTime()
})
audio.addEventListener('durationchange', showTime)
audio.addEventListener('seeked', keepPlace)
/** When the place in the episode was last sent to be remembered. */
let keptAt = 0
audio.addEventListener('timeupdate', () => {
  showTime()
  if (episodeLoaded && ready && !audio.paused && Date.now() - keptAt > 5000) {
    keptAt = Date.now()
    keepPlace()
  }
})
// A station's stream has no end; one that ends was dropped, so it is opened again. An episode
// that ends is finished, and the next one in its list follows.
audio.addEventListener('ended', () => {
  if (loaded && episodeLoaded) {
    const length = Number.isFinite(audio.duration) ? audio.duration : 0
    // Cut off well short of its end: the sound was dropped, so it is opened again there.
    if (length > 0 && audio.currentTime < length - 30) {
      keepPlace()
      if (retries >= 3) return setStatus('error')
      retries++
      return reopen()
    }
    kept = null
    void window.api.podcasts.progress(loaded, length || audio.currentTime, length)
    if (!radio.step(1)) void window.api.radio.setPlaying(false)
    return
  }
  if (!loaded || retries >= 3) return void (loaded && setStatus('error'))
  retries++
  reopen()
})

function reopen(): void {
  loaded = null
  const { state } = useRadio.getState()
  if (state) tune(state)
}

/** Makes the element play what the state says this window should be playing. */
function tune(state: RadioState): void {
  audio.volume = state.volume
  const here = IS_RADIO_WINDOW ? state.mode === 'window' : state.mode !== 'window'
  const station = state.station
  const want = here && state.playing && station ? station.id : null
  // Only an episode plays faster or slower. Set as the default too, which a new sound takes up.
  const rate = station?.podcast ? state.speed : 1
  if (audio.defaultPlaybackRate !== rate) audio.defaultPlaybackRate = rate
  if (audio.playbackRate !== rate) audio.playbackRate = rate
  if (!want) {
    // Stopped, with the station still tuned in here: the element keeps what it has.
    if (here && station && (loaded || parked)) {
      if (!loaded) return
      if (episodeLoaded && loaded === station.id) {
        // An episode stopped is paused: it keeps its sound and its place, to go on from there.
        if (!audio.paused) {
          audio.pause()
          keepPlace()
        }
        setStatus('idle')
        return
      }
      loaded = null
      parked = true
      episodeLoaded = false
      audio.pause()
    } else if (loaded || parked) {
      keepPlace()
      loaded = null
      parked = false
      episodeLoaded = false
      ready = false
      audio.removeAttribute('src')
      audio.load()
    } else return
    setStatus('idle')
    return
  }
  if (want === loaded) {
    // An episode that was paused goes on from where it stopped.
    if (episodeLoaded && audio.paused) audio.play().catch(() => {})
    return
  }
  // Leaving an episode for something else: its place is remembered first.
  keepPlace()
  loaded = want
  parked = false
  episodeLoaded = Boolean(station?.podcast)
  ready = false
  setStatus('loading')
  listenIn()
  if (station?.podcast) {
    startAt = placeOf(want)
    const progress = usePodcasts.getState().state?.progress[want]
    useRadio.setState({
      time: Math.floor(startAt),
      duration: Math.floor(progress?.duration || station.podcast.duration || 0)
    })
    // One address for the whole episode, so the element can ask for any part of it.
    audio.src = `radio://stream/${want}`
  } else {
    startAt = 0
    // The time makes each address new, so a live stream is never taken from a cache.
    audio.src = `radio://stream/${want}?t=${Date.now()}`
  }
  // A refusal also arrives as the element's error event, which sets the status.
  audio.play().catch(() => {})
}

function apply(state: RadioState): void {
  useRadio.setState({ state })
  tune(state)
  showPlace(state)
  mediaKeys(state)
}

/** The station the system's Now Playing was last told about. */
let shown: RadioStation | null = null

/**
 * A square picture of a station for the system's Now Playing: its logo on a plain tile, or its
 * initial when it has no logo. Drawn here because the system takes neither the app's own
 * `radio:` addresses nor every kind of picture a logo can be (SVG, for one).
 */
async function stationPicture(s: RadioStation): Promise<string> {
  const SIZE = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const draw = canvas.getContext('2d')!
  const tile = (colour: string): void => {
    draw.fillStyle = colour
    draw.fillRect(0, 0, SIZE, SIZE)
  }
  try {
    if (!s.favicon) throw new Error('No logo')
    const logo = new Image()
    logo.crossOrigin = 'anonymous'
    logo.src = `radio://icon/${s.id}`
    await logo.decode()
    // An SVG that states no size of its own has none here; it is drawn to fill the tile.
    const width = logo.naturalWidth || SIZE
    const height = logo.naturalHeight || SIZE
    const scale = Math.min((SIZE * 0.8) / width, (SIZE * 0.8) / height)
    tile('#ffffff')
    draw.imageSmoothingQuality = 'high'
    draw.drawImage(
      logo,
      (SIZE - width * scale) / 2,
      (SIZE - height * scale) / 2,
      width * scale,
      height * scale
    )
    return canvas.toDataURL('image/png')
  } catch {
    tile('#1f2430')
    draw.fillStyle = '#ffffff'
    draw.font = `600 ${SIZE / 2}px system-ui, sans-serif`
    draw.textAlign = 'center'
    draw.textBaseline = 'middle'
    draw.fillText((s.name.trim()[0] ?? '♪').toUpperCase(), SIZE / 2, SIZE / 2 + SIZE / 32)
    return canvas.toDataURL('image/png')
  }
}

/** The keyboard's media keys and the system's Now Playing follow the radio. */
function mediaKeys(state: RadioState): void {
  if (!('mediaSession' in navigator)) return
  const s = state.station
  navigator.mediaSession.playbackState = !s ? 'none' : state.playing ? 'playing' : 'paused'
  if (s?.id !== shown?.id || s?.name !== shown?.name || s?.favicon !== shown?.favicon) {
    shown = s
    const describe = (artwork: MediaImage[]): void => {
      if (shown !== s) return
      navigator.mediaSession.metadata = s
        ? new MediaMetadata({
            title: s.name,
            artist: stationPlace(s) || (s.podcast ? 'Podcast' : 'Radio'),
            artwork
          })
        : null
    }
    describe([])
    if (s)
      void stationPicture(s).then((src) => describe([{ src, sizes: '512x512', type: 'image/png' }]))
  }
  navigator.mediaSession.setActionHandler('play', () => radio.toggle())
  navigator.mediaSession.setActionHandler('pause', () => radio.toggle())
  navigator.mediaSession.setActionHandler('nexttrack', () => radio.step(1))
  navigator.mediaSession.setActionHandler('previoustrack', () => radio.step(-1))
  // Winding is for episodes; a station has nowhere to wind to.
  const episode = Boolean(s?.podcast)
  navigator.mediaSession.setActionHandler(
    'seekbackward',
    episode ? () => radio.skip(-SKIP_BACK) : null
  )
  navigator.mediaSession.setActionHandler(
    'seekforward',
    episode ? () => radio.skip(SKIP_FORWARD) : null
  )
  navigator.mediaSession.setActionHandler(
    'seekto',
    episode ? (to) => to.seekTime != null && radio.seek(to.seekTime) : null
  )
}

/** How far the wind-back and wind-on buttons move through an episode, in seconds. */
export const SKIP_BACK = 15
export const SKIP_FORWARD = 30
/** The speeds an episode can play at, in the order the speed button goes through them. */
export const SPEEDS = [1, 1.25, 1.5, 2, 0.75]

/**
 * The list Next and Previous step through: where the station was picked, else the favourites.
 * An episode steps only through the list of episodes it was picked from.
 */
const stepList = (state: RadioState): RadioStation[] =>
  state.station?.podcast ||
  state.queue.some((s) => s.id === state.station?.id) ||
  state.favourites.length === 0
    ? state.queue
    : state.favourites

/** What the controls do, from any skin, the bar or the keyboard. */
export const radio = {
  play: (station: RadioStation, queue?: RadioStation[]): void => {
    retries = 0
    // The same station again, after it failed: the state will not change, so reopen by hand.
    if (station.id === loaded && useRadio.getState().status === 'error') reopen()
    void window.api.radio.play(station, queue)
  },
  toggle: (): void => {
    const { state, status } = useRadio.getState()
    if (!state?.station) return
    if (status === 'error') {
      retries = 0
      reopen()
    } else void window.api.radio.setPlaying(!state.playing)
  },
  /** Plays the next or previous in the list. False when there is none to go to. */
  step: (by: 1 | -1): boolean => {
    const { state } = useRadio.getState()
    if (!state) return false
    const list = stepList(state)
    if (list.length === 0) return false
    const at = list.findIndex((s) => s.id === state.station?.id)
    // Stations go round and round; a list of episodes has two ends.
    const next = state.station?.podcast
      ? at < 0
        ? undefined
        : list[at + by]
      : at < 0
        ? list[0]
        : list[(at + by + list.length) % list.length]
    if (!next || next.id === state.station?.id) return false
    radio.play(next)
    return true
  },
  /** Winds the episode tuned in to a moment, in seconds from its start. */
  seek: (to: number): void => {
    const { state, duration } = useRadio.getState()
    const s = state?.station
    if (!s?.podcast || !Number.isFinite(to)) return
    const at = Math.max(0, duration > 0 ? Math.min(to, duration - 1) : to)
    if (loaded === s.id && episodeLoaded) {
      if (ready) audio.currentTime = at
      else startAt = at
    } else {
      // Not open in this window: the place is remembered, and it starts from there.
      kept = { id: s.id, at, when: Date.now() }
      void window.api.podcasts.progress(s.id, at, duration)
    }
    useRadio.setState({ time: Math.floor(at) })
  },
  /** Winds the episode on, or back, by so many seconds. */
  skip: (by: number): void => {
    const here = loaded && episodeLoaded && ready
    radio.seek((here ? audio.currentTime : useRadio.getState().time) + by)
  },
  setSpeed: (speed: number): void => {
    // Heard at once; the main process remembers it and tells the other window.
    if (episodeLoaded) audio.playbackRate = audio.defaultPlaybackRate = speed
    void window.api.radio.update({ speed })
  },
  toggleFavourite: (station: RadioStation): void => void window.api.radio.toggleFavourite(station),
  setVolume: (volume: number): void => {
    // Heard at once; the main process remembers it and tells the other window.
    audio.volume = volume
    void window.api.radio.update({ volume })
  },
  setSkin: (skin: string): void => void window.api.radio.update({ skin }),
  setMode: (mode: RadioMode): void => void window.api.radio.setMode(mode)
}

/** Whether Next and Previous have anywhere to go. */
export const canStep = (state: RadioState): boolean => {
  const list = stepList(state)
  if (state.station?.podcast) return list.length > 1 && list.some((s) => s.id === state.station?.id)
  return list.length > 1 || (list.length === 1 && list[0].id !== state.station?.id)
}

/** "Cape Town, South Africa", from whatever the directory knows. */
const regionNames = new Intl.DisplayNames(undefined, { type: 'region' })

/** A country's everyday name in the user's language ("Russia"), from its two-letter code. */
export function countryName(code: string, fallback = code): string {
  try {
    return (code && regionNames.of(code)) || fallback
  } catch {
    return fallback
  }
}

/** The station's country as the country filter names it, not as the directory spells it. */
const stationCountry = (s: RadioStation): string => countryName(s.countryCode, s.country)

/** Where a station is; for a podcast episode, the show it belongs to. */
export const stationPlace = (s: RadioStation): string =>
  s.podcast ? s.podcast.show : [s.state, stationCountry(s)].filter(Boolean).join(', ')

/**
 * One line under a station's name: where it is, what it plays, how good the stream is. For a
 * podcast episode: its show, when it came out and how long it is.
 */
export const stationFacts = (s: RadioStation): string =>
  (s.podcast
    ? [
        s.podcast.show,
        s.podcast.published ? shortDate(s.podcast.published) : '',
        s.podcast.duration ? minutes(s.podcast.duration) : ''
      ]
    : [stationCountry(s), s.tags.slice(0, 2).join(', '), s.bitrate ? `${s.bitrate} kbps` : '']
  )
    .filter(Boolean)
    .join(' · ')

/** What the sound is doing, in words. `episode` when what is tuned in is a podcast episode. */
export const statusText = (status: RadioStatus, hasStation: boolean, episode = false): string =>
  !hasStation
    ? 'Pick a station to start'
    : status === 'playing'
      ? episode
        ? 'Playing'
        : 'On air'
      : status === 'loading'
        ? episode
          ? 'Loading…'
          : 'Tuning in…'
        : status === 'error'
          ? episode
            ? 'This episode is not answering. Try again, or pick another.'
            : 'This station is not answering. Try again, or pick another.'
          : episode
            ? 'Paused'
            : 'Stopped'

/**
 * The one line the small players have room for under the name. A station says what it is doing,
 * or what it is when stopped; an episode names its show, unless something needs saying.
 */
export const smallLine = (status: RadioStatus, s: RadioStation | null): string =>
  !s
    ? statusText(status, false)
    : s.podcast
      ? status === 'loading' || status === 'error'
        ? statusText(status, true, true)
        : s.podcast.show || statusText(status, true, true)
      : status === 'idle'
        ? stationFacts(s) || statusText(status, true)
        : statusText(status, true)
