import { z } from 'zod'
import { BUILT_IN_THEMES, DEFAULT_THEME_ID } from '../../shared/themes'
import { randomUUID } from 'crypto'
import {
  muteId,
  UPDATE_KINDS,
  type AppPlace,
  type FeedCard,
  type MailRule,
  type Settings
} from '../../shared/types'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { feedChanged, navigate, settingsChanged } from '../feed'
import { cleanMailRule, describeRule, MAX_MAIL_RULES } from '../mailSort'
import {
  dismissFeedCard,
  dismissFeedOrigin,
  getProject,
  listFeed,
  listProjectFiles,
  listProjects,
  listTodos,
  record,
  setFeedCardProject
} from '../store/db'
import { getSettings, updateSettings } from '../store/settings'
import { installWallpaper, listWallpapers } from '../wallpapers'
import { radioState, setRadioMode } from '../radio'
import {
  cleanNewsFeeds,
  cleanNewsHidden,
  findNewsSource,
  MAX_NEWS_FEEDS,
  recentPublishers,
  voteOnStory
} from './news'
import { projectNamed } from './projects'
import { cleanClockCities, cleanLocations, findPlace } from './weather'

// The parts of the app's own window the assistant can read and change: the world clock, the
// weather card's places, the Updates tab, the headlines card's feeds and how the app looks.
// All of it lives inside the app and is easy to put back, so these need no approval step.

const MAX_CITIES = 12
const MAX_PLACES = 8

/** Saves settings the assistant changed and has the windows draw them. */
function save(patch: Partial<Settings>): void {
  updateSettings(patch)
  settingsChanged()
}

const placeName = (p: { name: string; region?: string }): string =>
  [p.name, p.region].filter(Boolean).join(', ')

/** The one of `items` the user means by a name or an id, or an error naming what there is. */
function pick<T extends { id: string; name: string }>(items: T[], wanted: string, what: string): T {
  const text = wanted.trim().toLowerCase()
  const found =
    items.find((i) => i.id === wanted || i.name.toLowerCase() === text) ??
    items.find((i) => i.name.toLowerCase().includes(text))
  if (found) return found
  throw new Error(
    items.length === 0
      ? `There are no ${what} yet.`
      : `No ${what} by that name. There are: ${items.map((i) => i.name).join(', ')}.`
  )
}

function clockView(): unknown[] {
  const now = new Date()
  return getSettings().clockCities.map((c) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: c.timezone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'longOffset'
    }).formatToParts(now)
    const offset = parts.find((p) => p.type === 'timeZoneName')?.value ?? ''
    return {
      city: placeName(c),
      timeZone: c.timezone,
      utcOffset: offset,
      timeNow: parts
        .filter((p) => p.type !== 'timeZoneName')
        .map((p) => p.value)
        .join('')
        .trim()
    }
  })
}

const cardView = (c: FeedCard): unknown => ({
  id: c.id,
  from: c.source,
  sender: c.meta,
  title: c.title,
  summary: c.body.slice(0, 600),
  received: new Date(c.at).toISOString(),
  project: c.projectId ? getProject(c.projectId)?.title : undefined,
  asksSomethingOfTheUser: c.todo ? c.todo.title : undefined,
  attachments: c.attachments?.length ? c.attachments.map((a) => a.name) : undefined,
  links: c.actions.filter((a) => a.kind === 'open').map((a) => a.value)
})

function appearanceView(): unknown {
  const s = getSettings()
  return {
    lightOrDark: s.theme,
    colourTheme: s.themeId,
    colourThemes: [
      { id: DEFAULT_THEME_ID, name: 'FireAI (the original; follows lightOrDark)' },
      ...[...BUILT_IN_THEMES, ...s.customThemes].map((t) => ({
        id: t.id,
        name: t.name,
        dark: t.dark
      }))
    ],
    wallpaper: s.wallpaper || 'none',
    wallpaperDimPercent: s.wallpaperDim,
    wallpapers: listWallpapers().map((w) => ({ file: w.file, name: w.name, by: w.author }))
  }
}

export const appTools: ToolRecord = {
  projects_list: defineTool({
    description:
      "List the user's projects in the app: each one's title, what it is about, which parts it has switched on (To Do lists, board, shopping, GitHub, knowledge base) and how many tasks are open. how many files its knowledge base holds, and whether it has servers and code on this Mac. Read this before working across projects, to see which have what.",
    input: z.object({}),
    label: () => 'Reading the projects',
    run: async () => {
      const open = listTodos().filter((t) => !t.doneAt)
      return listProjects().map((p) => ({
        title: p.title,
        about: p.description || undefined,
        parts: p.features,
        repository: p.github,
        website: p.productionUrl,
        servers: (['staging', 'production'] as const).filter((e) => p[e]),
        codeOnThisMac: Boolean(p.localRepo),
        knowledgeFiles: listProjectFiles(p.id).length,
        openTasks: open.filter((t) => t.projectId === p.id).length
      }))
    },
    summary: (out: unknown[]) => `${out.length} project${out.length === 1 ? '' : 's'}`
  }),

  world_clock_list: defineTool({
    description:
      "List the cities on the app's world clock card, with the time in each right now and its offset from UTC.",
    input: z.object({}),
    label: () => 'Reading the world clock',
    run: async () => clockView(),
    summary: (out: unknown[]) => `${out.length} ${out.length === 1 ? 'city' : 'cities'}`
  }),

  world_clock_add: defineTool({
    description: "Add a city to the app's world clock card.",
    input: z.object({
      city: z.string().min(2).describe('City or town, e.g. "Tokyo" or "Perth, Australia"')
    }),
    label: (i) => `Adding ${i.city} to the world clock`,
    run: async (i) => {
      const place = await findPlace(i.city)
      if (!place.timezone) throw new Error(`The time zone of ${place.name} is not known.`)
      const cities = getSettings().clockCities
      if (cities.some((c) => c.id === place.id)) {
        throw new Error(`${placeName(place)} is already on the world clock.`)
      }
      if (cities.length >= MAX_CITIES) {
        throw new Error(`The world clock holds ${MAX_CITIES} cities. Remove one first.`)
      }
      save({
        clockCities: cleanClockCities([...cities, { ...place, timezone: place.timezone }])
      })
      return { status: 'Added', city: placeName(place), timeZone: place.timezone }
    },
    summary: (out: { city: string }) => `Added ${out.city}`
  }),

  world_clock_remove: defineTool({
    description: "Take a city off the app's world clock card.",
    input: z.object({ city: z.string().min(1).describe('The city, as world_clock_list names it') }),
    label: (i) => `Removing ${i.city} from the world clock`,
    run: async (i) => {
      const cities = getSettings().clockCities
      const gone = pick(cities, i.city.split(',')[0], 'cities on the world clock')
      save({ clockCities: cities.filter((c) => c.id !== gone.id) })
      return { status: 'Removed', city: placeName(gone) }
    },
    summary: (out: { city: string }) => `Removed ${out.city}`
  }),

  weather_card: defineTool({
    description:
      "Change the app's weather card: add a place to it, take one off, or switch between Celsius and Fahrenheit. With nothing given, lists the places on the card. For the forecast itself use weather_get.",
    input: z.object({
      add: z.string().min(2).optional().describe('Place to add, e.g. "Durban" or "Paris, France"'),
      remove: z.string().optional().describe('Place to take off, as the card names it'),
      unit: z.enum(['celsius', 'fahrenheit']).optional()
    }),
    label: (i) =>
      i.add
        ? `Adding ${i.add} to the weather card`
        : i.remove
          ? `Removing ${i.remove} from the weather card`
          : i.unit
            ? `Switching the weather to ${i.unit}`
            : 'Reading the weather card',
    run: async (i) => {
      let places = getSettings().weatherLocations
      const patch: Partial<Settings> = {}
      if (i.remove) {
        const gone = pick(places, i.remove.split(',')[0], 'places on the weather card')
        places = places.filter((p) => p.id !== gone.id)
        patch.weatherLocations = places
      }
      if (i.add) {
        const place = await findPlace(i.add)
        if (places.some((p) => p.id === place.id)) {
          throw new Error(`${placeName(place)} is already on the weather card.`)
        }
        if (places.length >= MAX_PLACES) {
          throw new Error(`The weather card holds ${MAX_PLACES} places. Remove one first.`)
        }
        places = cleanLocations([...places, place])
        patch.weatherLocations = places
      }
      if (i.unit) patch.weatherUnit = i.unit
      if (Object.keys(patch).length > 0) save(patch)
      return { places: places.map(placeName), unit: getSettings().weatherUnit }
    },
    summary: (out: { places: string[] }) =>
      `${out.places.length} place${out.places.length === 1 ? '' : 's'}`
  }),

  updates_list: defineTool({
    description:
      "List the cards waiting in the app's Updates tab: new emails, GitHub activity, calendar events, reminders that went off and drafts, newest first. Use it to say what is new, or to find a card's id before clearing it.",
    input: z.object({
      from: z.enum(['gmail', 'github', 'calendar', 'draft', 'reminder']).optional(),
      query: z.string().max(200).optional().describe('Words to look for in the sender or title')
    }),
    label: () => 'Reading the updates',
    run: async (i) => {
      const words = (i.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      return listFeed()
        .filter((c) => !i.from || c.source === i.from)
        .filter((c) => {
          const text = `${c.meta ?? ''} ${c.title}`.toLowerCase()
          return words.every((w) => text.includes(w))
        })
        .reverse()
        .slice(0, 60)
        .map(cardView)
    },
    summary: (out: unknown[]) => `${out.length} update${out.length === 1 ? '' : 's'}`
  }),

  updates_clear: defineTool({
    description:
      "Clear cards from the app's Updates tab by id (from updates_list). This only puts the cards away; the emails and other things they are about are untouched. Clear only the cards the user asked to have cleared.",
    input: z.object({ ids: z.array(z.string()).min(1).max(100) }),
    label: (i) => `Clearing ${i.ids.length} update${i.ids.length === 1 ? '' : 's'}`,
    run: async (i) => {
      const waiting = new Set(listFeed().map((c) => c.id))
      const ids = i.ids.filter((id) => waiting.has(id))
      if (ids.length === 0) throw new Error('None of those cards is waiting. List them again.')
      for (const id of ids) dismissFeedCard(id)
      feedChanged()
      return { cleared: ids.length }
    },
    summary: (out: { cleared: number }) => `${out.cleared} cleared`
  }),

  updates_mute: defineTool({
    description:
      "Stop update cards from where a card came from (an email sender, a repository, a recurring event), by the card's id from updates_list. That card and the others from there are cleared and no new ones arrive. For an email sender, subjectStartsWith mutes only their emails whose subject starts that way. The user can unmute in Settings > Updates.",
    input: z.object({
      id: z.string(),
      subjectStartsWith: z.string().max(200).optional()
    }),
    label: () => 'Muting where an update came from',
    run: async (i) => {
      const card = listFeed().find((c) => c.id === i.id)
      if (!card) throw new Error('That card is not waiting. List the updates again.')
      if (!card.origin)
        throw new Error('Cards of this kind have nothing to mute. Clear it instead.')
      const start = (i.subjectStartsWith ?? '').replace(/\s+/g, ' ').trim()
      const origin = dismissFeedOrigin(card.id, start)
      const muted = getSettings().mutedOrigins
      if (origin && !muted.some((m) => muteId(m) === muteId(origin))) {
        save({ mutedOrigins: [...muted, origin] })
      }
      feedChanged()
      return { status: 'Muted', what: card.origin.name, onlySubjectsStarting: start || undefined }
    },
    summary: (out: { what: string }) => `Muted ${out.what}`
  }),

  mail_rules: defineTool({
    description:
      "Read or change how new email is sorted for the Updates tab. By itself the app calls an email a newsletter when it carries an unsubscribe header (mail sent to a list of subscribers), unless its subject or its sender's mailbox shows it is about the user's own account: invoices, receipts, statements, payments, orders, bookings, passwords and security notices. Newsletters get no update card while newsletters are skipped (app_settings). A rule of the user's overrides this for the mail it matches: by sender (an address, or @domain for everyone at a domain), by words in the subject, or both. A rule says whether such mail is a newsletter, what kind of update it is, or both; the newest matching rule wins. With nothing given, lists the rules. Rules apply to mail that arrives from then on; gmail_search shows how any message is sorted now and why.",
    input: z.object({
      add: z
        .object({
          from: z.string().max(200).optional().describe('billing@example.com, or @example.com'),
          subjectContains: z.string().max(200).optional(),
          newsletter: z
            .boolean()
            .optional()
            .describe('false always gives such mail a card; true treats it as a newsletter'),
          kind: z.enum(UPDATE_KINDS).optional().describe('What such mail is, e.g. invoice')
        })
        .optional(),
      remove: z.string().optional().describe('Id of the rule to delete, from this tool’s list')
    }),
    label: (i) =>
      i.add
        ? 'Adding a rule for sorting mail'
        : i.remove
          ? 'Removing a mail rule'
          : 'Reading the mail rules',
    run: async (i) => {
      let rules = getSettings().mailRules
      const before = rules
      if (i.remove) {
        if (!rules.some((r) => r.id === i.remove)) {
          throw new Error('No rule with that id. Read the list first.')
        }
        rules = rules.filter((r) => r.id !== i.remove)
      }
      if (i.add) {
        const rule = cleanMailRule({ ...i.add, subject: i.add.subjectContains })
        // A new rule for the same mail takes the place of the old one.
        const same = (r: MailRule): boolean => r.from === rule.from && r.subject === rule.subject
        rules = [{ id: randomUUID().slice(0, 8), ...rule }, ...rules.filter((r) => !same(r))]
        if (rules.length > MAX_MAIL_RULES) {
          throw new Error(`There can be ${MAX_MAIL_RULES} rules. Remove one first.`)
        }
      }
      if (rules !== before) save({ mailRules: rules })
      return {
        rules: rules.map((r) => ({
          id: r.id,
          for: describeRule(r),
          newsletter: r.newsletter,
          kind: r.kind
        })),
        newslettersAreSkipped: getSettings().skipNewsletters
      }
    },
    summary: (out: { rules: unknown[] }) =>
      `${out.rules.length} rule${out.rules.length === 1 ? '' : 's'}`
  }),

  updates_file: defineTool({
    description:
      "File an update card under one of the user's projects, by the card's id from updates_list, so it shows in that project's updates. Leave the project out to take the card out of its project.",
    input: z.object({
      id: z.string(),
      project: z.string().optional().describe('The title of the project')
    }),
    label: (i) =>
      i.project ? `Filing an update under ${i.project}` : 'Taking an update out of its project',
    run: async (i) => {
      const project = i.project ? projectNamed(i.project) : null
      if (!setFeedCardProject(i.id, project?.id ?? null)) {
        throw new Error('That card is not waiting. List the updates again.')
      }
      record(
        'card.filed',
        project
          ? `Filed a card under the project "${project.title}"`
          : 'Took a card out of its project',
        { cardId: i.id, projectId: project?.id ?? null }
      )
      feedChanged()
      return { status: project ? `Filed under ${project.title}` : 'Taken out of its project' }
    },
    summary: (out: { status: string }) => out.status
  }),

  news_tune: defineTool({
    description:
      "Shape what the app's headlines show: give a story a thumbs up or down (which shows more or less of its publisher), leave a publisher out of the headlines altogether, or let one back in. A story is named by its address from news_get.",
    input: z.object({
      vote: z
        .object({ url: z.string(), thumbs: z.enum(['up', 'down', 'none']) })
        .optional()
        .describe('none takes a vote back'),
      hidePublisher: z.string().max(120).optional().describe('As the headlines name it'),
      showPublisher: z.string().max(120).optional()
    }),
    label: (i) =>
      i.vote
        ? 'Voting on a story'
        : i.hidePublisher
          ? `Leaving ${i.hidePublisher} out of the headlines`
          : i.showPublisher
            ? `Letting ${i.showPublisher} back into the headlines`
            : 'Reading the news preferences',
    run: async (i) => {
      if (i.vote) {
        try {
          voteOnStory(i.vote.url, i.vote.thumbs === 'up' ? 1 : i.vote.thumbs === 'down' ? -1 : 0)
        } catch {
          throw new Error(
            'That story is not among the headlines loaded. Get them with news_get first.'
          )
        }
      }
      let hidden = getSettings().newsHidden
      const same = (a: string, b: string): boolean =>
        a.trim().toLowerCase() === b.trim().toLowerCase()
      if (i.hidePublisher && !hidden.some((h) => same(h, i.hidePublisher!))) {
        // Spelt as the headlines spell it, when it is one of theirs.
        const known = recentPublishers().find((p) => same(p, i.hidePublisher!))
        hidden = [...hidden, known ?? i.hidePublisher.trim()]
      }
      if (i.showPublisher) hidden = hidden.filter((h) => !same(h, i.showPublisher!))
      if (hidden !== getSettings().newsHidden) save({ newsHidden: cleanNewsHidden(hidden) })
      else if (i.vote) settingsChanged()
      const votes = Object.values(getSettings().newsVotes.publishers)
      return {
        publishersLeftOut: getSettings().newsHidden,
        votesByPublisher: votes.map((v) => ({
          publisher: v.name,
          up: Math.round(v.up * 10) / 10,
          down: Math.round(v.down * 10) / 10
        }))
      }
    },
    summary: () => 'Done'
  }),

  app_settings: defineTool({
    description:
      "Read or change the app's everyday settings: how often it checks for new mail, GitHub activity and events, whether new emails get an AI summary, whether newsletters get update cards, whether you start on emails before being asked, whether the headlines work out the user's interests by themselves, and when the landing screen shows. With nothing given, reads them. The AI provider, model, keys and accounts are changed by the user in Settings.",
    input: z.object({
      checkEveryMinutes: z
        .number()
        .int()
        .min(0)
        .max(1440)
        .optional()
        .describe('0 turns the background checks off'),
      summariseEmails: z.boolean().optional(),
      skipNewsletters: z.boolean().optional(),
      startOnEmailsUnasked: z.boolean().optional().describe('Needs summariseEmails'),
      headlinesFollowInterests: z.boolean().optional(),
      landingScreenAtLaunch: z.boolean().optional(),
      landingScreenAfterIdleMinutes: z
        .number()
        .int()
        .min(0)
        .max(240)
        .optional()
        .describe('0 means it never comes back by itself')
    }),
    label: (i) => (Object.keys(i).length > 0 ? 'Changing the settings' : 'Reading the settings'),
    run: async (i) => {
      const patch: Partial<Settings> = {}
      if (i.checkEveryMinutes !== undefined) patch.checkMinutes = i.checkEveryMinutes
      if (i.summariseEmails !== undefined) patch.aiSummaries = i.summariseEmails
      if (i.skipNewsletters !== undefined) patch.skipNewsletters = i.skipNewsletters
      if (i.startOnEmailsUnasked !== undefined) patch.proactive = i.startOnEmailsUnasked
      if (i.headlinesFollowInterests !== undefined) patch.newsAuto = i.headlinesFollowInterests
      if (i.landingScreenAtLaunch !== undefined) patch.landingOnLaunch = i.landingScreenAtLaunch
      if (i.landingScreenAfterIdleMinutes !== undefined) {
        patch.landingIdleMinutes = i.landingScreenAfterIdleMinutes
      }
      if (Object.keys(patch).length > 0) save(patch)
      const s = getSettings()
      return {
        checkEveryMinutes: s.checkMinutes,
        summariseEmails: s.aiSummaries,
        skipNewsletters: s.skipNewsletters,
        startOnEmailsUnasked: s.proactive,
        headlinesFollowInterests: s.newsAuto,
        landingScreenAtLaunch: s.landingOnLaunch,
        landingScreenAfterIdleMinutes: s.landingIdleMinutes,
        aiProvider: s.provider,
        aiModel: s.models[s.provider],
        mutedSenders: s.mutedOrigins.map((m) => (m.subject ? `${m.name} (${m.subject}…)` : m.name))
      }
    },
    summary: () => 'Done'
  }),

  app_open: defineTool({
    description:
      "Show the user a screen of the app: the Updates tab, the chat, the landing screen, Settings, the grid of projects, one project's workspace (on its board, To Do lists, shopping, updates, chat, knowledge base or GitHub tab), My Computer (the file manager), the bookmarks, the stories read before, or the radio. Use it when the user asks to open, show or go to something. Opening a project or another screen takes the user away from this chat's view; the chat itself carries on and is kept.",
    input: z.object({
      screen: z.enum([
        'updates',
        'chat',
        'landing',
        'settings',
        'projects',
        'project',
        'files',
        'bookmarks',
        'news-history',
        'radio'
      ]),
      project: z.string().optional().describe('For project: its title'),
      projectTab: z
        .enum(['todos', 'board', 'shopping', 'updates', 'chat', 'knowledge', 'github'])
        .optional(),
      radioSize: z
        .enum(['full', 'small', 'window', 'closed'])
        .optional()
        .describe(
          'For radio: full fills the window, small docks it (the default), window gives it a window of its own, closed puts it away'
        )
    }),
    label: (i) => `Opening ${i.screen === 'project' ? (i.project ?? 'a project') : i.screen}`,
    run: async (i) => {
      if (i.screen === 'radio') {
        const size = i.radioSize ?? 'small'
        setRadioMode(size === 'small' ? radioState().dock : size)
        return { status: size === 'closed' ? 'Radio put away' : 'Radio showing' }
      }
      const to: AppPlace = { screen: i.screen }
      if (i.screen === 'project') {
        if (!i.project) throw new Error('Say which project.')
        const project = projectNamed(i.project)
        to.projectId = project.id
        to.projectTab = i.projectTab
        navigate(to)
        return { status: `Showing ${project.title}` }
      }
      navigate(to)
      return { status: `Showing ${i.screen}` }
    },
    summary: (out: { status: string }) => out.status
  }),

  news_feeds: defineTool({
    description:
      "Change the feeds on the app's headlines card: add news about a place or a subject, add a publisher by the address of its website or feed, or take a feed off. With nothing given, lists the feeds and the publishers left out. For the headlines themselves use news_get.",
    input: z.object({
      addPlace: z.string().min(2).max(60).optional().describe('e.g. "Cape Town"'),
      addTopic: z.string().min(2).max(60).optional().describe('e.g. "Formula 1"'),
      addPublisher: z.string().optional().describe("A publisher's website or RSS feed address"),
      remove: z.string().optional().describe('Name of the feed to take off')
    }),
    label: (i) =>
      i.addPlace || i.addTopic || i.addPublisher
        ? `Adding ${i.addPlace ?? i.addTopic ?? 'a publisher'} to the headlines`
        : i.remove
          ? `Removing ${i.remove} from the headlines`
          : 'Reading the news feeds',
    run: async (i) => {
      let feeds = getSettings().newsFeeds
      const before = feeds
      if (i.remove) {
        const gone = pick(feeds, i.remove, 'feeds on the headlines card')
        feeds = feeds.filter((f) => f.id !== gone.id)
      }
      const added = [
        ...(i.addPlace ? [{ kind: 'location' as const, name: i.addPlace }] : []),
        ...(i.addTopic ? [{ kind: 'topic' as const, name: i.addTopic }] : []),
        ...(i.addPublisher ? [await findNewsSource(i.addPublisher)] : [])
      ]
      if (added.length > 0) {
        if (feeds.length + added.length > MAX_NEWS_FEEDS) {
          throw new Error(`The headlines card holds ${MAX_NEWS_FEEDS} feeds. Remove one first.`)
        }
        feeds = cleanNewsFeeds([...feeds, ...added])
      }
      if (feeds !== before) save({ newsFeeds: feeds })
      return {
        feeds: feeds.map((f) => ({ name: f.name, kind: f.kind, address: f.url })),
        worksOutInterestsItself: getSettings().newsAuto,
        publishersLeftOut: getSettings().newsHidden
      }
    },
    summary: (out: { feeds: unknown[] }) =>
      `${out.feeds.length} feed${out.feeds.length === 1 ? '' : 's'}`
  }),

  appearance: defineTool({
    description:
      'Change how the app looks: light or dark, the colour theme, the wallpaper behind the window and how much it is dimmed. With nothing given, says how it looks now and lists the colour themes and wallpapers to choose from; read that before picking one.',
    input: z.object({
      lightOrDark: z.enum(['system', 'light', 'dark']).optional(),
      colourTheme: z.string().optional().describe('Id of a colour theme from this tool’s list'),
      wallpaper: z
        .string()
        .optional()
        .describe('File of a wallpaper from this tool’s list, or "none" for no wallpaper'),
      wallpaperDimPercent: z.number().min(0).max(80).optional()
    }),
    label: (i) => (Object.keys(i).length > 0 ? 'Changing how the app looks' : 'Reading the look'),
    run: async (i) => {
      const patch: Partial<Settings> = {}
      if (i.lightOrDark) patch.theme = i.lightOrDark
      if (i.colourTheme) {
        const themes = [...BUILT_IN_THEMES, ...getSettings().customThemes]
        if (i.colourTheme !== DEFAULT_THEME_ID && !themes.some((t) => t.id === i.colourTheme)) {
          throw new Error('No colour theme with that id. Read the list first.')
        }
        patch.themeId = i.colourTheme
      }
      if (i.wallpaper !== undefined) {
        if (i.wallpaper === 'none' || i.wallpaper === '') patch.wallpaper = ''
        else {
          const picture = listWallpapers().find((w) => w.file === i.wallpaper)
          if (!picture) throw new Error('No wallpaper with that file name. Read the list first.')
          // A picture from the library is downloaded the first time it is used.
          if (!picture.installed) await installWallpaper(picture.file)
          patch.wallpaper = picture.file
        }
      }
      if (i.wallpaperDimPercent !== undefined) {
        patch.wallpaperDim = Math.round(i.wallpaperDimPercent)
      }
      if (Object.keys(patch).length > 0) save(patch)
      return appearanceView()
    },
    summary: () => 'Done'
  })
}
