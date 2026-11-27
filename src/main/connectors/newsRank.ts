import type { NewsItem, NewsVotes, PublisherVotes } from '../../shared/types'

// Thumbs up and down on stories decide how much the headlines show of each publisher.
//
// A publisher's standing is the share of its votes that are thumbs up, worked out as if it
// started with PRIOR votes each way. So a single vote nudges it and a run of votes moves it
// a long way, and a publisher with no votes sits in the middle. Votes fade with a half-life,
// so the headlines follow the user's taste as it changes.
//
// Stories are then picked one at a time by score: the publisher's standing (sharpened by
// VOTE_STRENGTH so votes clearly show), times how fresh the story is, times how high its own
// feed put it. Each pick makes the next story from the same publisher, and to a lesser degree
// the same feed, count for less, so a liked publisher gets more room without filling the list.

/** Pretend votes each way that every publisher starts with. */
const PRIOR = 2
/** Votes count half as much after this long. */
const HALF_LIFE_MS = 90 * 24 * 60 * 60_000
/** Story freshness halves over this long. */
const FRESH_HALF_LIFE_H = 36
/** How fast a story's place in its own feed lowers its score. */
const RANK_FALLOFF = 0.3
/** Each story already picked from a publisher multiplies the next one's score by this. */
const SAME_PUBLISHER = 0.75
/** Sharpens the standing's effect on scores, so votes clearly change what is shown. */
const VOTE_STRENGTH = 3
/** And from the same feed, by this. */
const SAME_FEED = 0.8
/** Stories kept per story-vote memory. */
export const MAX_STORY_VOTES = 300

export const publisherKey = (name: string): string => name.trim().toLowerCase()

/** The counts as they stand now, after fading since they were last brought up to date. */
export function faded(p: PublisherVotes, now: number): PublisherVotes {
  const keep = Math.pow(0.5, Math.max(0, now - p.at) / HALF_LIFE_MS)
  return { ...p, up: p.up * keep, down: p.down * keep, at: now }
}

/**
 * How much of a publisher to show, from 0 (as little as possible) through 1 (no votes, or as
 * many up as down) to 2 (as much as possible).
 */
export function standing(votes: NewsVotes, source: string | undefined, now: number): number {
  const p = source ? votes.publishers[publisherKey(source)] : undefined
  if (!p) return 1
  const { up, down } = faded(p, now)
  return (2 * (up + PRIOR)) / (up + down + 2 * PRIOR)
}

/** Applies one vote on a story, taking back any earlier vote on the same story first. */
export function applyVote(
  votes: NewsVotes,
  storyId: string,
  source: string,
  vote: 1 | -1 | 0,
  now: number
): NewsVotes {
  const key = publisherKey(source)
  const stories = { ...votes.stories }
  const before = stories[storyId]?.vote
  let p: PublisherVotes = votes.publishers[key]
    ? faded(votes.publishers[key], now)
    : { name: source, up: 0, down: 0, at: now }
  if (before === 1) p = { ...p, up: Math.max(0, p.up - 1) }
  if (before === -1) p = { ...p, down: Math.max(0, p.down - 1) }
  if (vote === 1) p = { ...p, up: p.up + 1 }
  if (vote === -1) p = { ...p, down: p.down + 1 }

  if (vote === 0) delete stories[storyId]
  else stories[storyId] = { vote, at: now }
  // Only recent stories need their vote remembered.
  const recent = Object.entries(stories)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_STORY_VOTES)

  const publishers = { ...votes.publishers }
  if (p.up < 0.01 && p.down < 0.01) delete publishers[key]
  else publishers[key] = p
  return { publishers, stories: Object.fromEntries(recent) }
}

/** 1 for a story out this moment, falling by half every FRESH_HALF_LIFE_H. */
function freshness(at: number, now: number): number {
  if (!at) return 0.5
  const hours = Math.max(0, now - at) / 3_600_000
  return Math.pow(0.5, hours / FRESH_HALF_LIFE_H)
}

/**
 * Picks up to `count` stories from several feeds' lists, each in its feed's own order.
 * Stories with a title already picked are skipped.
 */
export function rankStories(
  lists: NewsItem[][],
  votes: NewsVotes,
  count: number,
  now = Date.now()
): NewsItem[] {
  const seen = new Set<string>()
  const pool: { item: NewsItem; base: number; feed: number }[] = []
  lists.forEach((list, feed) =>
    list.forEach((item, rank) => {
      if (seen.has(item.title)) return
      seen.add(item.title)
      const base =
        Math.pow(standing(votes, item.source, now), VOTE_STRENGTH) *
        freshness(item.at, now) *
        (1 / (1 + RANK_FALLOFF * rank))
      pool.push({ item, base, feed })
    })
  )

  const fromPublisher = new Map<string, number>()
  const fromFeed = new Map<number, number>()
  const picked: NewsItem[] = []
  while (picked.length < count && pool.length > 0) {
    let best = -1
    let bestScore = -1
    pool.forEach((c, i) => {
      const score =
        c.base *
        Math.pow(SAME_PUBLISHER, fromPublisher.get(publisherKey(c.item.source ?? '')) ?? 0) *
        Math.pow(SAME_FEED, fromFeed.get(c.feed) ?? 0)
      if (score > bestScore) {
        best = i
        bestScore = score
      }
    })
    const [{ item, feed }] = pool.splice(best, 1)
    picked.push(item)
    const key = publisherKey(item.source ?? '')
    fromPublisher.set(key, (fromPublisher.get(key) ?? 0) + 1)
    fromFeed.set(feed, (fromFeed.get(feed) ?? 0) + 1)
  }
  return picked
}
