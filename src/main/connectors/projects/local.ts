import { existsSync, statSync } from 'fs'
import { mkdir, open, readdir, realpath, stat, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'path'
import { run } from '../network'

// A project's code on this Mac (part of its GitHub feature): the folder of its git repository. The assistant reads and
// searches it and looks at its history with the system's own git, and writes a file only once
// the user has confirmed it.
//
// Every path is kept inside the repository, links followed, so nothing here reaches the rest
// of the disk. git is only ever given the fixed commands below, all of which read.

/** The repository folder as saved, or undefined for empty text. Throws if it is not one. */
export function cleanLocalRepo(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return undefined
  const home = text === '~' || text.startsWith('~/')
  if (/[\n\r\0]/.test(text) || !(home || isAbsolute(text))) {
    throw new Error('Give the local repository as a full path, such as ~/code/app.')
  }
  const folder = resolve(home ? join(homedir(), text.slice(1)) : text)
  let found = false
  try {
    found = statSync(folder).isDirectory()
  } catch {
    // Reported below.
  }
  if (!found) throw new Error(`There is no folder at ${text} on this Mac.`)
  if (!existsSync(join(folder, '.git'))) {
    throw new Error(`${text} is not a git repository. Give the top folder of the repository.`)
  }
  return folder
}

interface Place {
  /** The repository folder, links followed. */
  root: string
  /** The full path, links followed as far as it exists. */
  full: string
  /** The path from the repository folder; empty for the folder itself. */
  rel: string
}

/** Where a path given by the model is. Throws if that is outside the repository. */
async function place(repo: string, path: string): Promise<Place> {
  const given = path.trim()
  if (/[\n\r\0]/.test(given)) throw new Error('That path is not valid.')
  const root = await realpath(repo).catch(() => {
    throw new Error(`The project's local repository is no longer at ${repo}.`)
  })
  // Follow links as far as the path exists: a link must not lead out of the repository.
  let full = resolve(root, given)
  let rest = ''
  for (;;) {
    try {
      full = join(await realpath(full), rest)
      break
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      const parent = dirname(full)
      if ((code !== 'ENOENT' && code !== 'ENOTDIR') || parent === full) {
        throw new Error('That path could not be read.', { cause: err })
      }
      rest = join(basename(full), rest)
      full = parent
    }
  }
  if (full !== root && !full.startsWith(root + sep)) {
    throw new Error("That path is outside the project's repository.")
  }
  return { root, full, rel: relative(root, full) }
}

export interface LocalEntry {
  name: string
  type: 'file' | 'folder' | 'link'
  bytes?: number
}

/** What is in a folder of the repository. git's own folder is left out. */
export async function listRepoFolder(repo: string, path: string): Promise<LocalEntry[]> {
  const { full } = await place(repo, path)
  const entries = await readdir(full, { withFileTypes: true }).catch(() => {
    throw new Error(`There is no folder at ${path || '.'} in the repository.`)
  })
  return Promise.all(
    entries
      .filter((e) => e.name !== '.git')
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 2000)
      .map(async (e) => {
        if (e.isDirectory()) return { name: e.name, type: 'folder' as const }
        if (e.isSymbolicLink()) return { name: e.name, type: 'link' as const }
        const size = await stat(join(full, e.name)).catch(() => null)
        return { name: e.name, type: 'file' as const, bytes: size?.size }
      })
  )
}

/** The most of a file that is read in one go. */
const READ_BYTES = 2_000_000

/**
 * The text of a file in the repository: all of it, or `lines` lines from line `from`, each
 * numbered. Only the first 2 MB of a file are looked at.
 */
export async function readRepoFile(
  repo: string,
  path: string,
  options: { from?: number; lines?: number } = {}
): Promise<string> {
  if (!path.trim()) throw new Error('Give the path of a file.')
  const { full } = await place(repo, path)
  const file = await open(full, 'r').catch(() => {
    throw new Error(`There is no file at ${path} in the repository.`)
  })
  let text: string
  try {
    if (!(await file.stat()).isFile()) throw new Error(`${path} is a folder, not a file.`)
    const buffer = Buffer.alloc(READ_BYTES)
    const { bytesRead } = await file.read(buffer, 0, READ_BYTES, 0)
    text = buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await file.close()
  }
  if (text.slice(0, 8000).includes('\0')) throw new Error('This is a binary file, not text.')
  if (!options.from && !options.lines) return text
  const from = Math.max(Math.trunc(options.from ?? 1), 1)
  const count = Math.min(Math.max(Math.trunc(options.lines ?? 400), 1), 5000)
  return text
    .split('\n')
    .slice(from - 1, from - 1 + count)
    .map((line, n) => `${from + n}: ${line}`)
    .join('\n')
}

/** Runs git in the repository and returns what it printed. `accept` lists exit codes besides 0 that are not failures. */
async function git(root: string, args: string[], accept: number[] = []): Promise<string> {
  const res = await run(
    '/usr/bin/git',
    // Nothing here should change the repository, not even its index, or start a helper.
    ['-C', root, '--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
    '',
    60_000
  )
  if (res.code === null) throw new Error('git took too long and was stopped.')
  if (res.code !== 0 && !accept.includes(res.code)) {
    const lines = res.stderr
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    throw new Error(lines.slice(-3).join(' ').slice(0, 600) || 'git failed.')
  }
  return res.stdout
}

/** A path for git, from the repository folder, that git cannot take for an option or a pattern. */
const pathspec = (rel: string): string => `:(literal)${rel || '.'}`

/**
 * The lines of the repository's files that hold some text, as `file:line:text`. Files git
 * ignores (dependencies, build output) are not searched. At most 300 lines come back.
 */
export async function searchRepo(
  repo: string,
  text: string,
  options: { path?: string; regex?: boolean } = {}
): Promise<{ matches: string[]; more: boolean }> {
  if (!text || /[\n\r\0]/.test(text)) throw new Error('Search for one line of text.')
  const { root, rel } = await place(repo, options.path ?? '')
  const out = await git(
    root,
    [
      'grep',
      '-n',
      '-I',
      '-i',
      '--untracked',
      // No more than 50 lines of any one file.
      '-m',
      '50',
      options.regex ? '-E' : '-F',
      '-e',
      text,
      '--',
      pathspec(rel)
    ],
    // git grep ends with 1 when no line matches, which is an answer, not a failure.
    [1]
  )
  const lines = out.split('\n').filter(Boolean)
  return {
    matches: lines.slice(0, 300).map((l) => (l.length > 400 ? `${l.slice(0, 400)}…` : l)),
    more: lines.length > 300
  }
}

export type GitLook = 'status' | 'log' | 'diff' | 'show' | 'blame' | 'branches'

/**
 * One of the fixed git commands that read the repository: its state, history, a diff, a
 * commit, who last changed each line of a file, or its branches.
 */
export async function lookAtGit(
  repo: string,
  look: GitLook,
  options: { ref?: string; path?: string; limit?: number } = {}
): Promise<string> {
  const ref = options.ref?.trim()
  // A commit, branch, tag or range: nothing that git could take for an option.
  if (ref && !/^[A-Za-z0-9_@][A-Za-z0-9_./~^@{}:-]{0,199}$/.test(ref)) {
    throw new Error('That is not a commit, branch or range.')
  }
  const { root, rel } = await place(repo, options.path ?? '')
  const paths = options.path?.trim() ? ['--', pathspec(rel)] : []
  const plain = ['--no-ext-diff', '--no-textconv']
  switch (look) {
    case 'status':
      return git(root, ['status', '--short', '--branch'])
    case 'branches':
      return git(root, ['branch', '-a', '-vv'])
    case 'log': {
      const limit = Math.min(Math.max(Math.trunc(options.limit ?? 30), 1), 200)
      return git(root, [
        'log',
        '-n',
        String(limit),
        '--date=short',
        '--pretty=format:%h %ad %an: %s',
        ...(ref ? [ref] : []),
        ...paths
      ])
    }
    case 'diff':
      // Without a commit or range: everything not yet committed.
      return git(root, ['diff', ...plain, '--stat', '--patch', ref ?? 'HEAD', ...paths])
    case 'show':
      return git(root, [
        'show',
        ...plain,
        '--stat',
        '--patch',
        '--date=short',
        ref ?? 'HEAD',
        ...paths
      ])
    case 'blame':
      if (!paths.length) throw new Error('Give the path of the file to look at.')
      // blame takes the file's own path, not a pattern.
      return git(root, ['blame', '--date=short', ...(ref ? [ref] : []), '--', rel])
    default:
      throw new Error('That is not something git can be asked here.')
  }
}

/** Writes text as a file in the repository, replacing any file already there. Returns its path there. */
export async function writeRepoFile(repo: string, path: string, content: string): Promise<string> {
  if (!path.trim()) throw new Error('Give the path of a file.')
  const { full, rel } = await place(repo, path)
  if (!rel) throw new Error('Give the path of a file.')
  if (rel === '.git' || rel.startsWith(`.git${sep}`)) {
    throw new Error("git's own folder is not written to.")
  }
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content, 'utf8')
  return rel
}
