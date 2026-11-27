import { app, BrowserWindow, dialog, nativeImage, net, protocol } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'fs'
import { writeFile } from 'fs/promises'
import { basename, extname, join } from 'path'
import { pathToFileURL } from 'url'
import type { Wallpaper } from '../shared/types'
import { record } from './store/db'

// Wallpapers: pictures that sit behind the window instead of the theme's own background.
//
// Installed pictures live in the app's data folder and reach the window through the app's own
// `wallpaper:` scheme, so the renderer still makes no network requests and reads no files:
//   wallpaper://image/<file>   the picture itself
//   wallpaper://thumb/<file>   a small copy for Settings; for a library picture not yet
//                              downloaded, fetched from the library on first use
//
// The library is a fixed list of photographs from Unsplash, served by Lorem Picsum
// (picsum.photos), which needs no key. They are free to use.

interface LibraryPicture {
  /** The picture's number at picsum.photos. */
  id: number
  name: string
  author: string
  /** The photograph's page on Unsplash. */
  page: string
}

const LIBRARY: LibraryPicture[] = [
  { id: 1015, name: 'River Canyon', author: 'Alexey Topolyanskiy', page: '-oWyJoSqBRM' },
  { id: 29, name: 'Mountain Range', author: 'Go Wild', page: 'V0yAek6BgGk' },
  { id: 1036, name: 'Snow Peaks', author: 'Wolfgang Lutz', page: 'yOujaSETXlo' },
  { id: 1045, name: 'Mountain Mist', author: 'Aleksandra Boguslawska', page: 'USOu_Ob9rxo' },
  { id: 1018, name: 'Highland Cliffs', author: 'Andrew Ridley', page: 'Kt5hRENuotI' },
  { id: 988, name: 'Green Hills', author: 'Jared Erondu', page: 'LoMs1_wq3tU' },
  { id: 1016, name: 'Red Rock', author: 'Philippe Wuyts', page: '_h7aBovKia4' },
  { id: 10, name: 'Forest and Sea', author: 'Paul Jarvis', page: '6J--NXulQCs' },
  { id: 11, name: 'Misty Valley', author: 'Paul Jarvis', page: 'Cm7oKel-X2Q' },
  { id: 989, name: 'Fjord in Fog', author: 'Paul Jarvis', page: 'eBDdgbM5dSo' },
  { id: 83, name: 'Forest at Dusk', author: 'Julie Geiger', page: 'dYshDcTI1Js' },
  { id: 95, name: 'Fog and Trees', author: 'Kundan Ramisetti', page: '87TJNWkepvI' },
  { id: 987, name: 'Sunset Clouds', author: 'Sebastien Gabriel', page: '2W5LoumSdfw' },
  { id: 1019, name: 'Storm Light', author: 'Patrick Fore', page: 'V6s1cmE39XM' },
  { id: 994, name: 'Quiet Sea', author: 'Jonathan Bean', page: 'ywnnwzcdR5o' },
  { id: 1041, name: 'Wave', author: 'Tim Marshall', page: 'yEOCA6oiVqg' },
  { id: 1053, name: 'Sea Foam', author: 'Anna Popović', page: 'x7HJdJZqplo' },
  { id: 992, name: 'Night Horizon', author: 'Elliott Engelmann', page: 'DjlKxYFJlTc' },
  { id: 1022, name: 'Northern Lights', author: 'Vashishtha Jogi', page: 'bClr95glx6k' },
  { id: 1042, name: 'Star Trails', author: 'Jeremy Thomas', page: 'rMmibFe4czY' },
  { id: 1067, name: 'City at Sunset', author: 'Kevin Young', page: '-icmOdYWXuQ' },
  { id: 56, name: 'City Lights', author: 'Sebastian Muller', page: 'VLdaxYyXJvw' }
]

/** Large enough for a 5K display's window without being a slow download. */
const FULL = { width: 2560, height: 1600 }
const THUMB = { width: 480, height: 300 }
const MAX_BYTES = 40 * 1024 * 1024

const libraryFile = (p: LibraryPicture): string => `picsum-${p.id}.jpg`
const fromLibrary = (file: string): LibraryPicture | undefined =>
  LIBRARY.find((p) => libraryFile(p) === file)
const picsum = (p: LibraryPicture, size: { width: number; height: number }): string =>
  `https://picsum.photos/id/${p.id}/${size.width}/${size.height}.jpg`

/** File names this module makes. Anything else is refused, so a name can never be a path. */
const isWallpaperFile = (file: unknown): file is string =>
  typeof file === 'string' && /^(picsum|own)-[a-z0-9]+\.(jpg|png)$/.test(file)

function folder(...sub: string[]): string {
  const dir = join(app.getPath('userData'), 'wallpapers', ...sub)
  mkdirSync(dir, { recursive: true })
  return dir
}
const imagePath = (file: string): string => join(folder(), file)
const thumbPath = (file: string): string => join(folder('thumbs'), `${file}.jpg`)

/** Whether this is the name of a wallpaper on this computer. Settings accept no other. */
export const wallpaperInstalled = (file: unknown): file is string =>
  isWallpaperFile(file) && existsSync(imagePath(file))

async function download(url: string): Promise<Buffer> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`The picture could not be downloaded (${res.status}).`)
  if (!/^image\/jpeg\b/.test(res.headers.get('content-type') ?? '')) {
    throw new Error('The library did not send a picture.')
  }
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_BYTES) {
    throw new Error('The picture could not be downloaded.')
  }
  return bytes
}

/** Writes to a temporary name first, so a download cut short never leaves half a picture. */
async function save(path: string, bytes: Buffer): Promise<void> {
  const partial = `${path}.part`
  await writeFile(partial, bytes)
  renameSync(partial, path)
}

const makingThumb = new Map<string, Promise<void>>()

/** Makes sure the small copy of a picture exists: cut from the installed file, or fetched. */
function ensureThumb(file: string): Promise<void> {
  if (existsSync(thumbPath(file))) return Promise.resolve()
  let making = makingThumb.get(file)
  if (!making) {
    making = (async () => {
      if (existsSync(imagePath(file))) {
        const image = nativeImage.createFromPath(imagePath(file))
        if (image.isEmpty()) throw new Error('Not a picture.')
        await save(
          thumbPath(file),
          image.resize({ width: THUMB.width, quality: 'good' }).toJPEG(82)
        )
        return
      }
      const picture = fromLibrary(file)
      if (!picture) throw new Error('No such picture.')
      await save(thumbPath(file), await download(picsum(picture, THUMB)))
    })().finally(() => makingThumb.delete(file))
    makingThumb.set(file, making)
  }
  return making
}

/**
 * Before the app is ready: makes `wallpaper:` a scheme with hosts and paths like https, and
 * the same for `others`. Electron takes every such scheme in one call, so they all come here.
 * Schemes in `streaming` also carry sound, which is played as it arrives and may be read
 * by the window (CORS) to draw it.
 */
export function registerWallpaperScheme(others: string[] = [], streaming: string[] = []): void {
  protocol.registerSchemesAsPrivileged(
    ['wallpaper', ...others, ...streaming].map((scheme) => ({
      scheme,
      privileges: {
        standard: true,
        secure: true,
        stream: streaming.includes(scheme),
        corsEnabled: streaming.includes(scheme)
      }
    }))
  )
}

/** Once the app is ready: answers `wallpaper:` addresses from the wallpapers folder. */
export function serveWallpapers(): void {
  protocol.handle('wallpaper', async (request) => {
    const url = new URL(request.url)
    const file = decodeURIComponent(url.pathname.slice(1))
    if (!isWallpaperFile(file)) return new Response(null, { status: 404 })
    try {
      if (url.host === 'thumb') {
        await ensureThumb(file)
        return await net.fetch(pathToFileURL(thumbPath(file)).href)
      }
      if (url.host === 'image' && existsSync(imagePath(file))) {
        return await net.fetch(pathToFileURL(imagePath(file)).href)
      }
    } catch {
      // Offline, or the file went missing: the window shows the tile without its picture.
    }
    return new Response(null, { status: 404 })
  })
}

/** The user's own pictures, newest first, then the library. */
export function listWallpapers(): Wallpaper[] {
  const own = readdirSync(folder())
    .filter((file) => file.startsWith('own-') && isWallpaperFile(file))
    .sort()
    .reverse()
    .map((file) => ({ file, name: 'My picture', installed: true, own: true }))
  const library = LIBRARY.map((p) => ({
    file: libraryFile(p),
    name: p.name,
    author: p.author,
    url: `https://unsplash.com/photos/${p.page}`,
    installed: existsSync(imagePath(libraryFile(p))),
    own: false
  }))
  return [...own, ...library]
}

const installing = new Map<string, Promise<void>>()

/** Downloads a library picture into the wallpapers folder. Does nothing if it is there already. */
export async function installWallpaper(file: string): Promise<void> {
  const picture = fromLibrary(file)
  if (!picture) throw new Error('That picture is not in the library.')
  if (existsSync(imagePath(file))) return
  let running = installing.get(file)
  if (!running) {
    running = (async () => {
      await save(imagePath(file), await download(picsum(picture, FULL)))
      record('wallpaper.installed', `Downloaded the wallpaper ${picture.name}`, { file })
    })().finally(() => installing.delete(file))
    installing.set(file, running)
  }
  await running
}

/**
 * Asks the user for a picture of their own and copies it into the wallpapers folder.
 * Returns its file name there, or null if they cancelled.
 */
export async function addWallpaper(win: BrowserWindow | null): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose a wallpaper',
    properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png'] }]
  }
  const picked = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  const source = picked.filePaths[0]
  if (picked.canceled || !source) return null
  if (statSync(source).size > MAX_BYTES) throw new Error('That picture is too large (over 40 MB).')
  if (nativeImage.createFromPath(source).isEmpty()) {
    throw new Error('That file could not be read as a picture. Use a JPEG or PNG.')
  }
  const ext = extname(source).toLowerCase() === '.png' ? 'png' : 'jpg'
  const file = `own-${Date.now().toString(36)}.${ext}`
  copyFileSync(source, imagePath(file))
  record('wallpaper.added', `Added the wallpaper ${basename(source)}`, { file })
  return file
}

/** Deletes an installed picture and its small copy. A library picture can be downloaded again. */
export function removeWallpaper(file: string): void {
  if (!isWallpaperFile(file)) return
  rmSync(imagePath(file), { force: true })
  // A library picture keeps its small copy, which Settings still shows.
  if (!fromLibrary(file)) rmSync(thumbPath(file), { force: true })
  record('wallpaper.removed', `Removed the wallpaper ${fromLibrary(file)?.name ?? file}`, { file })
}
