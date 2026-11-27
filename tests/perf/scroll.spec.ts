import { expect, test, type TestInfo } from '@playwright/test'
import { launch, measureScroll, type Launched, type ScrollReport } from './app'

// How smoothly the two long scrolling areas move: the left column of cards and the story
// reader. Each test opens the real app with a full day's worth of made-up data, scrolls
// with the mouse wheel and checks that frames kept arriving on time.

let running: Launched

test.beforeEach(async () => {
  running = await launch()
})
test.afterEach(async () => {
  await running?.close()
})

async function record(info: TestInfo, report: ScrollReport): Promise<void> {
  console.log(`\n${info.title}`)
  console.table(report)
  await info.attach('scroll-report.json', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json'
  })
}

/** What smooth means here. Loose enough to pass on a busy laptop, tight enough to catch jank. */
function expectSmooth(report: ScrollReport): void {
  // Enough frames to judge by, and the content really moved.
  expect(report.frames).toBeGreaterThan(100)
  expect(report.travelledPx).toBeGreaterThan(300)
  // Nineteen frames in twenty arrive within two frames' time, and few run late at all.
  expect(report.p95Ms).toBeLessThanOrEqual(report.frameBudgetMs * 2 + 2)
  expect(report.slowFramesPct).toBeLessThan(10)
  // No single hitch long enough to see.
  expect(report.worstMs).toBeLessThan(120)
  expect(report.longTasks).toBeLessThanOrEqual(1)
}

test('the left column scrolls smoothly', async () => {
  const { page } = running
  // Every card filled, with all the headlines and their pictures showing.
  await page.getByRole('button', { name: /^Show \d+ more$/ }).click()
  await expect(page.locator('aside li img')).toHaveCount(12)

  const column = page.locator('aside > div.overflow-y-auto')
  const report = await measureScroll(page, column)
  await record(test.info(), report)

  expectSmooth(report)
  // Some layout is expected here: the pointer rests on the column, and rows that show a
  // button on hover change size as they pass under it. It must stay the odd frame, though,
  // never every frame.
  expect(report.layouts).toBeLessThan(report.frames / 4)
})

test('the story reader scrolls smoothly', async () => {
  const { page } = running
  await page.getByTitle('Read the story').first().click()
  const reader = page.getByRole('dialog')
  await expect(reader.locator('article img')).toBeVisible()
  // Wait for the slide-in to finish, so only scrolling is measured.
  await expect(reader).toHaveAttribute('data-reader-settled', 'true')

  // The frosted cards and message box under the reader are out of drawing while it is
  // open. Left visible they are redrawn on every scroll frame, which made it flicker.
  for (const covered of await page.locator('[data-under-reader]').all()) {
    await expect(covered).toBeHidden()
  }

  const report = await measureScroll(page, reader.locator('.reader-scroll'))
  await record(test.info(), report)

  expectSmooth(report)
  // Scrolling a story is only moving pixels: nothing should be laid out again.
  expect(report.layouts).toBeLessThanOrEqual(5)

  // Closing brings back what was underneath.
  await page.keyboard.press('Escape')
  await expect(reader).toHaveCount(0)
  await expect(page.locator('[data-under-reader]').first()).toBeVisible()
})
