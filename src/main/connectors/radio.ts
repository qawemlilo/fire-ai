import { z } from 'zod'
import type { RadioLibrary, RadioStation } from '../../shared/types'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import {
  addLibrary,
  addStation,
  checkStream,
  editStation,
  findStation,
  isOwnStation,
  playStation,
  radioState,
  refreshLibraries,
  refreshLibrary,
  removeLibrary,
  removeStation,
  searchStations,
  setRadioMode,
  setRadioPlaying,
  sleepRadio,
  toggleFavourite,
  updateRadio
} from '../radio'

// The radio, for the assistant: the libraries the station list is drawn from, with ways to add
// one by its address, update them and remove one; and the user's own stations, with ways to add
// one, change where its sound comes from, remove it and play it.
// Everything here stays inside the app, so nothing asks for approval first.

/** A station as the model sees it. */
const told = (s: RadioStation): Record<string, unknown> => ({
  id: s.id,
  name: s.name,
  streamUrl: s.url,
  website: s.homepage,
  logoUrl: s.favicon,
  country: s.country || undefined,
  genres: s.tags.length ? s.tags : undefined,
  // One the user typed in themselves, rather than one from the directory.
  addedByHand: isOwnStation(s) || undefined
})

/** What to tell the model about a stream address just saved: whether it answers with sound. */
async function streamNote(url: string): Promise<Record<string, unknown>> {
  const check = await checkStream(url)
  return check.ok
    ? { streamAnswers: true }
    : {
        streamAnswers: false,
        warning: `Saved, but the stream address did not check out: ${check.reason} Tell the user, and offer to look for another address.`
      }
}

const address = (what: string): z.ZodString =>
  z.string().describe(`${what}, starting with http:// or https://`)

/** A library as the model sees it. */
const toldLibrary = (l: RadioLibrary): Record<string, unknown> => ({
  id: l.id,
  name: l.name,
  address: l.url,
  country: l.country || 'any',
  switchedOn: l.enabled,
  stations: l.count,
  lastUpdated: l.updatedAt ? new Date(l.updatedAt).toISOString() : 'never',
  lastUpdateFailed: l.error
})

export const radioTools: ToolRecord = {
  radio_libraries: defineTool({
    description:
      "List the radio's station libraries (also called feeds or sources): the addresses, added by the user, that the station list is drawn from besides the built-in Radio Browser directory. Gives each one's id, address, station count and when it was last updated.",
    input: z.object({}),
    label: () => 'Reading the radio libraries',
    run: async () => radioState().libraries.map(toldLibrary),
    summary: (out: unknown[]) => `${out.length} librar${out.length === 1 ? 'y' : 'ies'}`
  }),

  radio_add_library: defineTool({
    description:
      "Add a station library (feed) to the radio from a web address that lists stations: a page with links to streams (for example a radiofeeds.co.uk listing such as https://www.radiofeeds.co.uk/query.asp?genre=Hip+Hop), an .m3u or .pls playlist, or a JSON list of stations. The app reads the address and the stations found join the radio's station list. Fails if no stations are found there. Remove tracking parameters such as utm_source from the address first.",
    input: z.object({
      address: address('The address that lists the stations'),
      name: z.string().optional().describe("A short name; the page's title is used otherwise"),
      country: z
        .string()
        .optional()
        .describe(
          'Two-letter code (e.g. "GB") if all its stations are in one country; they then show for that country only. Leave out for stations from anywhere.'
        )
    }),
    label: (i) =>
      `Adding a station library from ${i.address.replace(/^https?:\/\//, '').split('/')[0]}`,
    run: async (i) => ({
      added: toldLibrary(await addLibrary({ url: i.address, name: i.name, country: i.country }))
    }),
    summary: (out: { added: { name: string; stations: number } }) =>
      `Added ${out.added.name}: ${out.added.stations} stations`
  }),

  radio_update_libraries: defineTool({
    description:
      "Update the radio's station libraries: read their addresses again so new stations and changed streams are picked up. Give an id from radio_libraries to update one, or leave it out to update all that are switched on.",
    input: z.object({ id: z.string().optional().describe('A library id; leave out for all') }),
    label: () => 'Updating the radio libraries',
    run: async (i) => {
      const updated = i.id ? [await refreshLibrary(i.id)] : await refreshLibraries()
      return { libraries: updated.map(toldLibrary) }
    },
    summary: (out: { libraries: { lastUpdateFailed?: string }[] }) => {
      const failed = out.libraries.filter((l) => l.lastUpdateFailed).length
      return failed ? `${failed} could not be updated` : 'Updated'
    }
  }),

  radio_remove_library: defineTool({
    description:
      'Remove a station library from the radio. Stations the user kept from it stay. Get the id from radio_libraries.',
    input: z.object({ id: z.string().describe("The library's id, from radio_libraries") }),
    label: () => 'Removing a radio library',
    run: async (i) => {
      const name = radioState().libraries.find((l) => l.id === i.id)?.name
      if (!removeLibrary(i.id)) throw new Error('There is no such library.')
      return { removed: name }
    },
    summary: (out: { removed?: string }) => `Removed ${out.removed ?? 'the library'}`
  }),

  radio_stations: defineTool({
    description:
      "List the radio stations the user keeps (their favourites) with each one's id and stream address (its feed), and say what is tuned in now. Use it to find a station's id before changing, removing or playing it.",
    input: z.object({}),
    label: () => 'Reading the radio stations',
    run: async () => {
      const s = radioState()
      return {
        tunedIn: s.station ? { ...told(s.station), playing: s.playing } : null,
        stations: s.favourites.map(told)
      }
    },
    summary: (out: { stations: unknown[] }) =>
      `${out.stations.length} station${out.stations.length === 1 ? '' : 's'}`
  }),

  radio_search: defineTool({
    description:
      "Search for internet radio stations by name, genre or country, in the public directory (radio-browser.info) and in the user's station libraries. A library with a country only joins searches for that country, so give the country when you know it. Gives each station an id that radio_add_station and radio_play accept during this session.",
    input: z.object({
      name: z.string().optional().describe('Part of the station\'s name, e.g. "BBC Radio 4"'),
      genre: z.string().optional().describe('A genre tag, e.g. "jazz" or "news"'),
      country: z.string().optional().describe('Two-letter country code, e.g. "ZA" or "GB"')
    }),
    label: (i) => `Searching radio stations${i.name ? ` for "${i.name}"` : ''}`,
    run: async (i) => {
      const found = await searchStations({ name: i.name, tag: i.genre, country: i.country })
      return found.slice(0, 15).map((s) => ({ ...told(s), bitrateKbps: s.bitrate }))
    },
    summary: (out: unknown[]) => `${out.length} station${out.length === 1 ? '' : 's'}`
  }),

  radio_add_station: defineTool({
    description:
      "Add a radio station to the user's stations. Either give the id of a station found with radio_search, or give a name and the address of its audio stream for a station that is not in the directory. The address must be the stream itself (or a .m3u or .pls playlist naming it), not the station's web page.",
    input: z.object({
      id: z.string().optional().describe('The id of a station from radio_search'),
      name: z.string().optional().describe('The name to show, when adding by stream address'),
      streamUrl: address('The address of the audio stream').optional(),
      website: address("The station's website").optional(),
      logoUrl: address('The address of a logo picture').optional()
    }),
    label: (i) => `Adding ${i.name ?? 'a station'} to the radio`,
    run: async (i) => {
      const station = i.id
        ? addStation({ id: i.id })
        : addStation({ name: i.name, url: i.streamUrl, homepage: i.website, favicon: i.logoUrl })
      return { added: told(station), ...(await streamNote(station.url)) }
    },
    summary: (out: { added: { name: string } }) => `Added ${out.added.name}`
  }),

  radio_update_station: defineTool({
    description:
      "Change one of the user's radio stations: the address its sound comes from (its feed), its name, its website or its logo. Only what is given changes. Get the id from radio_stations. If the station is playing, it carries on from the new address.",
    input: z.object({
      id: z.string().describe("The station's id, from radio_stations"),
      name: z.string().optional(),
      streamUrl: address('The new address of the audio stream').optional(),
      website: z.string().optional().describe('The website; an empty string removes it'),
      logoUrl: z.string().optional().describe('The logo picture; an empty string removes it')
    }),
    label: (i) =>
      `Updating ${findStation(i.id)?.name ?? 'a radio station'}${i.streamUrl ? "'s stream" : ''}`,
    run: async (i) => {
      const station = editStation(i.id, {
        name: i.name,
        url: i.streamUrl,
        homepage: i.website,
        favicon: i.logoUrl
      })
      return { updated: told(station), ...(i.streamUrl ? await streamNote(station.url) : {}) }
    },
    summary: (out: { updated: { name: string } }) => `Updated ${out.updated.name}`
  }),

  radio_remove_station: defineTool({
    description: "Remove a station from the user's radio stations. Get the id from radio_stations.",
    input: z.object({ id: z.string().describe("The station's id, from radio_stations") }),
    label: (i) => `Removing ${findStation(i.id)?.name ?? 'a station'} from the radio`,
    run: async (i) => {
      const name = findStation(i.id)?.name
      if (!removeStation(i.id)) throw new Error("That station is not among the user's stations.")
      return { removed: name }
    },
    summary: (out: { removed?: string }) => `Removed ${out.removed ?? 'the station'}`
  }),

  radio_play: defineTool({
    description:
      'Play a radio station in the app, by its id from radio_stations or radio_search, or stop the radio.',
    input: z.object({
      id: z.string().optional().describe("The station's id; leave out when stopping"),
      stop: z.boolean().optional().describe('True to stop the radio instead')
    }),
    label: (i) =>
      i.stop ? 'Stopping the radio' : `Playing ${findStation(i.id ?? '')?.name ?? 'a station'}`,
    run: async (i) => {
      if (i.stop) {
        setRadioPlaying(false)
        return { stopped: true }
      }
      const station = i.id ? findStation(i.id) : undefined
      if (!station) throw new Error('That station is not known. Look it up again.')
      const s = radioState()
      // A radio that was put away comes out small, so the chat keeps its place.
      if (s.mode === 'closed') setRadioMode(s.dock)
      playStation(station)
      return { playing: station.name }
    },
    summary: (out: { playing?: string }) => (out.playing ? `Playing ${out.playing}` : 'Stopped')
  }),

  radio_now: defineTool({
    description:
      "What the app's radio is doing: the station tuned in and whether it is playing, the volume, the sleep timer, the favourites and the stations played lately, each with its id.",
    input: z.object({}),
    label: () => 'Checking the radio',
    run: async () => {
      const s = radioState()
      const brief = (st: { id: string; name: string; country: string }): unknown => ({
        id: st.id,
        name: st.name,
        country: st.country
      })
      return {
        station: s.station ? brief(s.station) : null,
        playing: s.playing,
        volumePercent: Math.round(s.volume * 100),
        stopsAt: s.sleepAt ? new Date(s.sleepAt).toISOString() : null,
        favourites: s.favourites.map(brief),
        playedLately: s.recent.slice(0, 15).map(brief)
      }
    },
    summary: (out: { station: { name: string } | null; playing: boolean }) =>
      out.station
        ? `${out.station.name}, ${out.playing ? 'playing' : 'stopped'}`
        : 'Nothing tuned in'
  }),

  radio_control: defineTool({
    description:
      "Work the app's radio: start the tuned-in station again, set the volume, set or cancel the sleep timer, and add a station to the favourites or take it off. To stop it or play another station use radio_play.",
    input: z.object({
      resume: z.boolean().optional().describe('True to play the station that is tuned in'),
      volumePercent: z.number().min(0).max(100).optional(),
      sleepMinutes: z
        .number()
        .min(0)
        .max(720)
        .optional()
        .describe('Stop the radio after this many minutes; 0 cancels the timer'),
      favourite: z
        .object({ id: z.string().describe("The station's id"), on: z.boolean() })
        .optional()
    }),
    label: () => 'Working the radio',
    run: async (i) => {
      if (i.favourite) {
        const station = findStation(i.favourite.id)
        if (!station) throw new Error('That station is not known. Look it up again.')
        const is = radioState().favourites.some((f) => f.id === station.id)
        if (is !== i.favourite.on) toggleFavourite(station)
      }
      if (i.volumePercent !== undefined) updateRadio({ volume: i.volumePercent / 100 })
      if (i.resume) {
        const s = radioState()
        if (!s.station) throw new Error('No station is tuned in. Play one with radio_play.')
        if (s.mode === 'closed') setRadioMode(s.dock)
        setRadioPlaying(true)
      }
      if (i.sleepMinutes !== undefined) sleepRadio(i.sleepMinutes)
      const s = radioState()
      return {
        station: s.station?.name ?? null,
        playing: s.playing,
        volumePercent: Math.round(s.volume * 100),
        stopsAt: s.sleepAt ? new Date(s.sleepAt).toISOString() : null,
        favourites: s.favourites.map((f) => f.name)
      }
    },
    summary: () => 'Done'
  })
}
