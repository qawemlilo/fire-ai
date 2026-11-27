import { app } from 'electron'
import { spawn } from 'child_process'
import { lookup } from 'dns/promises'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { connect } from 'net'
import { networkInterfaces } from 'os'
import { basename, extname, isAbsolute, join } from 'path'
import { z } from 'zod'
import { clip, defineTool, type ToolRecord } from '../ai/tooldef'
import { isPrivateHost } from './web'

// The local network: finding the devices on it, and moving files to and from the ones that
// allow SSH sign-in with a key. Everything runs through the system's own arp, ping and sftp,
// so it uses the user's existing SSH keys and settings and the app never sees a password.
// Only addresses on the local network are accepted, so nothing here can reach the internet.

export interface Ran {
  code: number | null
  stdout: string
  stderr: string
}

export function run(command: string, args: string[], input = '', timeout = 30_000): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { timeout })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout, stderr }))
    child.stdin.end(input)
  })
}

/** Runs tasks a few at a time, so a sweep of the network does not start 250 processes at once. */
async function pooled<T>(tasks: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < tasks.length) {
        const n = next++
        out[n] = await tasks[n]()
      }
    })
  )
  return out
}

const portOpen = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 700 })
    const done = (open: boolean): void => {
      socket.destroy()
      resolve(open)
    }
    socket.on('connect', () => done(true))
    socket.on('timeout', () => done(false))
    socket.on('error', () => done(false))
  })

interface Device {
  ip: string
  name?: string
  mac?: string
  /** Ways in that answered: "ssh" means the file tools can work with it. */
  services: string[]
  note?: string
}

/** This Mac's addresses on local networks, one per connected interface. */
function ownAddresses(): { ip: string; mac: string }[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal && isPrivateHost(a.address))
    .map((a) => ({ ip: a!.address, mac: a!.mac }))
}

/**
 * Devices on this Mac's local networks. Every address next to this Mac's is pinged once so
 * quiet devices answer, then the system's own table of neighbours is read.
 */
async function listDevices(): Promise<Device[]> {
  const own = ownAddresses()
  if (own.length === 0) throw new Error('This Mac is not connected to a local network.')

  // The 254 addresses sharing the first three numbers; larger networks are not swept in full.
  const prefixes = [...new Set(own.map((a) => a.ip.split('.').slice(0, 3).join('.')))]
  await pooled(
    prefixes.flatMap((p) =>
      Array.from(
        { length: 254 },
        (_, n) => () => run('/sbin/ping', ['-c', '1', '-W', '500', `${p}.${n + 1}`], '', 3000)
      )
    ),
    64
  )

  // "name (192.168.1.5) at aa:bb:cc:dd:ee:ff on en0 ..."; the name is "?" when unknown.
  const table = await run('/usr/sbin/arp', ['-a'], '', 20_000)
  const found = new Map<string, Device>()
  for (const line of table.stdout.split('\n')) {
    const m = /^(\S+) \((\d+\.\d+\.\d+\.\d+)\) at ([0-9a-f:]+) /i.exec(line)
    if (!m || m[3] === 'ff:ff:ff:ff:ff:ff') continue
    const [, name, ip, mac] = m
    if (!prefixes.some((p) => ip.startsWith(`${p}.`)) || ip.endsWith('.255')) continue
    found.set(ip, { ip, name: name === '?' ? undefined : name, mac, services: [] })
  }
  for (const a of own) found.set(a.ip, { ip: a.ip, mac: a.mac, services: [], note: 'This Mac' })

  const devices = [...found.values()]
  await pooled(
    devices.map((d) => async () => {
      const [ssh, smb] = await Promise.all([portOpen(d.ip, 22), portOpen(d.ip, 445)])
      if (ssh) d.services.push('ssh')
      if (smb) d.services.push('smb file sharing')
    }),
    32
  )
  const order = (d: Device): number =>
    d.ip.split('.').reduce((n, part) => n * 256 + Number(part), 0)
  return devices.sort((a, b) => order(a) - order(b))
}

const deviceInput = {
  device: z
    .string()
    .describe('IP address or name of a device on the local network, from network_list_devices'),
  user: z
    .string()
    .optional()
    .describe('Account name on the device; defaults to the SSH settings or this Mac’s user name')
}

/** The sftp destination, after checking it names a device on the local network and nothing else. */
async function target(device: string, user?: string): Promise<string> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(device)) {
    throw new Error('Give the device as an IP address or a plain host name.')
  }
  if (user !== undefined && !/^[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(user)) {
    throw new Error('That account name has characters that are not allowed.')
  }
  const { address } = await lookup(device, { family: 4 }).catch(() => {
    throw new Error(`No device called "${device}" could be found on the network.`)
  })
  if (!isPrivateHost(address)) {
    throw new Error(`${device} is not on the local network, so it is out of reach of this tool.`)
  }
  return user ? `${user}@${device}` : device
}

/** A remote path as sftp wants it written. Wildcards are refused so one name means one file. */
function quoted(path: string): string {
  if (!path.trim() || /[\n\r]/.test(path)) throw new Error('Give a file path.')
  if (/[*?[\]]/.test(path)) {
    throw new Error(
      'Paths with * ? [ or ] are not supported, to avoid touching more than one file.'
    )
  }
  return `"${path.replace(/(["\\])/g, '\\$1')}"`
}

/** Turns sftp's and ssh's error text into what the user can do about it. */
function explain(device: string, stderr: string): string {
  const text = stderr.trim().split('\n').filter(Boolean).pop() ?? 'The connection failed.'
  if (/Permission denied \(/i.test(stderr)) {
    return `${device} refused the sign-in. This works with SSH keys only: set one up with "ssh-copy-id user@${device}" in Terminal, or give the right account name.`
  }
  if (/Connection refused/i.test(stderr)) {
    return `${device} does not accept SSH connections. Turn on Remote Login (macOS) or the SSH server on that device.`
  }
  if (/timed out|No route to host|Host is down/i.test(stderr)) {
    return `${device} did not answer. It may be asleep, off, or not on this network.`
  }
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(stderr)) {
    return `${device} is not the device this Mac connected to before under that name or address, so the connection was refused. If the device was replaced or reinstalled, remove its old entry with "ssh-keygen -R ${device}" in Terminal.`
  }
  return text.replace(/^(sftp|ssh): /, '')
}

/** Runs sftp commands on a device and returns what they printed. Stops at the first failure. */
async function sftp(device: string, user: string | undefined, commands: string[]): Promise<string> {
  const destination = await target(device, user)
  const res = await run(
    '/usr/bin/sftp',
    [
      '-b',
      '-',
      // Keys only: with no terminal there is nowhere to type a password.
      '-o',
      'BatchMode=yes',
      // A device seen for the first time is remembered; one whose identity changed is refused.
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'ConnectTimeout=8',
      destination
    ],
    `${commands.join('\n')}\n`,
    10 * 60_000
  )
  if (res.code !== 0) throw new Error(explain(device, res.stderr))
  return res.stdout
}

/** Where fetched files go: Downloads/FireAI/<device>/, never over an existing file. */
function localCopyPath(device: string, remotePath: string): string {
  const folder = join(app.getPath('downloads'), 'FireAI', device)
  mkdirSync(folder, { recursive: true })
  const name = basename(remotePath) || 'file'
  const ext = extname(name)
  let path = join(folder, name)
  for (let n = 2; existsSync(path); n++) {
    path = join(folder, `${name.slice(0, name.length - ext.length)} ${n}${ext}`)
  }
  return path
}

export const networkTools: ToolRecord = {
  network_list_devices: defineTool({
    description:
      "List the devices connected to the user's local network: IP address, name and hardware address where known, and whether each accepts SSH (needed for the file tools) or SMB file sharing. Takes several seconds.",
    input: z.object({}),
    label: () => 'Looking for devices on the network',
    run: async () => listDevices(),
    summary: (out: unknown[]) => `${out.length} device${out.length === 1 ? '' : 's'}`
  }),

  network_list_files: defineTool({
    description:
      'List a folder on a device on the local network, over SSH. Use it to find the exact path of a file before getting, replacing or deleting it. An empty path lists the home folder.',
    input: z.object({
      ...deviceInput,
      path: z.string().default('').describe('Folder on the device, e.g. "Documents" or "/var/log"')
    }),
    label: (i) => `Listing ${i.path || 'the home folder'} on ${i.device}`,
    run: async (i) => {
      const out = await sftp(i.device, i.user, [`ls -la ${i.path ? quoted(i.path) : ''}`])
      return out
        .split('\n')
        .map((line) =>
          /^([-dl])\S+\s+\S+\s+\S+\s+\S+\s+(\d+)\s+(\S+\s+\S+\s+\S+)\s+(.+)$/.exec(line)
        )
        .filter((m) => m !== null && m[4] !== '.' && m[4] !== '..')
        .map((m) => ({
          name: m![4],
          type: { '-': 'file', d: 'folder', l: 'link' }[m![1]],
          bytes: m![1] === '-' ? Number(m![2]) : undefined,
          modified: m![3]
        }))
    },
    summary: (out: unknown[]) => `${out.length} entr${out.length === 1 ? 'y' : 'ies'}`
  }),

  network_get_file: defineTool({
    description:
      'Copy a file from a device on the local network to this Mac, over SSH. It is saved in the Downloads folder under FireAI/<device>/ and the saved path is returned. Set read to true only when the user wants you to work with what the file says; its text is then returned too.',
    input: z.object({
      ...deviceInput,
      path: z.string().describe('Path of the file on the device'),
      read: z.boolean().default(false).describe('Also return the text of the file')
    }),
    label: (i) => `Getting ${basename(i.path)} from ${i.device}`,
    run: async (i) => {
      const saved = localCopyPath(i.device, i.path)
      await sftp(i.device, i.user, [`get ${quoted(i.path)} ${quoted(saved)}`])
      const bytes = statSync(saved).size
      const result: Record<string, unknown> = { status: 'Saved on this Mac', savedTo: saved, bytes }
      if (i.read) {
        const data = readFileSync(saved)
        if (data.subarray(0, 8000).includes(0)) result.note = 'This is a binary file, not text.'
        else result.content = clip(data.toString('utf8'))
      }
      return result
    },
    summary: () => 'Saved to Downloads'
  }),

  network_save_file: defineTool({
    description:
      'Save a file onto a device on the local network, over SSH, replacing any file already at that path. Give either localPath (a file on this Mac to copy) or content (text to write).',
    input: z.object({
      ...deviceInput,
      path: z.string().describe('Where to put it on the device, including the file name'),
      localPath: z.string().optional().describe('Full path of a file on this Mac to send'),
      content: z.string().optional().describe('Text to save as the file, instead of localPath')
    }),
    label: (i) => `Saving ${basename(i.path)} to ${i.device}`,
    approval: (i) => ({
      title: 'Save this file to the device?',
      confirmLabel: 'Save file',
      fields: [
        { label: 'Device', value: i.user ? `${i.user}@${i.device}` : i.device },
        { label: 'Save as', value: i.path },
        ...(i.localPath ? [{ label: 'From this Mac', value: i.localPath }] : []),
        { label: 'Note', value: 'Replaces any file already at that path.' }
      ],
      body: i.localPath ? undefined : i.content
    }),
    run: async (i) => {
      if (!i.localPath && i.content === undefined) {
        throw new Error('Give localPath or content.')
      }
      if (i.localPath) {
        if (!isAbsolute(i.localPath) || !existsSync(i.localPath)) {
          throw new Error(`There is no file at ${i.localPath} on this Mac.`)
        }
        if (!statSync(i.localPath).isFile()) throw new Error('Only single files can be sent.')
        await sftp(i.device, i.user, [`put ${quoted(i.localPath)} ${quoted(i.path)}`])
      } else {
        await sendText(i.device, i.user, i.path, i.content ?? '')
      }
      return { status: `Saved to ${i.device}`, path: i.path }
    },
    summary: () => 'Saved'
  }),

  network_delete_file: defineTool({
    description:
      'Delete one file on a device on the local network, over SSH. This cannot be undone. Folders are not deleted. Confirm the exact path with network_list_files first.',
    input: z.object({
      ...deviceInput,
      path: z.string().describe('Path of the file on the device')
    }),
    label: (i) => `Deleting ${basename(i.path)} on ${i.device}`,
    approval: (i) => ({
      title: 'Delete this file from the device?',
      confirmLabel: 'Delete file',
      fields: [
        { label: 'Device', value: i.user ? `${i.user}@${i.device}` : i.device },
        { label: 'File', value: i.path },
        { label: 'Note', value: 'This cannot be undone.' }
      ]
    }),
    run: async (i) => {
      await sftp(i.device, i.user, [`rm ${quoted(i.path)}`])
      return { status: `Deleted from ${i.device}`, path: i.path }
    },
    summary: () => 'Deleted'
  })
}

/** Sends text as a file by way of a temporary file on this Mac, removed afterwards. */
async function sendText(
  device: string,
  user: string | undefined,
  path: string,
  content: string
): Promise<void> {
  const folder = mkdtempSync(join(app.getPath('temp'), 'fireai-send-'))
  const file = join(folder, 'file')
  try {
    writeFileSync(file, content, { mode: 0o600 })
    await sftp(device, user, [`put ${quoted(file)} ${quoted(path)}`])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
