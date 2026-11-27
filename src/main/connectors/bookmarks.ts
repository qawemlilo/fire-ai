import { app } from 'electron'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Bookmark, BookmarkImport, ChromeProfile } from '../../shared/types'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { bookmarksChanged } from '../feed'
import { addBookmark, importBookmarks, listBookmarks, type ImportedBookmark } from '../store/db'

// Bookmarks live inside the app. Chrome's are copied in by reading the file each Chrome profile
// keeps them in, which is plain JSON; nothing is changed on Chrome's side.

/** Where Chrome keeps its profiles on this kind of computer. */
function chromeDir(): string {
  if (process.platform === 'darwin') {
    return join(app.getPath('home'), 'Library', 'Application Support', 'Google', 'Chrome')
  }
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')
    return join(local, 'Google', 'Chrome', 'User Data')
  }
  return join(app.getPath('home'), '.config', 'google-chrome')
}

interface ChromeNode {
  type?: string
  name?: string
  url?: string
  /** Microseconds since the start of 1601, as a string. */
  date_added?: string
  children?: ChromeNode[]
}

interface ChromeFile {
  roots?: { bookmark_bar?: ChromeNode; other?: ChromeNode; synced?: ChromeNode }
}

/** Milliseconds between the start of 1601, where Chrome counts from, and 1970. */
const CHROME_EPOCH = 11_644_473_600_000

function convert(node: ChromeNode): ImportedBookmark {
  const micros = Number(node.date_added)
  const createdAt = micros > 0 ? micros / 1000 - CHROME_EPOCH : undefined
  return node.type === 'folder' || node.children
    ? { title: node.name ?? '', createdAt, children: (node.children ?? []).map(convert) }
    : { title: node.name ?? '', url: node.url, createdAt }
}

const pages = (nodes: ImportedBookmark[]): number =>
  nodes.reduce((n, b) => n + (b.children ? pages(b.children) : 1), 0)

/**
 * A profile's bookmarks laid out the way they are brought in: what is on Chrome's bookmarks
 * bar at the top level, and its two other places as folders of their own.
 */
async function chromeBookmarks(profile: string): Promise<ImportedBookmark[]> {
  const file = JSON.parse(
    await readFile(join(chromeDir(), profile, 'Bookmarks'), 'utf8')
  ) as ChromeFile
  const children = (node?: ChromeNode): ImportedBookmark[] => (node?.children ?? []).map(convert)
  const other = children(file.roots?.other)
  const mobile = children(file.roots?.synced)
  return [
    ...children(file.roots?.bookmark_bar),
    ...(other.length > 0 ? [{ title: 'Other bookmarks', children: other }] : []),
    ...(mobile.length > 0 ? [{ title: 'Mobile bookmarks', children: mobile }] : [])
  ]
}

const isProfile = (dir: string): boolean => dir === 'Default' || /^Profile \d+$/.test(dir)

/** The Chrome profiles on this computer that have bookmarks, as Chrome names them. */
export async function chromeProfiles(): Promise<ChromeProfile[]> {
  const dirs = await readdir(chromeDir()).catch(() => [] as string[])
  const names = await readFile(join(chromeDir(), 'Local State'), 'utf8')
    .then(
      (text) =>
        (JSON.parse(text) as { profile?: { info_cache?: Record<string, { name?: string }> } })
          .profile?.info_cache ?? {}
    )
    .catch(() => ({}) as Record<string, { name?: string }>)
  const found: ChromeProfile[] = []
  for (const id of dirs
    .filter(isProfile)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const count = await chromeBookmarks(id)
      .then(pages)
      .catch(() => 0)
    if (count > 0) found.push({ id, name: names[id]?.name?.trim() || id, count })
  }
  return found
}

export async function importChrome(profileId: string): Promise<BookmarkImport> {
  // The id is a folder name from chromeProfiles, never a path.
  if (!isProfile(profileId)) throw new Error('Unknown Chrome profile.')
  const nodes = await chromeBookmarks(profileId).catch(() => {
    throw new Error('Chrome’s bookmarks could not be read.')
  })
  const result = importBookmarks(nodes, 'Chrome')
  bookmarksChanged()
  return result
}

/** "Recipes / Baking", for a bookmark two folders deep. */
function folderPath(b: Bookmark, byId: Map<string, Bookmark>): string | undefined {
  const names: string[] = []
  for (let at = b.parentId && byId.get(b.parentId); at; at = at.parentId && byId.get(at.parentId)) {
    names.unshift(at.title)
    if (names.length > 40) break
  }
  return names.length > 0 ? names.join(' / ') : undefined
}

export const bookmarkTools: ToolRecord = {
  bookmark_search: defineTool({
    description:
      "Search the user's bookmarks (saved web pages and news stories, including those imported from Chrome) by words in the title, address or folder. Without a query, lists the most recently saved.",
    input: z.object({
      query: z.string().max(200).optional().describe('Words to look for; all must match')
    }),
    label: (i) => (i.query ? `Searching bookmarks for "${i.query}"` : 'Reading the bookmarks'),
    run: async (i) => {
      const all = listBookmarks()
      const byId = new Map(all.map((b) => [b.id, b]))
      const words = (i.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      return all
        .filter((b) => b.kind === 'link')
        .map((b) => ({
          title: b.title,
          url: b.url,
          folder: folderPath(b, byId),
          source: b.source,
          savedAt: new Date(b.createdAt).toISOString()
        }))
        .filter((b) => {
          const text = `${b.title} ${b.url} ${b.folder ?? ''} ${b.source ?? ''}`.toLowerCase()
          return words.every((w) => text.includes(w))
        })
        .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
        .slice(0, 50)
    },
    summary: (out: unknown[]) => `${out.length} bookmark${out.length === 1 ? '' : 's'}`
  }),

  bookmark_add: defineTool({
    description:
      "Save a web page to the user's bookmarks, shown in the app's sidebar. Use when the user asks to bookmark or save a page or link.",
    input: z.object({
      title: z.string().min(1).max(300),
      url: z.string().describe('The page’s http or https address')
    }),
    label: (i) => `Bookmarking "${i.title}"`,
    run: async (i) => {
      const saved = addBookmark({ title: i.title, url: i.url })
      bookmarksChanged()
      return { status: 'Bookmarked', url: saved.url }
    },
    summary: () => 'Bookmarked'
  })
}
