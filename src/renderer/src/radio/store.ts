import { create } from 'zustand'
import type { RadioMode, RadioState, RadioStation } from '../../../shared/types'

// The radio in a window: the state both windows share (kept by the main process) and the one
// <audio> element that makes the sound.
//
// Only one window sounds at a time. The player's own window does while the player is there
// (`mode: 'window'`); otherwise the app's window does. A window that is not the one simply
// lets go of the stream.

/** Whether this is the player's own window, which the main process opens with `#radio`. */
export const IS_RADIO_WINDOW = location.hash === '#radio'

/** What the sound is doing in this window. */
export type RadioStatus = 'idle' | 'loading' | 'playing' | 'error'

interface Store {
  state: RadioState | null
  status: RadioStatus
  init(): Promise<void>
}

export const useRadio = create<Store>(() => ({
  state: null,
  status: 'idle',
  async init() {
    if (started) return
    started = true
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

const setStatus = (status: RadioStatus): void => useRadio.setState({ status })

audio.addEventListener('playing', () => {
  retries = 0
  setStatus('playing')
})
audio.addEventListener('waiting', () => loaded && setStatus('loading'))
audio.addEventListener('error', () => loaded && setStatus('error'))
// A station's stream has no end; one that ends was dropped, so it is opened again.
audio.addEventListener('ended', () => {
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
  const want = here && state.playing && state.station ? state.station.id : null
  if (!want) {
    // Stopped, with the station still tuned in here: the element keeps what it has.
    if (here && state.station && (loaded || parked)) {
      if (!loaded) return
      loaded = null
      parked = true
      audio.pause()
    } else if (loaded || parked) {
      loaded = null
      parked = false
      audio.removeAttribute('src')
      audio.load()
    } else return
    setStatus('idle')
    return
  }
  if (want === loaded) return
  loaded = want
  parked = false
  setStatus('loading')
  listenIn()
  // The time makes each address new, so a live stream is never taken from a cache.
  audio.src = `radio://stream/${want}?t=${Date.now()}`
  // A refusal also arrives as the element's error event, which sets the status.
  audio.play().catch(() => {})
}

function apply(state: RadioState): void {
  useRadio.setState({ state })
  tune(state)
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
        ? new MediaMetadata({ title: s.name, artist: stationPlace(s) || 'Radio', artwork })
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
}

/** The list Next and Previous step through: where the station was picked, else the favourites. */
const stepList = (state: RadioState): RadioStation[] =>
  state.queue.some((s) => s.id === state.station?.id) || state.favourites.length === 0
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
  step: (by: 1 | -1): void => {
    const { state } = useRadio.getState()
    if (!state) return
    const list = stepList(state)
    if (list.length === 0) return
    const at = list.findIndex((s) => s.id === state.station?.id)
    const next = at < 0 ? list[0] : list[(at + by + list.length) % list.length]
    if (next.id !== state.station?.id) radio.play(next)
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

export const stationPlace = (s: RadioStation): string =>
  [s.state, stationCountry(s)].filter(Boolean).join(', ')

/** One line under a station's name: where it is, what it plays, how good the stream is. */
export const stationFacts = (s: RadioStation): string =>
  [stationCountry(s), s.tags.slice(0, 2).join(', '), s.bitrate ? `${s.bitrate} kbps` : '']
    .filter(Boolean)
    .join(' · ')

export const statusText = (status: RadioStatus, hasStation: boolean): string =>
  !hasStation
    ? 'Pick a station to start'
    : status === 'playing'
      ? 'On air'
      : status === 'loading'
        ? 'Tuning in…'
        : status === 'error'
          ? 'This station is not answering. Try again, or pick another.'
          : 'Stopped'
