import { z } from 'zod'
import type { ApprovalPreview, DriveFolder } from '../../../shared/types'
import { clip, defineTool, type ToolRecord } from '../../ai/tooldef'
import { pdfText } from '../../pdf'
import { gfetch, gjson } from './auth'

const API = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

const GOOGLE_DOC = 'application/vnd.google-apps.document'
const GOOGLE_SHEET = 'application/vnd.google-apps.spreadsheet'
const GOOGLE_SLIDES = 'application/vnd.google-apps.presentation'
const PDF = 'application/pdf'
/** Largest PDF that is downloaded for reading, and the most text one call returns. */
const MAX_PDF_BYTES = 50_000_000
const MAX_PDF_TEXT = 40_000

interface DriveFile {
  id: string
  name: string
  mimeType: string
  modifiedTime?: string
  webViewLink?: string
  /** Bytes, as text. Missing for Google's own document types. */
  size?: string
  owners?: { displayName: string }[]
}

const GOOGLE_FOLDER = 'application/vnd.google-apps.folder'
/** Files in shared drives are reachable only when a request says it can handle them. */
const ALL_DRIVES = 'supportsAllDrives=true'
const TEXT_TYPE = /^text\/|json|xml|csv|markdown|javascript|yaml/

const typeName = (mime: string): string =>
  ({
    [GOOGLE_DOC]: 'Google Doc',
    [GOOGLE_SHEET]: 'Google Sheet',
    [GOOGLE_SLIDES]: 'Google Slides',
    [GOOGLE_FOLDER]: 'Folder',
    [PDF]: 'PDF'
  })[mime] ?? mime

const linkTo = (file: DriveFile): { label: string; url: string } => ({
  label: 'Open in Google Drive',
  url: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view`
})

/** What the user needs to recognise a file before agreeing to change or delete it. */
const describeFile = (fileId: string): Promise<DriveFile> =>
  gjson<DriveFile>(
    `${API}/${encodeURIComponent(fileId)}?${ALL_DRIVES}&fields=id,name,mimeType,webViewLink,modifiedTime,size,owners(displayName)`
  )

const fileFields = (file: DriveFile): ApprovalPreview['fields'] => [
  { label: 'File', value: file.name },
  { label: 'Type', value: typeName(file.mimeType) },
  ...(file.owners?.length
    ? [{ label: 'Owner', value: file.owners.map((o) => o.displayName).join(', ') }]
    : []),
  ...(file.modifiedTime
    ? [{ label: 'Last changed', value: new Date(file.modifiedTime).toLocaleString() }]
    : [])
]

/** The type to upload new content as, so Drive converts it for Google's own document types. */
function uploadType(file: DriveFile): string {
  if (file.mimeType === GOOGLE_DOC) return 'text/markdown'
  if (file.mimeType === GOOGLE_SHEET) return 'text/csv'
  if (TEXT_TYPE.test(file.mimeType)) return file.mimeType
  throw new Error(
    `The content of a ${typeName(file.mimeType)} cannot be replaced from here; it can only be renamed.`
  )
}

/**
 * Creates a Google file by uploading plain content and letting Drive convert it:
 * Markdown becomes a Doc, CSV becomes a Sheet.
 */
const createConverted = (
  name: string,
  targetMime: string,
  sourceMime: string,
  content: string
): Promise<DriveFile> => upload({ name, mimeType: targetMime }, sourceMime, content)

/** Creates a file from its description (name, type, folder) and its content in one request. */
async function upload(
  metadata: { name: string; mimeType?: string; parents?: string[] },
  sourceMime: string,
  content: string
): Promise<DriveFile> {
  const boundary = `assistant-${Date.now()}`
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${sourceMime}; charset=UTF-8`,
    '',
    content,
    `--${boundary}--`
  ].join('\r\n')
  const res = await gfetch(
    `${UPLOAD}?uploadType=multipart&${ALL_DRIVES}&fields=id,name,mimeType,webViewLink`,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body
    }
  )
  return res.json() as Promise<DriveFile>
}

const DRIVE_ID = /^[\w-]+$/

function folderId(id: string | undefined): string {
  if (id === undefined) return 'root'
  if (!DRIVE_ID.test(id)) throw new Error('That is not a Google Drive folder.')
  return id
}

/** The folders directly inside a folder, by name. Without an id: the top of My Drive. */
export async function listFolders(parentId?: string): Promise<DriveFolder[]> {
  const params = new URLSearchParams({
    q: `'${folderId(parentId)}' in parents and mimeType = '${GOOGLE_FOLDER}' and trashed = false`,
    orderBy: 'name_natural',
    pageSize: '500',
    fields: 'files(id,name)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true'
  })
  return (await gjson<{ files: DriveFolder[] }>(`${API}?${params}`)).files.map((f) => ({
    id: f.id,
    name: f.name
  }))
}

/** Whether a folder already holds a file of this name and size. */
export async function folderHasFile(
  parentId: string,
  name: string,
  bytes: number
): Promise<boolean> {
  const quoted = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const params = new URLSearchParams({
    q: `'${folderId(parentId)}' in parents and name = '${quoted}' and trashed = false`,
    pageSize: '50',
    fields: 'files(id,size)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true'
  })
  const found = await gjson<{ files: { size?: string }[] }>(`${API}?${params}`)
  return found.files.some((f) => Number(f.size) === bytes)
}

/** Makes a folder inside a folder, or at the top of My Drive. */
export async function createFolder(name: string, parentId?: string): Promise<DriveFolder> {
  const title = name.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!title) throw new Error('Give the folder a name.')
  const folder = await gjson<DriveFolder>(`${API}?${ALL_DRIVES}&fields=id,name`, {
    method: 'POST',
    body: JSON.stringify({ name: title, mimeType: GOOGLE_FOLDER, parents: [folderId(parentId)] })
  })
  return { id: folder.id, name: folder.name }
}

/**
 * Puts a file of any kind and size into a Drive folder as it is, with no conversion. Sent in
 * two steps (describe it, then its content), which unlike a single request has no size limit.
 */
export async function uploadBytes(
  name: string,
  mimeType: string,
  bytes: Buffer,
  parentId: string
): Promise<{ id: string; name: string; url: string }> {
  // The type comes from an email; anything unusual is sent as plain bytes.
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType : 'application/octet-stream'
  const start = await gfetch(
    `${UPLOAD}?uploadType=resumable&${ALL_DRIVES}&fields=id,name,mimeType,webViewLink`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': type,
        'X-Upload-Content-Length': String(bytes.length)
      },
      body: JSON.stringify({ name, mimeType: type, parents: [folderId(parentId)] })
    }
  )
  const session = start.headers.get('location')
  if (!session) throw new Error('Google Drive did not accept the upload.')
  const res = await gfetch(session, {
    method: 'PUT',
    headers: { 'Content-Type': type },
    body: new Uint8Array(bytes)
  })
  const file = (await res.json()) as DriveFile
  return { id: file.id, name: file.name ?? name, url: linkTo(file).url }
}

const csvCell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

/** Downloads a PDF and returns as many whole pages of its text, from `fromPage`, as fit. */
async function readPdf(
  meta: DriveFile,
  fromPage: number,
  toPage?: number
): Promise<Record<string, unknown>> {
  if (Number(meta.size ?? 0) > MAX_PDF_BYTES) {
    return { content: null, note: 'This PDF is too large to read here (over 50 MB).' }
  }
  const res = await gfetch(`${API}/${meta.id}?alt=media&${ALL_DRIVES}`)
  let doc
  try {
    doc = await pdfText(await res.arrayBuffer(), fromPage, toPage)
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return {
      content: null,
      note: /password/i.test(reason)
        ? 'This PDF is password-protected and cannot be read.'
        : `This PDF could not be read: ${reason}`
    }
  }
  if (doc.pages.length === 0) {
    return {
      content: null,
      totalPages: doc.totalPages,
      note: `There is no page ${fromPage}; the PDF has ${doc.totalPages} page${doc.totalPages === 1 ? '' : 's'}.`
    }
  }
  const parts: string[] = []
  let length = 0
  let lastPage = fromPage - 1
  for (const p of doc.pages) {
    // Always give at least one page, cut if it alone is too long.
    if (parts.length > 0 && length + p.text.length > MAX_PDF_TEXT) break
    parts.push(`--- Page ${p.page} ---\n${clip(p.text, MAX_PDF_TEXT)}`)
    length += p.text.length
    lastPage = p.page
  }
  const requestedLast = doc.pages[doc.pages.length - 1].page
  return {
    totalPages: doc.totalPages,
    pages: `${fromPage}-${lastPage}`,
    content: parts.join('\n\n'),
    note:
      length === 0
        ? 'These pages hold no text. The PDF is probably a scan (pictures of pages), which cannot be read here.'
        : lastPage < requestedLast
          ? `Stopped at page ${lastPage} to keep this short. Call again with fromPage ${lastPage + 1} for more.`
          : undefined
  }
}

export const driveTools: ToolRecord = {
  drive_search: defineTool({
    description: "Search the user's Google Drive by file name and content.",
    input: z.object({ query: z.string(), max: z.number().int().min(1).max(25).default(10) }),
    label: (i) => `Searching Drive: ${i.query}`,
    run: async (i) => {
      const term = i.query.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
      const params = new URLSearchParams({
        q: `(name contains '${term}' or fullText contains '${term}') and trashed = false`,
        pageSize: String(i.max),
        fields: 'files(id,name,mimeType,modifiedTime,webViewLink)'
      })
      return (await gjson<{ files: DriveFile[] }>(`${API}?${params}`)).files
    },
    summary: (out: unknown[]) => `${out.length} file${out.length === 1 ? '' : 's'}`
  }),

  drive_read_file: defineTool({
    description:
      'Read the text of a Drive file. Docs and Slides come back as plain text, Sheets as CSV (first sheet), PDFs as their text page by page. A long PDF is returned in parts: the result says which pages it covers and how many there are, and fromPage continues from a later page.',
    input: z.object({
      fileId: z.string(),
      fromPage: z.number().int().min(1).default(1).describe('For PDFs: first page to read'),
      toPage: z.number().int().min(1).optional().describe('For PDFs: last page to read')
    }),
    label: () => 'Reading Drive file',
    run: async (i) => {
      const meta = await gjson<DriveFile>(
        `${API}/${i.fileId}?${ALL_DRIVES}&fields=id,name,mimeType,webViewLink,size`
      )
      const exportAs: Record<string, string> = {
        [GOOGLE_DOC]: 'text/plain',
        [GOOGLE_SLIDES]: 'text/plain',
        [GOOGLE_SHEET]: 'text/csv'
      }
      if (meta.mimeType === PDF) return { ...meta, ...(await readPdf(meta, i.fromPage, i.toPage)) }
      let res: Response
      if (exportAs[meta.mimeType]) {
        res = await gfetch(
          `${API}/${i.fileId}/export?mimeType=${encodeURIComponent(exportAs[meta.mimeType])}`
        )
      } else if (TEXT_TYPE.test(meta.mimeType)) {
        res = await gfetch(`${API}/${i.fileId}?alt=media&${ALL_DRIVES}`)
      } else {
        return {
          ...meta,
          content: null,
          note: `Cannot read files of type ${meta.mimeType} as text.`
        }
      }
      return { ...meta, content: clip(await res.text()) }
    }
  }),

  drive_create_file: defineTool({
    description:
      'Create a plain file in Google Drive from text: notes, Markdown, CSV, JSON, HTML and the like. For a Google Doc or Sheet use docs_create or sheets_create instead. Goes in the top level of My Drive unless a folder id (from drive_search) is given.',
    input: z.object({
      name: z.string().min(1).describe('File name including its extension, e.g. "notes.md"'),
      content: z.string(),
      mimeType: z
        .enum(['text/plain', 'text/markdown', 'text/csv', 'application/json', 'text/html'])
        .default('text/plain'),
      folderId: z.string().optional().describe('Id of the Drive folder to put it in')
    }),
    label: (i) => `Creating Drive file: ${i.name}`,
    approval: async (i) => ({
      title: 'Create this file in Google Drive?',
      confirmLabel: 'Create file',
      fields: [
        { label: 'Name', value: i.name },
        {
          label: 'Folder',
          value: i.folderId ? (await describeFile(i.folderId)).name : 'My Drive (top level)'
        }
      ],
      body: i.content
    }),
    run: async (i) => {
      const file = await upload(
        { name: i.name, ...(i.folderId ? { parents: [i.folderId] } : {}) },
        i.mimeType,
        i.content
      )
      return { fileId: file.id, link: linkTo(file).url, status: 'File created' }
    },
    summary: () => 'File created'
  }),

  drive_update_file: defineTool({
    description:
      'Edit an existing Drive file: replace its content, rename it, or both. Content replaces the whole file, so read the file first and give the complete new version. For a Google Doc give Markdown; for a Google Sheet give CSV, which replaces the spreadsheet with a single sheet; for text files give the text. PDFs, Slides, images and other files can only be renamed.',
    input: z.object({
      fileId: z.string(),
      newName: z.string().min(1).optional().describe('New file name, to rename it'),
      content: z.string().optional().describe('The complete new content of the file')
    }),
    label: (i) => (i.content === undefined ? 'Renaming a Drive file' : 'Editing a Drive file'),
    approval: async (i) => {
      if (!i.newName && i.content === undefined) throw new Error('Nothing to change was given.')
      const file = await describeFile(i.fileId)
      if (i.content !== undefined) uploadType(file)
      return {
        title:
          i.content === undefined
            ? 'Rename this Drive file?'
            : 'Replace this Drive file’s content?',
        confirmLabel: i.content === undefined ? 'Rename' : 'Save changes',
        fields: [
          ...fileFields(file),
          ...(i.newName ? [{ label: 'New name', value: i.newName }] : []),
          ...(i.content !== undefined
            ? [
                {
                  label: 'Note',
                  value:
                    file.mimeType === GOOGLE_SHEET
                      ? 'Replaces the whole spreadsheet with one sheet. Earlier versions stay in its version history.'
                      : 'Replaces everything in the file. Earlier versions stay in its version history.'
                }
              ]
            : [])
        ],
        link: linkTo(file),
        body: i.content
      }
    },
    run: async (i) => {
      let file = await describeFile(i.fileId)
      const id = encodeURIComponent(i.fileId)
      if (i.content !== undefined) {
        await gfetch(`${UPLOAD}/${id}?uploadType=media&${ALL_DRIVES}`, {
          method: 'PATCH',
          headers: { 'Content-Type': `${uploadType(file)}; charset=UTF-8` },
          body: i.content
        })
      }
      if (i.newName) {
        file = await gjson<DriveFile>(
          `${API}/${id}?${ALL_DRIVES}&fields=id,name,mimeType,webViewLink`,
          { method: 'PATCH', body: JSON.stringify({ name: i.newName }) }
        )
      }
      return { fileId: file.id, name: file.name, link: linkTo(file).url, status: 'File updated' }
    },
    summary: () => 'Saved'
  }),

  drive_delete_file: defineTool({
    description:
      'Delete a file or folder from Google Drive by moving it to the trash, where it stays recoverable for 30 days. Deleting a folder takes everything inside it along. Only when the user asked for it to be deleted.',
    input: z.object({ fileId: z.string() }),
    label: () => 'Deleting a Drive file',
    approval: async (i) => {
      const file = await describeFile(i.fileId)
      const folder = file.mimeType === GOOGLE_FOLDER
      return {
        title: `Move this ${folder ? 'folder' : 'file'} to the Drive trash?`,
        confirmLabel: 'Move to trash',
        fields: [
          ...fileFields(file),
          {
            label: 'Note',
            value: `${folder ? 'Everything inside the folder goes with it. ' : ''}It can be restored from the Drive trash for 30 days.`
          }
        ],
        link: linkTo(file)
      }
    },
    run: async (i) => {
      const file = await gjson<DriveFile>(
        `${API}/${encodeURIComponent(i.fileId)}?${ALL_DRIVES}&fields=id,name`,
        { method: 'PATCH', body: JSON.stringify({ trashed: true }) }
      )
      return { name: file.name, status: 'Moved to the Drive trash' }
    },
    summary: () => 'Moved to trash'
  }),

  docs_create: defineTool({
    description: 'Create a new Google Doc from Markdown content.',
    input: z.object({ title: z.string(), markdown: z.string() }),
    label: (i) => `Creating doc: ${i.title}`,
    approval: (i) => ({
      title: 'Create this Google Doc?',
      confirmLabel: 'Create doc',
      fields: [{ label: 'Title', value: i.title }],
      body: i.markdown
    }),
    run: async (i) => {
      const file = await createConverted(i.title, GOOGLE_DOC, 'text/markdown', i.markdown)
      return { fileId: file.id, link: file.webViewLink, status: 'Doc created' }
    },
    summary: () => 'Doc created'
  }),

  sheets_create: defineTool({
    description:
      'Create a new Google Sheet from rows of cells. The first row is usually the header.',
    input: z.object({ title: z.string(), rows: z.array(z.array(z.string())) }),
    label: (i) => `Creating spreadsheet: ${i.title}`,
    approval: (i) => ({
      title: 'Create this Google Sheet?',
      confirmLabel: 'Create sheet',
      fields: [
        { label: 'Title', value: i.title },
        { label: 'Size', value: `${i.rows.length} rows` }
      ],
      body:
        i.rows
          .slice(0, 12)
          .map((r) => r.join('  |  '))
          .join('\n') + (i.rows.length > 12 ? '\n…' : '')
    }),
    run: async (i) => {
      const csv = i.rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
      const file = await createConverted(i.title, GOOGLE_SHEET, 'text/csv', csv)
      return { fileId: file.id, link: file.webViewLink, status: 'Sheet created' }
    },
    summary: () => 'Sheet created'
  })
}
