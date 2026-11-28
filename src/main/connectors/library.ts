import { randomUUID } from 'crypto'
import { app } from 'electron'
import { existsSync } from 'fs'
import { copyFile, mkdir, rm, stat, writeFile } from 'fs/promises'
import { basename, join } from 'path'
import type {
  EmailSource,
  KnowledgeAdded,
  LibraryFile,
  LibraryFolder,
  LibraryListing
} from '../../shared/types'
import {
  addLibraryFile,
  addLibraryFolder,
  getLibraryFile,
  listLibraryFiles,
  listLibraryFolders,
  listProjectFiles,
  listProjects,
  projectAttachments,
  projectFileCounts,
  removeLibraryFile,
  removeLibraryFolder,
  renameLibraryFolder,
  type StoredLibraryFile,
  type StoredLibraryFolder
} from '../store/db'
import { attachmentPath, removeAttachment } from './projects/attachments'
import { knowledgePath, MAX_BYTES, removeKnowledge } from './projects/knowledge'

// The Files tab: every file the app keeps itself, shown as folders two levels deep. Projects
// holds a folder for each project, with its knowledge base and the files on its tickets; those
// files stay where they are kept and are only listed here. Beside it are folders of the user's
// own (Invoices, Receipts and whatever they add), whose files are copied into the app's folder
// like the others. A file saved from an email carries the email it came from.

/** The most files one of the user's folders holds. */
const MAX_FILES = 2000
const PROJECTS = 'Projects'

const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)

/** Where the files of the user's folders are kept: one folder per file, holding it under its own name. */
function dir(folderId: string, fileId?: string): string {
  if (!isId(folderId) || (fileId !== undefined && !isId(fileId))) {
    throw new Error('That file could not be found.')
  }
  return join(app.getPath('userData'), 'library', folderId, ...(fileId ? [fileId] : []))
}

const pathOf = (file: StoredLibraryFile): string =>
  join(dir(file.folderId, file.id), basename(file.name))

/** A name fit to keep a file under: no folders, nothing hidden, not too long. */
const safeName = (name: string): string =>
  basename(String(name).replace(/[\\:\0]/g, '_'))
    .replace(/^\.+/, '')
    .slice(0, 200) || 'file'

const folderPath = (id: string): string => `folders/${id}`

const asFolder = (f: StoredLibraryFolder): LibraryFolder => ({
  path: folderPath(f.id),
  name: f.name,
  kind: 'folder',
  files: f.files
})

/** The folder of the user's own a path names. Throws if there is none. */
function folderAt(path: unknown): StoredLibraryFolder {
  const id = typeof path === 'string' && path.startsWith('folders/') ? path.slice(8) : ''
  const folder = listLibraryFolders().find((f) => f.id === id)
  if (!folder) throw new Error('That folder no longer exists.')
  return folder
}

/** What is in a folder of the Files tab; the empty path is the top level. */
export function listLibrary(path: unknown): LibraryListing {
  const where = typeof path === 'string' ? path : ''
  if (where === '') {
    const counts = projectFileCounts()
    const projects = listProjects()
    return {
      folders: [
        {
          path: 'projects',
          name: PROJECTS,
          kind: 'projects',
          files: projects.reduce((sum, p) => sum + (counts.get(p.id) ?? 0), 0)
        },
        ...listLibraryFolders().map(asFolder)
      ],
      files: []
    }
  }
  if (where === 'projects') {
    const counts = projectFileCounts()
    return {
      folders: listProjects()
        .map((p): LibraryFolder => ({
          path: `projects/${p.id}`,
          name: p.title,
          kind: 'project',
          files: counts.get(p.id) ?? 0
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      files: []
    }
  }
  if (where.startsWith('projects/')) {
    const project = listProjects().find((p) => p.id === where.slice(9))
    if (!project) throw new Error('That project no longer exists.')
    const files: LibraryFile[] = [
      ...listProjectFiles(project.id).map((f): LibraryFile => ({
        id: f.id,
        kind: 'knowledge',
        name: f.name,
        bytes: f.bytes,
        addedAt: f.addedAt,
        email: f.email
      })),
      ...projectAttachments(project.id).map((f): LibraryFile => ({ ...f, kind: 'ticket' }))
    ]
    return { folders: [], files: files.sort((a, b) => b.addedAt - a.addedAt) }
  }
  return {
    folders: [],
    files: listLibraryFiles(folderAt(where).id).map((f): LibraryFile => ({
      id: f.id,
      kind: 'file',
      name: f.name,
      bytes: f.bytes,
      addedAt: f.addedAt,
      email: f.email
    }))
  }
}

/** A folder's name as given, tidied. Throws if it cannot be used. */
function cleanName(name: unknown, except?: string): string {
  const clean = String(name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  if (!clean) throw new Error('Give the folder a name.')
  const taken = [
    PROJECTS,
    ...listLibraryFolders()
      .filter((f) => f.id !== except)
      .map((f) => f.name)
  ]
  if (taken.some((n) => n.toLowerCase() === clean.toLowerCase())) {
    throw new Error(`There is already a folder called ${clean}.`)
  }
  return clean
}

export const newLibraryFolder = (name: unknown): LibraryFolder =>
  asFolder(addLibraryFolder(cleanName(name)))

export function renameFolder(path: unknown, name: unknown): void {
  const folder = folderAt(path)
  const clean = cleanName(name, folder.id)
  if (clean !== folder.name) renameLibraryFolder(folder.id, clean)
}

/** Deletes one of the user's folders and the app's copies of the files in it. */
export async function deleteFolder(path: unknown): Promise<void> {
  const folder = folderAt(path)
  removeLibraryFolder(folder.id)
  await rm(dir(folder.id), { recursive: true, force: true })
}

/** Keeps one file in a folder: `put` writes it at the path it is given. Throws with why not. */
async function keep(
  folder: StoredLibraryFolder,
  name: string,
  bytes: number,
  put: (path: string) => Promise<void>,
  email?: EmailSource
): Promise<StoredLibraryFile> {
  if (bytes > MAX_BYTES) throw new Error('is too large (over 40 MB).')
  if (listLibraryFiles(folder.id).length >= MAX_FILES) {
    throw new Error(`was not added: a folder holds at most ${MAX_FILES} files.`)
  }
  const file: StoredLibraryFile = {
    id: randomUUID(),
    folderId: folder.id,
    name: safeName(name),
    bytes,
    addedAt: Date.now(),
    email
  }
  const into = dir(folder.id, file.id)
  await mkdir(into, { recursive: true })
  try {
    await put(join(into, file.name))
  } catch (err) {
    await rm(into, { recursive: true, force: true })
    throw new Error('could not be read.', { cause: err })
  }
  // The folder may have been deleted while the file was being copied.
  if (!listLibraryFolders().some((f) => f.id === folder.id)) {
    await rm(into, { recursive: true, force: true })
    throw new Error('was not added: the folder no longer exists.')
  }
  addLibraryFile(file, folder.name)
  return file
}

/** Copies files from this Mac into one of the user's folders. One that cannot be taken is named in `problems`. */
export async function addToLibrary(path: unknown, paths: string[]): Promise<KnowledgeAdded> {
  const folder = folderAt(path)
  const problems: string[] = []
  let added = 0
  for (const source of paths.filter(Boolean).slice(0, 200)) {
    try {
      const info = await stat(source).catch((err) => {
        throw new Error('could not be found.', { cause: err })
      })
      if (!info.isFile()) throw new Error('is a folder; add the files in it instead.')
      await keep(folder, basename(source), info.size, (to) => copyFile(source, to))
      added++
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      problems.push(`${basename(String(source)).slice(0, 200)} ${reason}`)
    }
  }
  return { added, problems }
}

/**
 * Keeps a file that is not on this Mac, such as an email's attachment, in one of the user's
 * folders. A file already there under the same name and size is not kept again; `already`
 * says so.
 */
export async function keepInLibrary(
  path: unknown,
  name: string,
  bytes: Uint8Array,
  email?: EmailSource
): Promise<{ name: string; folder: string; already: boolean }> {
  const folder = folderAt(path)
  const label = safeName(name)
  const same = listLibraryFiles(folder.id).find(
    (f) => f.name === label && f.bytes === bytes.byteLength
  )
  if (!same) {
    try {
      await keep(folder, label, bytes.byteLength, (to) => writeFile(to, bytes), email)
    } catch (err) {
      throw new Error(`${label} ${err instanceof Error ? err.message : String(err)}`, {
        cause: err
      })
    }
  }
  return { name: label, folder: folder.name, already: Boolean(same) }
}

/** Where the app keeps a file the Files tab lists, to open it. Throws if it is gone. */
export function libraryPath(kind: unknown, id: unknown): string {
  if (kind === 'knowledge') return knowledgePath(String(id))
  if (kind === 'ticket') return attachmentPath(id)
  const file = getLibraryFile(String(id))
  if (!file || !existsSync(pathOf(file))) throw new Error('That file could not be found.')
  return pathOf(file)
}

/** Deletes the app's copy of a file the Files tab lists, wherever it is kept. */
export async function removeFromLibrary(kind: unknown, id: unknown): Promise<void> {
  if (kind === 'knowledge') return removeKnowledge(String(id))
  if (kind === 'ticket') return void (await removeAttachment(id))
  const file = removeLibraryFile(String(id))
  if (file) await rm(dir(file.folderId, file.id), { recursive: true, force: true })
}
