import { app, shell } from 'electron'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { basename, extname, join } from 'path'
import type { EmailAttachment, FeedCard } from '../../../shared/types'
import { listFeed, record } from '../../store/db'
import { projectOrThrow } from '../projects'
import { attachToKnowledge, MAX_BYTES } from '../projects/knowledge'
import { uploadBytes } from './drive'
import { attachmentBytes } from './gmail'

// What the Download, Save to Drive and Save to knowledge buttons on an email card do. All are
// the user's own clicks on a file they can see named on the card, so none goes through the
// approval gate.

/**
 * The attachment a card lists. The window names a card and one of its attachments, never a
 * message, so it can reach only files on emails that are on screen.
 */
function find(cardId: string, attachmentId: string): { card: FeedCard; file: EmailAttachment } {
  const card = listFeed().find((c) => c.id === cardId && c.source === 'gmail')
  const file = card?.attachments?.find((a) => a.id === attachmentId)
  if (!card || !file) throw new Error('This attachment is no longer available.')
  return { card, file }
}

/** The sender chose the name: keep it to one plain file name that cannot point anywhere else. */
function safeName(name: string): string {
  // The last piece of whatever path it claims to be, with either kind of slash.
  const clean = basename(name.replace(/\p{Cc}/gu, '').replace(/\\/g, '/'))
    .replace(/:/g, '_')
    .replace(/^\.+/, '')
    .trim()
  const ext = extname(clean).slice(0, 20)
  const stem = clean.slice(0, clean.length - extname(clean).length).slice(0, 180)
  return `${stem}${ext}` || 'attachment'
}

/** Files saved since launch, the only ones `revealDownload` will show. */
const saved = new Set<string>()

/** Saves an attachment to the Downloads folder, never over an existing file. Returns its path. */
export async function downloadAttachment(cardId: string, attachmentId: string): Promise<string> {
  const { card, file } = find(cardId, attachmentId)
  const bytes = await attachmentBytes(file)
  const name = safeName(file.name)
  const ext = extname(name)
  const folder = app.getPath('downloads')
  for (let n = 1; ; n++) {
    const path = join(
      folder,
      n === 1 ? name : `${name.slice(0, name.length - ext.length)} ${n}${ext}`
    )
    try {
      // Fails rather than replaces if the name is taken.
      await writeFile(path, bytes, { flag: 'wx' })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST' && n < 1000) continue
      throw err
    }
    saved.add(path)
    record('attachment.downloaded', `Downloaded ${name} from the email: ${card.title}`, {
      path,
      from: card.meta
    })
    return path
  }
}

export function revealDownload(path: string): void {
  if (saved.has(path)) shell.showItemInFolder(path)
}

/** Copies an attachment into a Google Drive folder. */
export async function saveAttachmentToDrive(
  cardId: string,
  attachmentId: string,
  folderId: string
): Promise<{ name: string; url: string }> {
  const { card, file } = find(cardId, attachmentId)
  const made = await uploadBytes(
    safeName(file.name),
    file.mimeType,
    await attachmentBytes(file),
    folderId
  )
  record('attachment.saved', `Saved ${made.name} to Google Drive from the email: ${card.title}`, {
    fileId: made.id,
    folderId,
    link: made.url,
    from: card.meta
  })
  return { name: made.name, url: made.url }
}

/**
 * Copies an attachment into the knowledge base of the project its card is filed under. The
 * window says which project its button named; if the card has since been filed elsewhere,
 * nothing is saved. A file already there under the same name and size is not added again.
 */
export async function saveAttachmentToKnowledge(
  cardId: string,
  attachmentId: string,
  projectId: string
): Promise<{ name: string; projectId: string }> {
  const { card, file } = find(cardId, attachmentId)
  if (!card.projectId || card.projectId !== projectId) {
    throw new Error('This update is no longer filed under that project.')
  }
  const project = projectOrThrow(projectId)
  const name = safeName(file.name)
  if (file.size > MAX_BYTES) throw new Error(`${name} is too large (over 40 MB).`)
  const bytes = await attachmentBytes(file)
  // The knowledge base copies files from disk, so the attachment passes through a folder of
  // its own, under its own name.
  const dir = await mkdtemp(join(app.getPath('temp'), 'fire-ai-attachment-'))
  try {
    const path = join(dir, name)
    await writeFile(path, bytes, { flag: 'wx' })
    const kept = await attachToKnowledge(project, path).catch((err) => {
      const reason = err instanceof Error ? err.message : String(err)
      throw new Error(reason.replace(/^It /, `${name} `), { cause: err })
    })
    record(
      'attachment.kept',
      `Saved ${kept.name} to the knowledge base of ${project.title} from the email: ${card.title}`,
      { fileId: kept.id, projectId: project.id, from: card.meta }
    )
    return { name: kept.name, projectId: project.id }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
