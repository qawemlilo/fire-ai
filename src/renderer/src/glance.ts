import { useCallback, useEffect, useState } from 'react'
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun
} from 'lucide-react'
import type { PanelResult } from '../../shared/types'
import { useApp } from './store'

// What the left column's cards and the landing screen both need to show the day at a glance:
// loading a panel's data, reading clocks in other time zones, and how a kind of weather looks.

export const REFRESH_MS = 5 * 60_000

/** Loads a card's data, reloads on a timer and when accounts change. */
export function useCardData<T>(load: () => Promise<PanelResult<T>>): {
  result: PanelResult<T> | null
  loading: boolean
  reload: () => void
} {
  const version = useApp((s) => s.panelsVersion)
  const [result, setResult] = useState<PanelResult<T> | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchNow = useCallback(
    () =>
      load()
        .then(setResult)
        .catch((err) => setResult({ ok: false, reason: 'error', message: String(err) }))
        .finally(() => setLoading(false)),
    [load]
  )

  const reload = useCallback(() => {
    setLoading(true)
    void fetchNow()
  }, [fetchNow])

  useEffect(() => {
    void fetchNow()
    const timer = setInterval(() => void fetchNow(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [fetchNow, version])

  return { result, loading, reload }
}

export const time = (iso: string): string =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

// WMO weather codes, as the weather service reports them.
export type Tone = 'sun' | 'moon' | 'cloud' | 'rain' | 'snow' | 'storm'

/** The colour for a kind of sky; the values are in main.css. */
export const toneColor = (tone: Tone): string => `var(--wx-${tone})`

export function weatherLook(
  code: number,
  isDay: boolean
): { label: string; Icon: typeof Sun; tone: Tone } {
  if (code === 0) return { label: 'Clear', Icon: isDay ? Sun : Moon, tone: isDay ? 'sun' : 'moon' }
  if (code === 1)
    return { label: 'Mostly clear', Icon: isDay ? Sun : Moon, tone: isDay ? 'sun' : 'moon' }
  if (code === 2)
    return {
      label: 'Partly cloudy',
      Icon: isDay ? CloudSun : CloudMoon,
      tone: isDay ? 'sun' : 'moon'
    }
  if (code === 3) return { label: 'Overcast', Icon: Cloud, tone: 'cloud' }
  if (code === 45 || code === 48) return { label: 'Fog', Icon: CloudFog, tone: 'cloud' }
  if (code >= 51 && code <= 57) return { label: 'Drizzle', Icon: CloudDrizzle, tone: 'rain' }
  if (code >= 61 && code <= 67) return { label: 'Rain', Icon: CloudRain, tone: 'rain' }
  if (code >= 71 && code <= 77) return { label: 'Snow', Icon: CloudSnow, tone: 'snow' }
  if (code >= 80 && code <= 82) return { label: 'Showers', Icon: CloudRain, tone: 'rain' }
  if (code === 85 || code === 86) return { label: 'Snow showers', Icon: CloudSnow, tone: 'snow' }
  if (code >= 95) return { label: 'Thunderstorm', Icon: CloudLightning, tone: 'storm' }
  return { label: 'Unsettled', Icon: Cloud, tone: 'cloud' }
}

/** The current time, updated when the minute turns over. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = (): void => {
      setNow(new Date())
      // Just past the next minute; also catches up after the computer wakes from sleep.
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50)
    }
    timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50)
    const onShow = (): void => {
      if (!document.hidden) setNow(new Date())
    }
    document.addEventListener('visibilitychange', onShow)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [])
  return now
}

/** The clock reading in a time zone, as a UTC timestamp of the same wall time. */
export function wallTime(at: Date, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric'
  }).formatToParts(at)
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value)
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'))
}

/** What to show for a city: its time, whether it is daytime, and how it compares with here. */
export function clockReading(
  now: Date,
  timeZone: string
): { time: string; isDay: boolean; note: string } | null {
  try {
    const there = wallTime(now, timeZone)
    const here = wallTime(now)
    const minutes = Math.round((there - here) / 60_000)
    const hours = Math.floor(Math.abs(minutes) / 60)
    const rest = Math.abs(minutes) % 60
    const gap = [hours > 0 && `${hours} h`, rest > 0 && `${rest} min`].filter(Boolean).join(' ')
    const difference = minutes === 0 ? 'Same time' : `${gap} ${minutes > 0 ? 'ahead' : 'behind'}`
    const days = Math.round(
      (Math.floor(there / 86_400_000) * 86_400_000 - Math.floor(here / 86_400_000) * 86_400_000) /
        86_400_000
    )
    const day = days === 0 ? 'Today' : days > 0 ? 'Tomorrow' : 'Yesterday'
    const hour = new Date(there).getUTCHours()
    return {
      time: now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone }),
      isDay: hour >= 6 && hour < 18,
      note: `${day} · ${difference}`
    }
  } catch {
    // A time zone this system does not know.
    return null
  }
}

export function ago(at: number): string {
  const minutes = Math.max(1, Math.round((Date.now() - at) / 60_000))
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'Yesterday' : `${days} days ago`
}
