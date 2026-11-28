import { randomUUID } from 'crypto'
import type { Dirent } from 'fs'
import { lstat, readdir, stat } from 'fs/promises'
import { dirname, extname, join, sep } from 'path'
import { z } from 'zod'
import type {
  FileScript,
  FileScriptInput,
  ListedFile,
  NewFileOp,
  ScriptMatch,
  ScriptRunResult,
  ScriptStep
} from '../../../shared/types'
import { filesChanged } from '../../feed'
import { appInFront, notify } from '../../notify'
import { actor, listFileGrants, listFileScripts, saveFileScript } from '../../store/db'
import { allow, expand, follow, permissionsAt, within } from './access'
import { MAX_STAGE, stage } from './ops'

// Scripts: saved sets of file operations, such as "move PDFs older than a month from
// Downloads into Documents/Archive/{year}".
//
// A script is a list of steps, not code. Each step names a folder, says which of its
// contents it means and what to do with them. Running a script only works out the changes,
// from the disk as it is at that moment, and stages them; the user confirms them like any
// other. So a script can do nothing the permissions do not allow, and nothing unseen.
//
// A list step stages nothing: it reports what it found ("files over 500 MB in ~/Movies"),
// and the user opens or deletes each thing themselves. What it found is not kept, so a list
// step does nothing on a scheduled run.

const match = z.object({
  pattern: z
    .string()
    .max(300)
    .optional()
    .describe(
      'Name patterns with * and ?, separated by commas, e.g. "*.pdf, *.docx". Omit for every name.'
    ),
  kind: z.enum(['files', 'folders', 'any']).optional().describe('Default: files'),
  olderThanDays: z
    .number()
    .min(0)
    .max(36500)
    .optional()
    .describe('Last changed more than this many days ago'),
  newerThanDays: z
    .number()
    .min(0)
    .max(36500)
    .optional()
    .describe('Last changed within this many days'),
  largerThanMB: z.number().min(0).optional(),
  smallerThanMB: z.number().min(0).optional(),
  recursive: z.boolean().optional().describe('Also look in folders inside the folder'),
  hidden: z.boolean().optional().describe('Include names starting with a dot')
})

const step = z.object({
  action: z
    .enum(['move', 'copy', 'delete', 'mkdir', 'list'])
    .describe(
      'move, copy and delete act on what match finds in folder; mkdir makes folder; list only shows the user what match finds (largest first), for them to open or delete one at a time'
    ),
  folder: z
    .string()
    .min(1)
    .max(1000)
    .describe('Full path of the folder to look in, e.g. ~/Downloads'),
  match: match.optional(),
  to: z
    .string()
    .max(1000)
    .optional()
    .describe(
      'For move and copy: full path of the folder things go to. May use {year}, {month}, {day} (when the file last changed), {ext}, {stem}, {name}. Omit to rename in place.'
    ),
  rename: z
    .string()
    .max(255)
    .optional()
    .describe(
      'New name for each thing, e.g. "{year}-{month}-{day} {name}" or "scan-{n}.{ext}". Omit to keep names.'
    )
})

/** The shape of a script as the assistant and the window give it. */
export const scriptShape = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional(),
  steps: z.array(step).min(1).max(20),
  schedule: z
    .enum(['manual', 'hourly', 'daily', 'weekly'])
    .optional()
    .describe('How often the app runs it by itself and stages what it finds. Default: manual')
})

const text = (value: string | undefined): string | undefined => value?.trim() || undefined

/** A script as saved. Throws with what is wrong with it. */
export function cleanScript(input: unknown): FileScriptInput {
  const parsed = scriptShape.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue.path.map((p) => (typeof p === 'number' ? p + 1 : String(p))).join(' ')
    throw new Error(`The script is not complete${where ? ` (${where})` : ''}: ${issue.message}`)
  }
  const { name, description, steps, schedule } = parsed.data
  if (!name.trim()) throw new Error('Give the script a name.')
  return {
    name: name.trim(),
    description: text(description),
    schedule: schedule ?? 'manual',
    steps: steps.map((s, i): ScriptStep => {
      const at = `Step ${i + 1}`
      const folder = s.folder.trim()
      const to = text(s.to)
      const rename = text(s.rename)
      for (const path of [folder, to]) {
        if (path && !/^(~$|~\/|\/)/.test(path)) {
          throw new Error(`${at}: give full paths, such as ~/Downloads, not "${path}".`)
        }
      }
      if (rename && /[/\0\n\r]/.test(rename)) throw new Error(`${at}: a new name has no slashes.`)
      if (s.action === 'copy' && !to) throw new Error(`${at}: say which folder to copy to.`)
      if (s.action === 'move' && !to && !rename) {
        throw new Error(`${at}: say which folder to move to, or how to rename.`)
      }
      for (const token of `${to ?? ''}${rename ?? ''}`.match(/\{[^}]*\}/g) ?? []) {
        if (!TOKENS.includes(token)) {
          throw new Error(`${at}: ${token} is not known. Use ${TOKENS.join(', ')}.`)
        }
      }
      if (s.action === 'mkdir') return { action: 'mkdir', folder }
      const moves = s.action === 'move' || s.action === 'copy'
      const m = s.match ?? {}
      const wanted: ScriptMatch = {
        ...(text(m.pattern) ? { pattern: text(m.pattern) } : {}),
        ...(m.kind && m.kind !== 'files' ? { kind: m.kind } : {}),
        ...(m.olderThanDays ? { olderThanDays: m.olderThanDays } : {}),
        ...(m.newerThanDays ? { newerThanDays: m.newerThanDays } : {}),
        ...(m.largerThanMB ? { largerThanMB: m.largerThanMB } : {}),
        ...(m.smallerThanMB ? { smallerThanMB: m.smallerThanMB } : {}),
        ...(m.recursive ? { recursive: true } : {}),
        ...(m.hidden ? { hidden: true } : {})
      }
      return {
        action: s.action,
        folder,
        ...(Object.keys(wanted).length ? { match: wanted } : {}),
        ...(to && moves ? { to } : {}),
        ...(rename && moves ? { rename } : {})
      }
    })
  }
}

/** Saves a new script, or with an id the changed one. */
export function saveScript(input: unknown): FileScript {
  const clean = cleanScript(input)
  const id = typeof (input as { id?: unknown })?.id === 'string' ? (input as { id: string }).id : ''
  const before = listFileScripts().find((s) => s.id === id)
  const now = Date.now()
  const script: FileScript = {
    id: before?.id ?? randomUUID(),
    ...clean,
    ...(before?.lastRunAt ? { lastRunAt: before.lastRunAt } : {}),
    createdAt: before?.createdAt ?? now,
    updatedAt: now
  }
  saveFileScript(script)
  return script
}

/** Something a search of a folder found. */
export interface Found {
  path: string
  name: string
  folder: boolean
  bytes: number
  modifiedAt: number
}

const DAY = 86_400_000
/** How many things one search looks at before it stops. */
const MAX_VISITS = 50_000
const MAX_DEPTH = 16

/** Name patterns as one test: * is any run of characters, ? any one, case ignored. */
function nameTest(pattern: string | undefined): (name: string) => boolean {
  const parts = (pattern ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  if (!parts.length) return () => true
  const tests = parts.map(
    (p) =>
      new RegExp(
        `^${p
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.')}$`,
        'i'
      )
  )
  return (name) => tests.some((t) => t.test(name))
}

/** How many folders a wide search reads at once. */
const WIDE_POOL = 8
/** A wide search looks at this many things, for this long, before it stops. */
const WIDE_VISITS = 5_000_000
const WIDE_MS = 120_000

/**
 * What in a folder fits a match, by path. Links are never followed or returned, and things
 * that may not be read are passed over. `more` says the search stopped before the end.
 *
 * Normally the search goes through the folder in name order, each folder's contents before
 * the next name, and stops at `max` things found. That order is what a script's `{n}` counts
 * in, but a search cut short has seen only the first names. With `wide`, for looking over
 * somewhere as large as the home folder, it goes level by level instead, several folders at
 * a time and far further, so what is near the top is always seen; the order found is no
 * order at all, and the caller sorts.
 *
 * A folder `leave` picks out is neither returned nor looked into.
 */
export async function find(
  folder: string,
  wanted: ScriptMatch,
  max: number,
  wide = false,
  leave?: (path: string) => boolean
): Promise<{ found: Found[]; more: boolean }> {
  const root = await follow(folder)
  const grants = listFileGrants()
  allow(root, 'read', grants)
  const info = await stat(root).catch(() => null)
  if (!info?.isDirectory()) throw new Error(`There is no folder at ${root}.`)
  const named = nameTest(wanted.pattern)
  const kind = wanted.kind ?? 'files'
  const sized = wanted.largerThanMB !== undefined || wanted.smallerThanMB !== undefined
  const now = Date.now()
  const found: Found[] = []
  let visits = 0
  let more = false

  /** Whether a name in a folder is passed over without a look. */
  const skipped = (e: Dirent, at: string): boolean =>
    e.isSymbolicLink() ||
    (!wanted.hidden && e.name.startsWith('.')) ||
    !permissionsAt(at, grants).includes('read') ||
    (e.isDirectory() && !!leave?.(at))

  /** The thing at a path, if it fits the match. */
  const fitting = async (at: string, name: string, isFolder: boolean): Promise<Found | null> => {
    // A folder has no size of its own to compare.
    if ((isFolder ? kind === 'files' || sized : kind === 'folders') || !named(name)) return null
    const item = await lstat(at).catch(() => null)
    if (!item) return null
    const age = now - item.mtimeMs
    const mb = item.size / 1_000_000
    if (
      (wanted.olderThanDays !== undefined && age <= wanted.olderThanDays * DAY) ||
      (wanted.newerThanDays !== undefined && age > wanted.newerThanDays * DAY) ||
      (wanted.largerThanMB !== undefined && mb <= wanted.largerThanMB) ||
      (wanted.smallerThanMB !== undefined && mb >= wanted.smallerThanMB)
    ) {
      return null
    }
    return {
      path: at,
      name,
      folder: isFolder,
      bytes: isFolder ? 0 : item.size,
      modifiedAt: item.mtimeMs
    }
  }

  if (wide) {
    const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
    let next = 0
    const read = async ({ dir, depth }: { dir: string; depth: number }): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      const here = entries.filter((e) => !skipped(e, join(dir, e.name)))
      visits += entries.length
      // A folder's files are looked at together; that is most of the time a search takes.
      for (let i = 0; i < here.length && !more; i += 64) {
        await Promise.all(
          here.slice(i, i + 64).map(async (e) => {
            const at = join(dir, e.name)
            const fit = await fitting(at, e.name, e.isDirectory())
            if (fit) found.push(fit)
            // What is inside a folder that is itself taken goes with it.
            else if (e.isDirectory() && wanted.recursive && depth < MAX_DEPTH) {
              queue.push({ dir: at, depth: depth + 1 })
            }
          })
        )
      }
    }
    await new Promise<void>((done) => {
      let reading = 0
      const pump = (): void => {
        if (found.length >= max || visits > WIDE_VISITS || Date.now() - now > WIDE_MS) {
          more ||= next < queue.length || reading > 0
          next = queue.length
        }
        while (reading < WIDE_POOL && next < queue.length) {
          reading++
          void read(queue[next++]).finally(() => {
            reading--
            pump()
          })
        }
        if (!reading && next >= queue.length) done()
      }
      pump()
    })
    return { found: found.slice(0, max), more }
  }

  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const e of entries) {
      if (more) return
      if (++visits > MAX_VISITS || found.length >= max) {
        more = true
        return
      }
      const at = join(dir, e.name)
      if (skipped(e, at)) continue
      const isFolder = e.isDirectory()
      const fit = await fitting(at, e.name, isFolder)
      if (fit) {
        found.push(fit)
        // What is inside a folder that is itself taken goes with it.
        continue
      }
      if (isFolder && wanted.recursive && depth < MAX_DEPTH) await walk(at, depth + 1)
    }
  }
  await walk(root, 0)
  return { found, more }
}

/** How many things a list step shows from one run. */
const MAX_LIST = 500
/** How many a list step gathers before the largest are picked out. */
const MAX_LISTED = 50_000

const TOKENS = ['{name}', '{stem}', '{ext}', '{year}', '{month}', '{day}', '{n}']

/** A destination or new name with its {tokens} filled in for one file. */
function fill(template: string, f: Found, n: number): string {
  const when = new Date(f.modifiedAt)
  const ext = f.folder ? '' : extname(f.name)
  const values: Record<string, string> = {
    '{name}': f.name,
    '{stem}': ext ? f.name.slice(0, -ext.length) : f.name,
    '{ext}': ext.slice(1).toLowerCase(),
    '{year}': String(when.getFullYear()),
    '{month}': String(when.getMonth() + 1).padStart(2, '0'),
    '{day}': String(when.getDate()).padStart(2, '0'),
    '{n}': String(n)
  }
  return template.replace(/\{[^}]*\}/g, (token) => values[token] ?? token)
}

/** What a {token} in a destination can stand for, where that is narrow enough to tell by. */
const TOKEN_SHAPES: Record<string, string> = {
  '{year}': '\\d{4}',
  '{month}': '\\d{2}',
  '{day}': '\\d{2}'
}

/**
 * A test for the folders a step files things into: its destination and each folder on the
 * way to it, with {year}, {month} and {day} standing for any date. For ~/Desktop/{year}/{month}
 * that is ~/Desktop/2025 and ~/Desktop/2025/03, whatever the year and month.
 *
 * A step that sorts a folder into folders inside it would otherwise find the folders it made
 * on an earlier run and sort those too: ~/Desktop/2025 into ~/Desktop/2026/11/2025. A token
 * that can stand for any name, such as {ext}, tells nothing, so the test stops before it.
 */
async function filedInto(to: string): Promise<(path: string) => boolean> {
  const parts = to.split('/')
  const at = parts.findIndex((p) => p.includes('{'))
  const fixed = await follow((at < 0 ? parts : parts.slice(0, at)).join('/') || '/')
  const tests: ((name: string) => boolean)[] = fixed.split(sep).map((s) => (name) => name === s)
  for (const part of at < 0 ? [] : parts.slice(at).filter(Boolean)) {
    const pieces = part.split(/(\{[^}]*\})/).filter(Boolean)
    if (pieces.some((p) => p.startsWith('{') && !TOKEN_SHAPES[p])) break
    const shape = new RegExp(
      `^${pieces.map((p) => TOKEN_SHAPES[p] ?? p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')}$`,
      'i'
    )
    tests.push((name) => shape.test(name))
  }
  return (path) => {
    const names = path.split(sep)
    return names.length <= tests.length && names.every((name, i) => tests[i](name))
  }
}

/**
 * What a script would do to the disk as it is now. Steps are worked out in order, and a file
 * an earlier step moves or deletes is left alone by the later ones. So are the folders a
 * step files things into, and what is already in them: a step works on what is in its
 * folder, not on what it has sorted before.
 */
export async function plan(script: Pick<FileScript, 'steps'>): Promise<{
  ops: NewFileOp[]
  problems: string[]
  /** What the list steps found, the largest first; undefined if the script has none. */
  listed?: ListedFile[]
  listedMore?: boolean
}> {
  const ops: NewFileOp[] = []
  const problems: string[] = []
  const lists = script.steps.some((s) => s.action === 'list')
  const listed = new Map<string, ListedFile>()
  let listedMore = false
  const taken = new Set<string>()
  const filled = new Set<string>()
  for (const [i, s] of script.steps.entries()) {
    try {
      if (s.action === 'mkdir') {
        const folder = await follow(s.folder)
        if (!(await lstat(folder).catch(() => null))) ops.push({ kind: 'mkdir', source: folder })
        continue
      }
      if (s.action === 'list') {
        // Far more is gathered than is shown, so that the largest are among what is shown.
        const { found, more } = await find(s.folder, s.match ?? {}, MAX_LISTED, true)
        listedMore ||= more
        // Something an earlier step moves or deletes is not listed as well.
        for (const f of found) if (!taken.has(f.path)) listed.set(f.path, f)
        continue
      }
      const { found, more } = await find(
        s.folder,
        s.match ?? {},
        MAX_STAGE,
        false,
        s.to ? await filedInto(s.to) : undefined
      )
      if (more)
        problems.push(
          `Step ${i + 1}: there is more than one run can take; run it again after confirming.`
        )
      let n = 0
      for (const f of found) {
        if (taken.has(f.path)) continue
        if (s.action === 'delete') {
          taken.add(f.path)
          ops.push({ kind: 'delete', source: f.path })
          continue
        }
        n++
        const name = s.rename ? fill(s.rename, f, n) : f.name
        if (!name || /[/\0]/.test(name)) {
          problems.push(`Step ${i + 1}: "${name}" is not a name ${f.name} can be given.`)
          continue
        }
        const dest = join(s.to ? expand(fill(s.to, f, n)) : dirname(f.path), name)
        // Already where the step would put it.
        if (dest === f.path) continue
        // A folder does not go into itself.
        if (f.folder && within(dest, f.path)) continue
        if (filled.has(dest)) {
          problems.push(`Step ${i + 1}: ${f.path} and another file would both become ${dest}.`)
          continue
        }
        filled.add(dest)
        if (s.action === 'move') taken.add(f.path)
        ops.push({ kind: s.action, source: f.path, dest })
      }
    } catch (err) {
      problems.push(`Step ${i + 1}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (!lists) return { ops, problems }
  return {
    ops,
    problems,
    listed: [...listed.values()]
      .sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path))
      .slice(0, MAX_LIST),
    listedMore: listedMore || listed.size > MAX_LIST
  }
}

/**
 * Works out what a script would do now and stages it, and reports what its list steps found.
 * Nothing on disk changes.
 */
export async function runScript(id: string): Promise<ScriptRunResult> {
  const script = listFileScripts().find((s) => s.id === id)
  if (!script) throw new Error('No script with that id.')
  const planned = await plan(script)
  const result = await stage(planned.ops, {
    origin: 'script',
    note: script.name,
    batch: randomUUID()
  })
  saveFileScript({ ...script, lastRunAt: Date.now() }, true)
  return {
    staged: result.staged,
    problems: [...planned.problems, ...result.problems],
    ...(planned.listed ? { listed: planned.listed, listedMore: planned.listedMore } : {})
  }
}

const EVERY: Record<FileScript['schedule'], number> = {
  manual: Infinity,
  hourly: 60 * 60_000,
  daily: DAY,
  weekly: 7 * DAY
}

let checking = false

/** Runs the scripts whose time has come. What they find is staged, and the user is told. */
async function runDue(): Promise<void> {
  if (checking) return
  checking = true
  try {
    for (const script of listFileScripts()) {
      if (script.schedule === 'manual') continue
      // A script not yet run waits one interval from when it was last saved.
      if (Date.now() - (script.lastRunAt ?? script.updatedAt) < EVERY[script.schedule]) continue
      try {
        const result = await actor.run('app', () => runScript(script.id))
        if (!result.staged) continue
        filesChanged()
        if (!appInFront()) {
          notify(
            `${script.name}: changes to confirm`,
            `${result.staged} file change${result.staged === 1 ? '' : 's'} waiting in My Computer › Staged.`,
            false
          )
        }
      } catch (err) {
        console.error(`The file script "${script.name}" could not be run:`, err)
      }
    }
  } finally {
    checking = false
  }
}

/** Starts the timer that runs scheduled scripts. */
export function startScripts(): void {
  setTimeout(() => void runDue(), 60_000)
  setInterval(() => void runDue(), 5 * 60_000)
}
