import { z } from 'zod'
import type {
  ClockCity,
  WeatherHour,
  WeatherLocation,
  WeatherReport,
  WeatherResult
} from '../../shared/types'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { getSettings } from '../store/settings'

// Weather and place search come from Open-Meteo, which needs no account or key.
// Only the place name being searched, or the coordinates of saved locations, are sent to it.

const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search'
const FORECAST = 'https://api.open-meteo.com/v1/forecast'
/** Hours shown for the rest of the day, and the gap between them. */
const HOUR_SLOTS = 6
const HOUR_STEP = 2

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`The weather service answered ${res.status}.`)
  return (await res.json()) as T
}

/** Places matching a typed name, best match first. */
export async function searchPlaces(query: string): Promise<WeatherLocation[]> {
  const name = query.trim()
  if (name.length < 2) return []
  const data = await getJson<{
    results?: {
      id: number
      name: string
      latitude: number
      longitude: number
      country?: string
      admin1?: string
      timezone?: string
    }[]
  }>(`${GEOCODE}?name=${encodeURIComponent(name)}&count=6&language=en&format=json`)
  return (data.results ?? []).map((r) => ({
    id: String(r.id),
    name: r.name,
    region: [r.admin1, r.country].filter((p) => p && p !== r.name).join(', ') || undefined,
    latitude: r.latitude,
    longitude: r.longitude,
    timezone: r.timezone
  }))
}

/** The place a name such as "Paris, France" most likely means. Throws when nothing matches. */
export async function findPlace(place: string): Promise<WeatherLocation> {
  // "Paris, France" is searched as "Paris"; the rest picks among the matches.
  const [name, ...rest] = place.split(',').map((p) => p.trim())
  const found = await searchPlaces(name)
  const hint = rest.join(' ').toLowerCase()
  const best = (hint && found.find((f) => f.region?.toLowerCase().includes(hint))) || found[0]
  if (!best) throw new Error(`No place found called "${place}".`)
  return best
}

interface Forecast {
  timezone: string
  current: {
    time: number
    temperature_2m: number
    apparent_temperature: number
    weather_code: number
    is_day: number
    wind_speed_10m: number
    relative_humidity_2m: number
  }
  hourly: {
    time: number[]
    temperature_2m: number[]
    weather_code: number[]
    precipitation_probability: (number | null)[]
    is_day: number[]
  }
  daily: {
    time: number[]
    weather_code: number[]
    cloud_cover_mean: (number | null)[]
    wind_speed_10m_max: number[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
    precipitation_probability_max: (number | null)[]
  }
}

export async function weatherFor(location: WeatherLocation): Promise<WeatherReport> {
  const fahrenheit = getSettings().weatherUnit === 'fahrenheit'
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current:
      'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,relative_humidity_2m',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,cloud_cover_mean,wind_speed_10m_max',
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: '7',
    temperature_unit: fahrenheit ? 'fahrenheit' : 'celsius',
    wind_speed_unit: fahrenheit ? 'mph' : 'kmh'
  })
  const f = await getJson<Forecast>(`${FORECAST}?${params}`)

  const hours: WeatherHour[] = []
  const first = f.hourly.time.findIndex((t) => t > f.current.time)
  for (
    let i = first;
    i >= 0 && i < f.hourly.time.length && hours.length < HOUR_SLOTS;
    i += HOUR_STEP
  ) {
    hours.push({
      at: f.hourly.time[i] * 1000,
      temperature: Math.round(f.hourly.temperature_2m[i]),
      code: f.hourly.weather_code[i],
      isDay: f.hourly.is_day[i] === 1,
      rainChance: f.hourly.precipitation_probability[i] ?? undefined
    })
  }

  return {
    location,
    timezone: f.timezone,
    unit: fahrenheit ? 'fahrenheit' : 'celsius',
    temperature: Math.round(f.current.temperature_2m),
    feelsLike: Math.round(f.current.apparent_temperature),
    code: f.current.weather_code,
    isDay: f.current.is_day === 1,
    wind: Math.round(f.current.wind_speed_10m),
    humidity: Math.round(f.current.relative_humidity_2m),
    high: Math.round(f.daily.temperature_2m_max[0]),
    low: Math.round(f.daily.temperature_2m_min[0]),
    rainChance: f.daily.precipitation_probability_max[0] ?? undefined,
    hours,
    days: f.daily.time.map((t, i) => ({
      at: t * 1000,
      code: f.daily.weather_code[i],
      high: Math.round(f.daily.temperature_2m_max[i]),
      low: Math.round(f.daily.temperature_2m_min[i]),
      rainChance: f.daily.precipitation_probability_max[i] ?? undefined,
      cloudCover: f.daily.cloud_cover_mean[i] ?? undefined,
      wind: Math.round(f.daily.wind_speed_10m_max[i])
    }))
  }
}

/** One result per saved location, in the saved order. A location that fails carries its error. */
export async function weatherPanel(): Promise<WeatherResult[]> {
  return Promise.all(
    getSettings().weatherLocations.map((location) =>
      weatherFor(location).catch((err) => ({
        location,
        error: err instanceof Error ? err.message : String(err)
      }))
    )
  )
}

/** Keeps only well-formed locations, so nothing odd from the window reaches the settings file. */
export function cleanLocations(input: unknown): WeatherLocation[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const out: WeatherLocation[] = []
  for (const l of input as Partial<WeatherLocation>[]) {
    if (
      typeof l?.id !== 'string' ||
      typeof l.name !== 'string' ||
      typeof l.latitude !== 'number' ||
      typeof l.longitude !== 'number' ||
      Math.abs(l.latitude) > 90 ||
      Math.abs(l.longitude) > 180 ||
      seen.has(l.id)
    ) {
      continue
    }
    seen.add(l.id)
    out.push({
      id: l.id,
      name: l.name.slice(0, 100),
      region: typeof l.region === 'string' ? l.region.slice(0, 100) : undefined,
      latitude: l.latitude,
      longitude: l.longitude
    })
  }
  return out.slice(0, 8)
}

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The world clock's cities as the window sent them: well-formed, real time zones, no repeats. */
export function cleanClockCities(input: unknown): ClockCity[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const out: ClockCity[] = []
  for (const c of input as Partial<ClockCity>[]) {
    if (
      typeof c?.id !== 'string' ||
      typeof c.name !== 'string' ||
      typeof c.timezone !== 'string' ||
      !isTimeZone(c.timezone) ||
      seen.has(c.id)
    ) {
      continue
    }
    seen.add(c.id)
    out.push({
      id: c.id,
      name: c.name.slice(0, 100),
      region: typeof c.region === 'string' ? c.region.slice(0, 100) : undefined,
      timezone: c.timezone
    })
  }
  return out.slice(0, 12)
}

// WMO weather codes, as Open-Meteo reports them.
export function describeWeather(code: number): string {
  if (code === 0) return 'Clear'
  if (code === 1) return 'Mostly clear'
  if (code === 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code === 45 || code === 48) return 'Fog'
  if (code >= 51 && code <= 57) return 'Drizzle'
  if (code >= 61 && code <= 67) return 'Rain'
  if (code >= 71 && code <= 77) return 'Snow'
  if (code >= 80 && code <= 82) return 'Showers'
  if (code === 85 || code === 86) return 'Snow showers'
  if (code >= 95) return 'Thunderstorm'
  return 'Unsettled'
}

export const weatherTools: ToolRecord = {
  weather_get: defineTool({
    description:
      "Get the current weather, today's forecast and the 7-day forecast. Give a place name for anywhere in the world, or leave it out for the locations the user saved on their weather card.",
    input: z.object({
      place: z.string().optional().describe('City or town, e.g. "Cape Town" or "Paris, France"')
    }),
    label: (i) => (i.place ? `Checking the weather in ${i.place}` : 'Checking the weather'),
    run: async (i) => {
      let locations = getSettings().weatherLocations
      if (i.place) locations = [await findPlace(i.place)]
      if (locations.length === 0) {
        throw new Error('No place was given and the user has not saved any weather locations.')
      }
      const reports = await Promise.all(locations.map(weatherFor))
      return reports.map((r) => ({
        place: [r.location.name, r.location.region].filter(Boolean).join(', '),
        unit: r.unit,
        now: {
          temperature: r.temperature,
          feelsLike: r.feelsLike,
          conditions: describeWeather(r.code)
        },
        today: { high: r.high, low: r.low, chanceOfRainPercent: r.rainChance },
        windSpeed: `${r.wind} ${r.unit === 'fahrenheit' ? 'mph' : 'km/h'}`,
        humidityPercent: r.humidity,
        comingHours: r.hours.map((h) => ({
          time: new Date(h.at).toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: r.timezone
          }),
          temperature: h.temperature,
          conditions: describeWeather(h.code),
          chanceOfRainPercent: h.rainChance
        })),
        next7Days: r.days.map((d) => ({
          date: new Date(d.at).toLocaleDateString('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            timeZone: r.timezone
          }),
          conditions: describeWeather(d.code),
          high: d.high,
          low: d.low,
          chanceOfRainPercent: d.rainChance,
          cloudCoverPercent: d.cloudCover,
          maxWindSpeed: d.wind
        }))
      }))
    },
    summary: (out: unknown[]) => (out.length === 1 ? 'Forecast ready' : `${out.length} places`)
  })
}
