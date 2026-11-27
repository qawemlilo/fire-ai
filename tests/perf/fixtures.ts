import type {
  Article,
  ArticleBlock,
  CalendarEntry,
  FeedCard,
  NewsItem,
  Todo,
  WeatherLocation,
  WeatherReport
} from '../../src/shared/types'

// Made-up data for the performance tests, sized like a busy day: enough in every card for
// the left column to scroll, and a long story for the reader. Nothing is fetched.

const HOUR = 60 * 60_000
const now = Date.now()

const SENTENCES = [
  'The council voted late on Tuesday to extend the programme for another two years.',
  'Officials said the figures were in line with what had been forecast in the spring.',
  'Residents in the affected areas have been asked to keep an eye on further announcements.',
  'The company declined to comment on the timing but confirmed that talks were under way.',
  'Analysts expect the effects to be felt most strongly in the second half of the year.',
  'A spokesperson described the response as measured and said more detail would follow.',
  'Several of those present said the mood in the room had changed over the course of the day.'
]
const sentence = (n: number): string => SENTENCES[n % SENTENCES.length]
const paragraph = (n: number): string => [0, 1, 2, 3].map((k) => sentence(n * 3 + k)).join(' ')

export const news: NewsItem[] = Array.from({ length: 12 }, (_, n) => ({
  id: `https://news.example/story-${n}`,
  url: `https://news.example/story-${n}`,
  title: `Story ${n + 1}: ${sentence(n).slice(0, 70)}`,
  source: ['Daily Example', 'The Sample', 'Test Times'][n % 3],
  summary: sentence(n + 1),
  feed: ['Cape Town', 'Technology', 'Sport'][n % 3],
  at: now - (n + 1) * HOUR
}))

/** About 150 blocks: paragraphs with links and emphasis, headings, quotes and lists. */
const blocks: ArticleBlock[] = Array.from({ length: 150 }, (_, n): ArticleBlock => {
  if (n % 12 === 5) return { kind: 'heading', spans: [{ text: sentence(n).slice(0, 48) }] }
  if (n % 17 === 9) return { kind: 'quote', spans: [{ text: paragraph(n) }] }
  if (n % 23 === 14) {
    return {
      kind: 'list',
      ordered: n % 2 === 0,
      items: [0, 1, 2, 3].map((k) => [{ text: sentence(n + k) }])
    }
  }
  return {
    kind: 'paragraph',
    spans: [
      { text: `${sentence(n)} ` },
      { text: 'A linked phrase', href: 'https://news.example/more' },
      { text: ` ${sentence(n + 1)} ` },
      { text: 'Something stressed.', bold: true },
      { text: ` ${sentence(n + 2)} ${sentence(n + 3)}` }
    ]
  }
})

/** The picture is added in the main process, where one can be made without a file. */
export const article: Omit<Article, 'image'> = {
  title: news[0].title,
  byline: 'A. Reporter',
  site: 'Daily Example',
  blocks,
  minutes: 14
}

export const cards: FeedCard[] = Array.from({ length: 14 }, (_, n) => ({
  id: `card-${n}`,
  source: n % 3 === 0 ? 'github' : 'gmail',
  at: now - n * HOUR,
  meta: n % 3 === 0 ? 'example/repo' : 'Sender Name',
  title: sentence(n).slice(0, 60),
  body: `${sentence(n + 2)} ${sentence(n + 3)}`,
  aiSummary: true,
  actions: []
}))

export const todos: Todo[] = Array.from({ length: 8 }, (_, n) => ({
  id: `todo-${n}`,
  title: sentence(n + 4).slice(0, 52),
  origin: n % 2 ? 'Email · Sender Name' : undefined,
  createdAt: now - n * HOUR
}))

export const calendar: CalendarEntry[] = Array.from({ length: 6 }, (_, n) => ({
  id: `event-${n}`,
  title: `Meeting ${n + 1}: ${sentence(n).slice(0, 30)}`,
  start: new Date(now + (n + 1) * HOUR).toISOString(),
  end: new Date(now + (n + 2) * HOUR).toISOString(),
  allDay: false,
  location: n % 2 ? 'Room 4' : undefined
}))

export const locations: WeatherLocation[] = [
  { id: 'cpt', name: 'Cape Town', region: 'South Africa', latitude: -33.92, longitude: 18.42 },
  { id: 'jnb', name: 'Johannesburg', region: 'South Africa', latitude: -26.2, longitude: 28.05 }
]

export const weather: WeatherReport[] = locations.map((location, i) => ({
  location,
  timezone: 'Africa/Johannesburg',
  unit: 'celsius',
  temperature: 21 + i,
  feelsLike: 20 + i,
  code: [1, 61][i],
  isDay: true,
  wind: 18,
  humidity: 60,
  high: 25,
  low: 14,
  rainChance: 20,
  hours: Array.from({ length: 24 }, (_, n) => ({
    at: now + n * HOUR,
    temperature: 16 + ((n * 3) % 9),
    code: [0, 1, 2, 3, 61][n % 5],
    isDay: n < 10,
    rainChance: (n * 7) % 60
  })),
  days: Array.from({ length: 7 }, (_, n) => ({
    at: now + n * 24 * HOUR,
    code: [0, 2, 61, 3, 1, 80, 0][n],
    high: 22 + n,
    low: 12 + n,
    rainChance: n * 10,
    cloudCover: n * 12,
    wind: 14 + n
  }))
}))
