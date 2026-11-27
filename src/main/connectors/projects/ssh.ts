import { existsSync } from 'fs'
import { homedir } from 'os'
import { isAbsolute, join } from 'path'
import type { ProjectServer } from '../../../shared/types'
import { run } from '../network'

// A project's servers, reached with the system's own ssh. Sign-in is by key only: the user's
// SSH settings and agent, or the key file named for the server. The app never sees a password.
//
// What may be done on a server is decided by which functions here a tool is given, not by the
// server: production gets only `listFolder` and `readFile`, which run fixed commands that read.

/** The server as saved, or undefined when no host was given. Throws on values SSH must not get. */
export function cleanServer(input: unknown, name: string): ProjectServer | undefined {
  const raw = (input ?? {}) as Record<string, unknown>
  const text = (key: string): string => (typeof raw[key] === 'string' ? raw[key].trim() : '')
  const host = text('host')
  if (!host) return undefined
  // A plain name or address: nothing that ssh could take for an option.
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/.test(host)) {
    throw new Error(`The ${name} server should be a host name or an IP address.`)
  }
  const user = text('user')
  if (user && !/^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$/.test(user)) {
    throw new Error(`The ${name} server's account name has characters that are not allowed.`)
  }
  const port = raw.port === undefined || raw.port === '' ? 22 : Math.trunc(Number(raw.port))
  if (!(port >= 1 && port <= 65535)) throw new Error(`The ${name} server's port is not valid.`)
  const keyPath = text('keyPath')
  if (keyPath && (/[\n\r]/.test(keyPath) || !(isAbsolute(keyPath) || keyPath.startsWith('~/')))) {
    throw new Error(`Give the ${name} server's key file as a full path, such as ~/.ssh/id_ed25519.`)
  }
  const path = text('path')
  if (/[\n\r]/.test(path)) throw new Error(`The ${name} server's folder is not valid.`)
  return {
    host,
    ...(port !== 22 ? { port } : {}),
    ...(user ? { user } : {}),
    ...(keyPath ? { keyPath } : {}),
    ...(path ? { path: path.slice(0, 500) } : {})
  }
}

export const serverName = (s: ProjectServer): string =>
  `${s.user ? `${s.user}@` : ''}${s.host}${s.port ? `:${s.port}` : ''}`

/** Text as one word for the server's shell, whatever it contains. */
const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`

/**
 * A path on the server, written for its shell. A path that is not absolute is taken from the
 * project's folder there; one starting with ~/ from the account's home folder.
 */
function remotePath(server: ProjectServer, path: string): string {
  const given = path.trim()
  if (/[\n\r\0]/.test(given)) throw new Error('That path is not valid.')
  const full =
    given.startsWith('/') || given.startsWith('~/') || given === '~' || !server.path
      ? given
      : given
        ? `${server.path.replace(/\/+$/, '')}/${given}`
        : server.path
  if (!full) return '.'
  if (full === '~') return '"$HOME"'
  if (full.startsWith('~/')) return `"$HOME"/${quote(full.slice(2))}`
  // A name that starts with a dash would otherwise be read as an option.
  return quote(full.startsWith('-') ? `./${full}` : full)
}

/** Turns ssh's error text into what the user can do about it. */
function explain(server: ProjectServer, stderr: string): string {
  const at = serverName(server)
  if (/Permission denied \(/i.test(stderr)) {
    return `${at} refused the sign-in. This works with SSH keys only: check the account name and key file in the project's settings, or add your key to the server with "ssh-copy-id".`
  }
  if (/Connection refused/i.test(stderr)) return `${at} does not accept SSH connections.`
  if (/timed out|No route to host|Host is down/i.test(stderr)) return `${at} did not answer.`
  if (/Could not resolve hostname/i.test(stderr))
    return `No server called ${server.host} was found.`
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(stderr)) {
    return `${at} is not the server this Mac connected to before under that name, so the connection was refused. If the server was replaced, remove its old entry with "ssh-keygen -R ${server.host}" in Terminal.`
  }
  const lines = stderr
    .split('\n')
    .map((l) => l.trim())
    // The note about a newly remembered server is not the error.
    .filter((l) => l && !/^Warning: Permanently added/i.test(l))
  return lines.slice(-3).join(' ').slice(0, 600) || 'The command failed.'
}

/**
 * Runs one command line on the server and returns what it printed. `accept` lists exit codes
 * besides 0 that are not failures.
 */
async function ssh(
  server: ProjectServer,
  command: string,
  options: { input?: string; timeout?: number; accept?: number[] } = {}
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  let key: string | undefined
  if (server.keyPath) {
    key = server.keyPath.startsWith('~/')
      ? join(homedir(), server.keyPath.slice(2))
      : server.keyPath
    if (!existsSync(key)) throw new Error(`There is no key file at ${server.keyPath} on this Mac.`)
  }
  const res = await run(
    '/usr/bin/ssh',
    [
      // No terminal: a server asking for a password fails instead of waiting.
      '-o',
      'BatchMode=yes',
      // A server seen for the first time is remembered; one whose identity changed is refused.
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'ConnectTimeout=10',
      ...(server.port ? ['-p', String(server.port)] : []),
      ...(key ? ['-i', key, '-o', 'IdentitiesOnly=yes'] : []),
      '--',
      server.user ? `${server.user}@${server.host}` : server.host,
      command
    ],
    options.input ?? '',
    options.timeout ?? 60_000
  )
  if (res.code === null) throw new Error(`${serverName(server)} took too long and was stopped.`)
  // 255 is ssh's own failure; anything else is the command's.
  if (res.code !== 0 && (res.code === 255 || !options.accept?.includes(res.code))) {
    throw new Error(explain(server, res.stderr))
  }
  return res
}

/** Signs in and does nothing else. Resolves to the account it signed in as. */
export async function testServer(server: ProjectServer): Promise<string> {
  const res = await ssh(server, 'whoami', { timeout: 20_000 })
  return res.stdout.trim()
}

export interface RemoteEntry {
  name: string
  type: 'file' | 'folder' | 'link'
  bytes?: number
  modified: string
}

/** What is in a folder on the server. */
export async function listFolder(server: ProjectServer, path: string): Promise<RemoteEntry[]> {
  const res = await ssh(server, `LC_ALL=C ls -la -- ${remotePath(server, path)}`)
  return res.stdout
    .split('\n')
    .map((line) => /^([-dl])\S+\s+\S+\s+\S+\s+\S+\s+(\d+)\s+(\S+\s+\S+\s+\S+)\s+(.+)$/.exec(line))
    .filter((m) => m !== null && m[4] !== '.' && m[4] !== '..')
    .map((m) => ({
      name: m![4],
      type: ({ '-': 'file', d: 'folder', l: 'link' } as const)[m![1] as '-' | 'd' | 'l'],
      bytes: m![1] === '-' ? Number(m![2]) : undefined,
      modified: m![3]
    }))
}

/** The most of a file that is read in one go. */
const READ_BYTES = 200_000

/**
 * The text of a file on the server: its start, or with `tail` its last lines, or with
 * `contains` only the lines holding that text (numbered, the last `tail` or 200 of them).
 */
export async function readFile(
  server: ProjectServer,
  path: string,
  options: { tail?: number; contains?: string } = {}
): Promise<string> {
  if (!path.trim()) throw new Error('Give the path of a file.')
  const file = remotePath(server, path)
  const lines = Math.min(Math.max(Math.trunc(options.tail ?? 0), 0), 5000)
  let command = `head -c ${READ_BYTES} -- ${file}`
  if (options.contains) {
    if (/[\n\r\0]/.test(options.contains)) throw new Error('Search for one line of text.')
    command = `grep -n -i -F -e ${quote(options.contains)} -- ${file} | tail -n ${lines || 200}`
  } else if (lines) {
    command = `tail -n ${lines} -- ${file} | tail -c ${READ_BYTES}`
  }
  // grep ends with 1 when no line matches, which is an answer, not a failure.
  const res = await ssh(server, command, { accept: options.contains ? [1] : [] })
  if (res.stderr.trim() && !res.stdout) throw new Error(explain(server, res.stderr))
  if (res.stdout.slice(0, 8000).includes('\0')) throw new Error('This is a binary file, not text.')
  return res.stdout
}

/** Writes text as a file on the server, replacing any file already there. */
export async function writeFile(
  server: ProjectServer,
  path: string,
  content: string
): Promise<void> {
  if (!path.trim()) throw new Error('Give the path of a file.')
  await ssh(server, `cat > ${remotePath(server, path)}`, { input: content, timeout: 120_000 })
}

/** Runs a command line in the project's folder on the server. */
export async function runCommand(
  server: ProjectServer,
  command: string
): Promise<{ exitCode: number; output: string; errors: string }> {
  if (!command.trim() || /\0/.test(command)) throw new Error('Give a command to run.')
  const cd = server.path ? `cd ${remotePath(server, '')} && ` : ''
  // Any exit code is the command's own result, to be reported rather than thrown.
  const res = await ssh(server, `${cd}${command}`, {
    timeout: 5 * 60_000,
    accept: Array.from({ length: 254 }, (_, n) => n + 1)
  })
  return { exitCode: res.code ?? 0, output: res.stdout, errors: res.stderr }
}
