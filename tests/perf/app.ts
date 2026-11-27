import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Locator,
  type Page
} from '@playwright/test'
import * as fixtures from './fixtures'

// Starts the built app with a throwaway profile and made-up data, and measures how
// smoothly a part of the window scrolls.

const MAIN = resolve(__dirname, '../../out-test/main/index.js')

export interface Launched {
  app: ElectronApplication
  page: Page
  close(): Promise<void>
}

/**
 * Opens the app as a user would see it on a busy day. It gets its own empty profile, so the
 * real one is never touched, and every source of data is replaced with fixtures in the main
 * process, so nothing depends on the network or on signed-in accounts.
 */
export async function launch(): Promise<Launched> {
  // The real path, as the app reports it: on macOS the temporary folder is behind a link.
  const profile = realpathSync(mkdtempSync(join(tmpdir(), 'fireai-perf-')))
  writeFileSync(
    join(profile, 'settings.json'),
    JSON.stringify({
      weatherLocations: fixtures.locations,
      checkMinutes: 0,
      newsAuto: false,
      // These tests measure the columns behind the landing screen.
      landingOnLaunch: false,
      landingIdleMinutes: 0
    })
  )
  const app = await electron.launch({ args: [MAIN, `--user-data-dir=${profile}`] })
  const close = async (): Promise<void> => {
    await app.close()
    rmSync(profile, { recursive: true, force: true })
  }
  try {
    expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(profile)

    await app.evaluate(({ ipcMain, nativeImage }, data) => {
      /** A picture of the given size with some texture to it, as a JPEG data URL. */
      const picture = (width: number, height: number, seed: number): string => {
        const pixels = Buffer.alloc(width * height * 4)
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const at = (y * width + x) * 4
            const grain = ((x * 13 + y * 7 + seed * 31) % 23) * 2
            pixels[at] = ((x / width) * 200 + grain + seed * 20) & 255
            pixels[at + 1] = ((y / height) * 180 + grain) & 255
            pixels[at + 2] = (120 + grain + seed * 9) & 255
            pixels[at + 3] = 255
          }
        }
        const jpeg = nativeImage.createFromBitmap(pixels, { width, height }).toJPEG(82)
        return `data:image/jpeg;base64,${jpeg.toString('base64')}`
      }
      const thumbnails = new Map(data.news.map((n, i) => [n.id, picture(144, 144, i)]))
      // The same size the app makes a story's lead picture.
      const article = { ...data.article, image: picture(1400, 788, 3) }

      const ok = <T>(value: T): { ok: true; data: T } => ({ ok: true, data: value })
      const answers: Record<string, (...args: unknown[]) => unknown> = {
        'accounts:status': () => ({
          google: { connected: true, email: 'someone@example.com' },
          github: { connected: true, login: 'someone' },
          web: { connected: false }
        }),
        'panels:calendar': () => ok(data.calendar),
        'panels:weather': () => ok(data.weather),
        'panels:news': () => ok({ items: data.news }),
        'news:detect': () => undefined,
        'news:thumbnail': (id) => thumbnails.get(String(id)) ?? null,
        'news:article': () => ok(article),
        'feed:list': () => data.cards,
        'feed:checkNow': () => undefined,
        'todos:list': () => data.todos,
        // Never leave the app: a stray click must not open the browser.
        openExternal: () => undefined
      }
      for (const [channel, answer] of Object.entries(answers)) {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => answer(...args))
      }
    }, fixtures)

    const page = await app.firstWindow()
    // The window asked for its data before the fixtures were in place; start it again.
    await page.reload()
    await page.getByRole('tab', { name: /Updates/ }).waitFor()
    // A window still being shown draws no frames, and one just loaded is busy with start-up
    // work. Wait until it is on screen and has drawn steadily for a moment.
    await page.waitForFunction(() => document.visibilityState === 'visible')
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          let left = 30
          const tick = (): void => (--left > 0 ? void requestAnimationFrame(tick) : done())
          requestAnimationFrame(tick)
        })
    )
    return { app, page, close }
  } catch (err) {
    await close()
    throw err
  }
}

export interface ScrollReport {
  /** How long the display gives each frame, measured while the window sat still. */
  frameBudgetMs: number
  frames: number
  meanMs: number
  p95Ms: number
  worstMs: number
  /** Share of frames that took more than one and a half times the budget, percent. */
  slowFramesPct: number
  /** Stretches of over 50 ms in which the window could not respond. */
  longTasks: number
  /** Times the page was laid out again. Scrolling alone should not need any. */
  layouts: number
  /** Times styles were worked out again. */
  styleRecalcs: number
  /** How far the content actually moved in one sweep, in pixels. */
  travelledPx: number
}

interface Recorder {
  times: number[]
  longTasks: number
  running: boolean
  observer?: PerformanceObserver
}

/** Starts noting the time of every frame the page draws. */
const startRecording = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const rec: Recorder = { times: [], longTasks: 0, running: true }
    ;(window as unknown as { __rec: Recorder }).__rec = rec
    rec.observer = new PerformanceObserver((list) => (rec.longTasks += list.getEntries().length))
    rec.observer.observe({ entryTypes: ['longtask'] })
    const tick = (t: number): void => {
      rec.times.push(t)
      if (rec.running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

const stopRecording = (page: Page): Promise<{ gaps: number[]; longTasks: number }> =>
  page.evaluate(() => {
    const rec = (window as unknown as { __rec: Recorder }).__rec
    rec.running = false
    rec.observer?.disconnect()
    return { gaps: rec.times.slice(1).map((t, n) => t - rec.times[n]), longTasks: rec.longTasks }
  })

const percentile = (sorted: number[], p: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0

const round = (n: number): number => Math.round(n * 10) / 10

/**
 * Scrolls `target` to the bottom and back with the mouse wheel, `sweeps` times, the way a
 * person reading does, and reports how evenly frames arrived meanwhile.
 *
 * Frame times are taken from requestAnimationFrame, so they show when the page itself was
 * held up: by script, layout or painting. Wheel events are real input events sent through
 * the browser, not scrollTop being set.
 */
export async function measureScroll(
  page: Page,
  target: Locator,
  sweeps = 3
): Promise<ScrollReport> {
  const box = await target.boundingBox()
  if (!box) throw new Error('The element to scroll is not on screen.')
  const distance = await target.evaluate((el) => el.scrollHeight - el.clientHeight)
  await target.evaluate((el) => (el.scrollTop = 0))
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

  // What an untroubled frame takes on this display (60 Hz, 120 Hz...).
  await startRecording(page)
  await page.waitForTimeout(600)
  const idle = (await stopRecording(page)).gaps.sort((a, b) => a - b)
  const budget = percentile(idle, 0.5)
  if (idle.length < 10 || budget <= 0) {
    throw new Error('The window is not drawing frames, so there is nothing to measure.')
  }

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const counters = async (): Promise<Record<string, number>> =>
    Object.fromEntries(
      (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])
    )
  const before = await counters()

  await startRecording(page)
  const STEP = 120
  const steps = Math.ceil(distance / STEP) + 2
  let travelled = 0
  for (let sweep = 0; sweep < sweeps; sweep++) {
    for (const direction of [1, -1]) {
      for (let n = 0; n < steps; n++) {
        await page.mouse.wheel(0, STEP * direction)
        await page.waitForTimeout(8)
      }
      // Let the scroll settle, as a reader pauses at the end of a flick.
      await page.waitForTimeout(150)
      if (sweep === 0 && direction === 1) travelled = await target.evaluate((el) => el.scrollTop)
    }
  }
  const { gaps, longTasks } = await stopRecording(page)
  const after = await counters()
  await cdp.detach()

  const sorted = [...gaps].sort((a, b) => a - b)
  return {
    frameBudgetMs: round(budget),
    frames: gaps.length,
    meanMs: round(gaps.reduce((a, b) => a + b, 0) / gaps.length),
    p95Ms: round(percentile(sorted, 0.95)),
    worstMs: round(sorted[sorted.length - 1] ?? 0),
    slowFramesPct: round((gaps.filter((g) => g > budget * 1.5).length / gaps.length) * 100),
    longTasks,
    layouts: after.LayoutCount - before.LayoutCount,
    styleRecalcs: after.RecalcStyleCount - before.RecalcStyleCount,
    travelledPx: Math.round(travelled)
  }
}
