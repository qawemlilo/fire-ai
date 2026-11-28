import { app } from 'electron'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Bookmark, BookmarkImport, ChromeProfile } from '../../shared/types'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { bookmarksChanged } from '../feed'
import {
  addBookmark,
  addBookmarkFolder,
  importBookmarks,
  listBookmarks,
  removeBookmark,
  removeBookmarkUrl,
  updateBookmark,
  type ChromeEntry,
  type ImportedBookmark
} from '../store/db'

// Bookmarks live inside the app. Chrome's are copied in by reading the file each Chrome profile
// keeps them in, which is plain JSON; nothing is changed on Chrome's side. src/main/chromeWatch.ts
// reads the same files again whenever Chrome rewrites them.

/**
 * The files a profile keeps its bookmarks in: those of the computer, and those of the Google
 * account when Chrome is signed in without syncing everything. A profile may have either or both.
 */
export const CHROME_FILES = ['Bookmarks', 'AccountBookmarks']

/** Where Chrome keeps its profiles on this kind of computer. */
export function chromeDir(): string {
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
  /** The same on every device the bookmark is synced to, and kept when it is renamed or moved. */
  guid?: string
  /** A number within this profile only. */
  id?: string
  name?: string
  url?: string
  /** Microseconds since the start of 1601, as a string. */
  date_added?: string
  children?: ChromeNode[]
}

type ChromeRoots = { bookmark_bar?: ChromeNode; other?: ChromeNode; synced?: ChromeNode }

interface ChromeFile {
  roots?: ChromeRoots
}

/** What each of a profile's bookmark files holds. Fails if none of them can be read. */
async function chromeRoots(profile: string): Promise<ChromeRoots[]> {
  const read = await Promise.all(
    CHROME_FILES.map((name) =>
      readFile(join(chromeDir(), profile, name), 'utf8')
        .then((text) => (JSON.parse(text) as ChromeFile).roots ?? {})
        .catch(() => undefined)
    )
  )
  const found = read.filter((r) => r !== undefined)
  if (found.length === 0) throw new Error('Chrome’s bookmarks could not be read.')
  return found
}

const isFolder = (node: ChromeNode): boolean => node.type === 'folder' || Boolean(node.children)

/** Milliseconds between the start of 1601, where Chrome counts from, and 1970. */
const CHROME_EPOCH = 11_644_473_600_000

function convert(node: ChromeNode): ImportedBookmark {
  const micros = Number(node.date_added)
  const createdAt = micros > 0 ? micros / 1000 - CHROME_EPOCH : undefined
  return isFolder(node)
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
  const roots = await chromeRoots(profile)
  const children = (place: keyof ChromeRoots): ImportedBookmark[] =>
    roots.flatMap((r) => (r[place]?.children ?? []).map(convert))
  const other = children('other')
  const mobile = children('synced')
  return [
    ...children('bookmark_bar'),
    ...(other.length > 0 ? [{ title: OTHER, children: other }] : []),
    ...(mobile.length > 0 ? [{ title: MOBILE, children: mobile }] : [])
  ]
}

const OTHER = 'Other bookmarks'
const MOBILE = 'Mobile bookmarks'

/**
 * Everything a profile has bookmarked, one entry each, folders before what is in them, laid
 * out as chromeBookmarks lays it out. This is what following a profile compares from one look
 * to the next.
 */
export async function chromeEntries(profile: string): Promise<ChromeEntry[]> {
  const entries: ChromeEntry[] = []
  const seen = new Set<string>()
  const walk = (nodes: ChromeNode[], parent: string | null, depth: number): void => {
    for (const node of nodes) {
      const guid = node.guid ?? (node.id ? `id:${node.id}` : undefined)
      if (!guid || seen.has(guid) || depth > 40) continue
      seen.add(guid)
      const micros = Number(node.date_added)
      const createdAt = micros > 0 ? micros / 1000 - CHROME_EPOCH : undefined
      const folder = isFolder(node)
      entries.push({ guid, parent, folder, title: node.name ?? '', url: node.url, createdAt })
      if (folder) walk(node.children ?? [], guid, depth + 1)
    }
  }
  for (const roots of await chromeRoots(profile)) {
    walk(roots.bookmark_bar?.children ?? [], null, 0)
    for (const [place, title] of [
      ['other', OTHER],
      ['synced', MOBILE]
    ] as const) {
      const nodes = roots[place]?.children ?? []
      if (nodes.length === 0) continue
      // Chrome's two other places are folders of their own here, made once something is in them.
      const guid = `root:${place}`
      if (!seen.has(guid)) {
        seen.add(guid)
        entries.push({ guid, parent: null, folder: true, title })
      }
      walk(nodes, guid, 1)
    }
  }
  return entries
}

export const isProfile = (dir: string): boolean => dir === 'Default' || /^Profile \d+$/.test(dir)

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

/** The folder a path such as "Recipes / Baking" names, by each folder's name from the top. */
function folderAt(path: string): Bookmark {
  const all = listBookmarks()
  const byId = new Map(all.map((b) => [b.id, b]))
  const wanted = path
    .split('/')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
    .join(' / ')
  const folders = all.filter((b) => b.kind === 'folder')
  const full = (b: Bookmark): string =>
    [folderPath(b, byId), b.title].filter(Boolean).join(' / ').toLowerCase()
  const found =
    folders.find((f) => full(f) === wanted) ?? folders.find((f) => f.title.toLowerCase() === wanted)
  if (!found) throw new Error(`No bookmark folder called "${path}". List the folders first.`)
  return found
}

const folderInput = z
  .string()
  .max(400)
  .describe('The folder, by its path from bookmark_folders, e.g. "Recipes / Baking"')

export const bookmarkTools: ToolRecord = {
  bookmark_folders: defineTool({
    description:
      "List the folders the user's bookmarks are kept in, each with its path and how many pages are directly in it.",
    input: z.object({}),
    label: () => 'Reading the bookmark folders',
    run: async () => {
      const all = listBookmarks()
      const byId = new Map(all.map((b) => [b.id, b]))
      return all
        .filter((b) => b.kind === 'folder')
        .map((f) => ({
          path: [folderPath(f, byId), f.title].filter(Boolean).join(' / '),
          pages: all.filter((b) => b.kind === 'link' && b.parentId === f.id).length
        }))
    },
    summary: (out: unknown[]) => `${out.length} folder${out.length === 1 ? '' : 's'}`
  }),

  bookmark_organise: defineTool({
    description:
      "Tidy the user's bookmarks: make a folder, move a page into a folder or back to the top level, rename a folder, or delete a folder. Deleting a folder deletes every bookmark inside it, so be sure the user wants that.",
    input: z.object({
      createFolder: z
        .object({ name: z.string().min(1).max(120), inside: folderInput.optional() })
        .optional(),
      move: z
        .object({
          url: z.string().describe("The page's address, exactly as bookmark_search gave it"),
          to: folderInput.optional().describe('The folder to move it to; leave out for the top')
        })
        .optional(),
      renameFolder: z.object({ folder: folderInput, to: z.string().min(1).max(120) }).optional(),
      removeFolder: folderInput.optional()
    }),
    label: (i) =>
      i.createFolder
        ? `Making the bookmark folder "${i.createFolder.name}"`
        : i.move
          ? 'Moving a bookmark'
          : i.renameFolder
            ? `Renaming the bookmark folder "${i.renameFolder.folder}"`
            : i.removeFolder
              ? `Deleting the bookmark folder "${i.removeFolder}"`
              : 'Tidying the bookmarks',
    run: async (i) => {
      const done: string[] = []
      if (i.createFolder) {
        const parent = i.createFolder.inside ? folderAt(i.createFolder.inside) : undefined
        addBookmarkFolder(i.createFolder.name, parent?.id)
        done.push(`Made the folder ${i.createFolder.name}`)
      }
      if (i.move) {
        const page = listBookmarks().find((b) => b.kind === 'link' && b.url === i.move!.url)
        if (!page) throw new Error('No bookmark with that address. Search for it first.')
        updateBookmark(page.id, { parentId: i.move.to ? folderAt(i.move.to).id : null })
        done.push(`Moved "${page.title}" to ${i.move.to || 'the top level'}`)
      }
      if (i.renameFolder) {
        updateBookmark(folderAt(i.renameFolder.folder).id, { title: i.renameFolder.to })
        done.push(`Renamed the folder to ${i.renameFolder.to}`)
      }
      if (i.removeFolder) {
        removeBookmark(folderAt(i.removeFolder).id)
        done.push(`Deleted the folder ${i.removeFolder}`)
      }
      if (done.length === 0) throw new Error('Say what to do: make, move, rename or delete.')
      bookmarksChanged()
      return { done }
    },
    summary: (out: { done: string[] }) => out.done[0]
  }),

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
      url: z.string().describe('The page’s http or https address'),
      folder: folderInput.optional().describe('A folder to save it in, by its path, if any')
    }),
    label: (i) => `Bookmarking "${i.title}"`,
    run: async (i) => {
      const saved = addBookmark({
        title: i.title,
        url: i.url,
        parentId: i.folder ? folderAt(i.folder).id : undefined
      })
      bookmarksChanged()
      return { status: 'Bookmarked', url: saved.url }
    },
    summary: () => 'Bookmarked'
  }),

  bookmark_remove: defineTool({
    description:
      "Remove a page from the user's bookmarks by its address, exactly as bookmark_search gave it.",
    input: z.object({ url: z.string() }),
    label: () => 'Removing a bookmark',
    run: async (i) => {
      const found = listBookmarks().find((b) => b.kind === 'link' && b.url === i.url)
      if (!found) throw new Error('No bookmark with that address. Search for it first.')
      removeBookmarkUrl(i.url)
      bookmarksChanged()
      return { status: 'Removed', title: found.title }
    },
    summary: () => 'Removed'
  })
}
