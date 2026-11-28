import { randomUUID } from 'crypto'
import { stat, writeFile } from 'fs/promises'
import { extname, join } from 'path'
import {
  FILE_KINDS,
  UPDATE_HAS,
  UPDATE_KINDS,
  type Automation,
  type AutomationAction,
  type AutomationInput,
  type EmailAttachment,
  type FeedCard,
  type FileKind,
  type InboxEntry
} from '../shared/types'
import { startHeadStarts } from './ai/proactive'
import { expand, follow, isOwn } from './connectors/files/access'
import { emailOf, safeName } from './connectors/google/attachments'
import { googleStatus } from './connectors/google/auth'
import { addEvent, eventsStartingAt } from './connectors/google/calendar'
import { folderHasFile, uploadBytes } from './connectors/google/drive'
import { attachmentBytes } from './connectors/google/gmail'
import { keepInLibrary, listLibrary } from './connectors/library'
import { feedChanged, filesChanged, projectsChanged, remindersChanged } from './feed'
import {
  addReminder,
  claimAutomation,
  feedCardByKey,
  finishAutomation,
  listAutomations,
  listReminders,
  record,
  saveAutomation,
  saveFeedCard
} from './store/db'

// Automations: recipes the user writes in the Automation tab, run on every new update. A
// recipe names what the update is (an invoice, a bug report…), what it has (a receipt, any
// attachment…) and what to do with it: save its files, set a reminder, put its date on the
// calendar, have the assistant look into it.
//
// Nothing is done twice. Each action on an update is claimed in the database before it is
// carried out, under a key that does not name the recipe, so two recipes asking for the same
// thing, a check that runs again, or the app restarting half-way all find it claimed. On top
// of that each action looks for its own result first: a file already in the folder, an event
// already on the calendar, a reminder already set.

/** A new update, as the checks hand it over. `mail` is the email behind an email's card. */
export interface NewUpdate {
  key: string
  mail?: InboxEntry
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
/** A date as updates carry it: a day, or a day and time, in the user's own time zone. */
export const isDate = (at: unknown): at is string =>
  typeof at === 'string' && (DAY.test(at) || MOMENT.test(at)) && !Number.isNaN(Date.parse(at))

const TROUBLESHOOT =
  'Troubleshoot this: work out what went wrong and where, find the likely cause in the code, logs or history you can read, and propose a fix.'

const ACTION_ORDER: AutomationAction['type'][] = [
  'save-files',
  'reminder',
  'calendar',
  'troubleshoot'
]

/** A recipe as the window sent it, kept to what a recipe can hold. Throws with what is wrong. */
function clean(input: unknown): AutomationInput {
  const v = (input ?? {}) as Partial<Record<keyof AutomationInput, unknown>>
  const name = String(v.name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  if (!name) throw new Error('Give the automation a name.')
  const given = (list: unknown): unknown[] => (Array.isArray(list) ? list : [])
  const folders = listLibrary('').folders
  const actions: AutomationAction[] = []
  for (const type of ACTION_ORDER) {
    const a = given(v.actions).find((x) => (x as AutomationAction | null)?.type === type) as
      AutomationAction | undefined
    if (!a) continue
    if (a.type !== 'save-files') {
      actions.push({ type: a.type })
      continue
    }
    const local = folders.find((f) => f.kind === 'folder' && f.path === a.local)?.path
    const drive =
      a.drive && /^[\w-]+$/.test(String(a.drive.id))
        ? { id: String(a.drive.id), name: String(a.drive.name ?? '').slice(0, 200) }
        : undefined
    // A folder on this Mac, which the user picked in the system's own dialog. Whether it is
    // still there is checked when a file is saved, so a disk that is unplugged for now does
    // not stop the recipe being changed.
    const disk = typeof a.disk === 'string' && a.disk.trim() ? expand(a.disk) : undefined
    if (disk && isOwn(disk)) throw new Error('Files cannot be saved into the app’s own data.')
    if (!local && !disk && !drive) throw new Error('Choose where the files are saved.')
    actions.push({
      type: 'save-files',
      ...(local ? { local } : {}),
      ...(disk ? { disk } : {}),
      ...(drive ? { drive } : {})
    })
  }
  if (actions.length === 0) throw new Error('Choose at least one action.')
  return {
    name,
    enabled: v.enabled !== false,
    is: UPDATE_KINDS.filter((k) => given(v.is).includes(k)),
    has: UPDATE_HAS.filter((h) => given(v.has).includes(h)),
    actions
  }
}

/** What a recipe matches and does, written the same way for any two that are alike. */
const signature = (a: AutomationInput): string =>
  JSON.stringify([
    a.is,
    a.has,
    a.actions.map((x) =>
      x.type === 'save-files' ? [x.type, x.local, x.disk, x.drive?.id] : [x.type]
    )
  ])

/** Makes a recipe, or with an id changes one. A recipe that repeats another is refused. */
export function storeAutomation(id: unknown, input: unknown): Automation {
  const next = clean(input)
  const all = listAutomations()
  const existing = typeof id === 'string' ? all.find((a) => a.id === id) : undefined
  if (id && !existing) throw new Error('That automation no longer exists.')
  const twin = all.find((a) => a.id !== existing?.id && signature(a) === signature(next))
  if (twin) throw new Error(`“${twin.name}” already does exactly this.`)
  const automation: Automation = {
    ...next,
    id: existing?.id ?? randomUUID(),
    createdAt: existing?.createdAt ?? Date.now()
  }
  saveAutomation(automation)
  return automation
}

function matches(card: FeedCard, a: Automation): boolean {
  if (a.is.length > 0 && !(card.kind && a.is.includes(card.kind))) return false
  const files = card.attachments ?? []
  return a.has.every((h) =>
    h === 'attachments' ? files.length > 0 : files.some((f) => f.kind === h)
  )
}

/** One action on one update, as it is carried out. */
interface Job {
  key: string
  card: FeedCard
  automation: Automation
  mail?: InboxEntry
}

/**
 * Carries out one thing at most once: `work` runs only if nobody has claimed `actionKey` for
 * this update, and says what happened. What it says is kept, and written on the card.
 */
async function once(job: Job, actionKey: string, work: () => Promise<string>): Promise<void> {
  if (!claimAutomation(job.key, actionKey, job.automation.name, job.card.title)) return
  let summary: string
  let failed = false
  try {
    summary = await work()
  } catch (err) {
    failed = true
    summary = `Could not ${DOING[actionKey.split(':')[0]] ?? 'do that'}: ${err instanceof Error ? err.message : String(err)}`
  }
  finishAutomation(job.key, actionKey, summary, failed)
  // Read again: the card may have changed, or been cleared, while the work ran.
  const card = feedCardByKey(job.key)
  if (card) saveFeedCard({ ...card, automated: [...(card.automated ?? []), summary] })
}

const DOING: Record<string, string> = {
  save: 'save a file',
  reminder: 'set a reminder',
  calendar: 'add it to the calendar',
  troubleshoot: 'start looking into it'
}

const sizeOf = (path: string): Promise<number | null> =>
  stat(path).then(
    (s) => s.size,
    () => null
  )

/**
 * Writes a file into a folder on this Mac, never over another. A file already there under the
 * same name and size is taken to be this one; one of another size makes this "name (2).pdf".
 * Returns the path written, or null when it was there already.
 */
async function saveToDisk(folder: string, name: string, bytes: Buffer): Promise<string | null> {
  const real = await follow(folder)
  if (isOwn(real)) throw new Error('files cannot be saved into the app’s own data')
  const there = await stat(real).catch(() => null)
  if (!there?.isDirectory()) throw new Error(`the folder ${folder} could not be found`)
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let n = 1; n <= 200; n++) {
    const target = join(real, n === 1 ? name : `${stem} (${n})${ext}`)
    if ((await sizeOf(target)) === bytes.length) return null
    try {
      await writeFile(target, bytes, { flag: 'wx' })
      return target
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  throw new Error(`there are too many files called ${name} in ${folder}`)
}

async function saveFiles(
  job: Job,
  action: Extract<AutomationAction, { type: 'save-files' }>
): Promise<void> {
  // A recipe that asks for a kind of file saves those; one that does not saves them all.
  const wanted = job.automation.has.filter((h): h is FileKind =>
    (FILE_KINDS as readonly string[]).includes(h)
  )
  const files = (job.card.attachments ?? []).filter(
    (f) => wanted.length === 0 || (f.kind !== undefined && wanted.includes(f.kind))
  )
  for (const file of files) {
    const name = safeName(file.name)
    let fetched: Promise<Buffer> | undefined
    const bytes = (f: EmailAttachment): Promise<Buffer> => (fetched ??= attachmentBytes(f))
    if (action.local) {
      const folder = action.local
      await once(job, `save:local:${folder}:${file.id}`, async () => {
        const kept = await keepInLibrary(folder, name, await bytes(file), emailOf(job.card))
        if (kept.already) return `${name} was already in ${kept.folder}, so it was not saved again`
        projectsChanged()
        return `Saved ${name} to ${kept.folder} in Files`
      })
    }
    if (action.disk) {
      const folder = action.disk
      await once(job, `save:disk:${folder}:${file.id}`, async () => {
        const path = await saveToDisk(folder, name, await bytes(file))
        if (!path) return `${name} was already in ${folder}, so it was not saved again`
        record('files.created', `An automation saved the file ${path}`, { path, kind: 'file' })
        filesChanged()
        return `Saved ${name} to ${folder}`
      })
    }
    if (action.drive) {
      const drive = action.drive
      await once(job, `save:drive:${drive.id}:${file.id}`, async () => {
        const data = await bytes(file)
        if (await folderHasFile(drive.id, name, data.length)) {
          return `${name} was already in ${drive.name} on Google Drive, so it was not saved again`
        }
        await uploadBytes(name, file.mimeType, data, drive.id)
        return `Saved ${name} to ${drive.name} on Google Drive`
      })
    }
  }
}

const sayWhen = (at: number): string =>
  new Date(at).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  })

/** When to be reminded: before a time the update gives, that morning for a day, else tomorrow morning. */
function reminderTime(card: FeedCard): number {
  const at = card.when?.at
  if (isDate(at)) {
    const due = DAY.test(at) ? new Date(`${at}T09:00`).getTime() : Date.parse(at) - 30 * 60_000
    if (due > Date.now() + 60_000) return due
  }
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(9, 0, 0, 0)
  return tomorrow.getTime()
}

const setReminder = (job: Job): Promise<void> =>
  once(job, 'reminder', async () => {
    const { card } = job
    const title = (card.todo?.title ?? card.title).slice(0, 200)
    const dueAt = reminderTime(card)
    const twin = listReminders().find(
      (r) => r.title.toLowerCase() === title.toLowerCase() && Math.abs(r.dueAt - dueAt) < 60_000
    )
    if (twin) return `A reminder for “${title}” was already set for ${sayWhen(dueAt)}`
    addReminder({
      title,
      details: [card.meta, card.body].filter(Boolean).join(': '),
      url: emailOf(card).url,
      dueAt,
      channels: ['desktop', 'app']
    })
    remindersChanged()
    return `Set a reminder for ${sayWhen(dueAt)}`
  })

/** A title with everything but its letters and digits taken out, to compare two loosely. */
const plain = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const dayAfter = (day: string): string => {
  const d = new Date(`${day}T12:00`)
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const addToCalendar = (job: Job): Promise<void> =>
  once(job, 'calendar', async () => {
    const { card } = job
    const at = card.when?.at
    if (!isDate(at)) return 'It gives no date, so nothing was added to the calendar'
    const allDay = DAY.test(at)
    if (new Date(allDay ? `${dayAfter(at)}T00:00` : at).getTime() < Date.now()) {
      return 'Its date has passed, so nothing was added to the calendar'
    }
    if (!googleStatus().connected) throw new Error('Google is not connected.')
    const paying = card.kind === 'invoice' || card.kind === 'statement'
    const title = `${paying ? 'Due: ' : ''}${card.title}`.slice(0, 200)
    // An invitation is usually on the calendar before its email is read, under a title the
    // email's subject contains.
    const mine = plain(card.title)
    const there = (await eventsStartingAt(at)).map(plain).filter(Boolean)
    if (there.some((t) => mine.includes(t) || t.includes(mine))) {
      return 'It was already on your calendar, so it was not added again'
    }
    const given = card.when?.end
    const end = allDay
      ? dayAfter(at)
      : isDate(given) && MOMENT.test(given) && Date.parse(given) > Date.parse(at)
        ? given
        : new Date(Date.parse(at) + (paying ? 30 : 60) * 60_000).toISOString()
    const url = emailOf(card).url
    await addEvent({
      title,
      start: at,
      end,
      description: [card.meta, card.body, url].filter(Boolean).join('\n\n')
    })
    return `Added to Google Calendar for ${
      allDay
        ? new Date(`${at}T12:00`).toLocaleDateString(undefined, {
            weekday: 'short',
            day: 'numeric',
            month: 'short'
          })
        : sayWhen(Date.parse(at))
    }`
  })

async function troubleshoot(job: Job): Promise<void> {
  const { mail } = job
  // Only an email has something to read into; other updates are left alone, unclaimed.
  if (!mail) return
  await once(job, 'troubleshoot', async () => {
    const card = feedCardByKey(job.key)
    if (!card) return 'The update was cleared before the assistant could look into it'
    if (card.prepared) return 'The assistant was already making a start on it'
    saveFeedCard({ ...card, prepared: { state: 'working', note: TROUBLESHOOT } })
    startHeadStarts([
      { cardKey: job.key, mail, sender: card.meta ?? mail.from, brief: TROUBLESHOOT }
    ])
    return 'The assistant is looking into it'
  })
}

async function run(update: NewUpdate): Promise<void> {
  for (const automation of listAutomations()) {
    if (!automation.enabled) continue
    // Read each time: an earlier recipe may have written on the card.
    const card = feedCardByKey(update.key)
    if (!card) return
    if (!matches(card, automation)) continue
    const job: Job = { key: update.key, card, automation, mail: update.mail }
    for (const action of automation.actions) {
      if (action.type === 'save-files') await saveFiles(job, action)
      else if (action.type === 'reminder') await setReminder(job)
      else if (action.type === 'calendar') await addToCalendar(job)
      else await troubleshoot(job)
    }
  }
}

let queue: Promise<void> = Promise.resolve()

/** Runs the recipes on new updates, one update after another, in the background. */
export function runAutomations(updates: NewUpdate[]): void {
  if (updates.length === 0 || !listAutomations().some((a) => a.enabled)) return
  for (const update of updates) {
    queue = queue
      .then(() => run(update))
      .catch((err) => console.error('An automation failed:', err))
      .then(feedChanged)
  }
}
