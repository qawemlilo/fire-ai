import {
  EXTENSION_API,
  type AttachmentResult,
  type ExtensionError,
  type FolderChoice,
  type ProjectChoice,
  type SaveRequest,
  type SaveResult,
  type TicketRequest,
  type TicketResult
} from '../../../src/shared/extension'

// Talking to the FireAI app on this computer. Every request carries the pairing code the user
// copied from the app's settings into this extension's options.

export const getCode = async (): Promise<string> =>
  ((await chrome.storage.local.get('code')).code as string | undefined) ?? ''

export const setCode = (code: string): Promise<void> => chrome.storage.local.set({ code })

/** The folder last saved to, which the next save starts from. None is the top level. */
export const getFolder = async (): Promise<string> =>
  ((await chrome.storage.local.get('folderId')).folderId as string | undefined) ?? ''

export const setFolder = (folderId: string): Promise<void> => chrome.storage.local.set({ folderId })

/** A request that did not go through, with why in words fit to show. */
export class LinkError extends Error {
  constructor(
    /** `unpaired`: no code yet, or the app has a different one. `offline`: the app did not answer. */
    readonly kind: 'unpaired' | 'offline' | 'refused',
    message: string
  ) {
    super(message)
  }
}

/** `body` is sent as JSON, unless it is a file (a Blob), which is sent as it is. */
async function request<T>(path: string, body?: unknown): Promise<T> {
  const code = await getCode()
  if (!code) throw new LinkError('unpaired', 'This extension is not connected to FireAI yet.')
  const file = body instanceof Blob
  let res: Response
  try {
    res = await fetch(EXTENSION_API + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${code}`,
        ...(body === undefined
          ? {}
          : { 'content-type': file ? 'application/octet-stream' : 'application/json' })
      },
      body: body === undefined ? undefined : file ? body : JSON.stringify(body)
    })
  } catch {
    throw new LinkError(
      'offline',
      'FireAI did not answer. Open the app, and check that saving from Chrome is on in its settings.'
    )
  }
  const data = (await res.json().catch(() => ({}))) as T & Partial<ExtensionError>
  if (res.ok) return data
  throw new LinkError(
    res.status === 401 ? 'unpaired' : 'refused',
    data.error ?? `FireAI answered with an error (${res.status}).`
  )
}

export const status = (): Promise<{ app: string; version: string }> => request('/v1/status')
export const folders = (): Promise<FolderChoice[]> => request('/v1/folders')
export const save = (what: SaveRequest): Promise<SaveResult> => request('/v1/save', what)
/** Every project in the app, with the lists of its board. */
export const projects = (): Promise<ProjectChoice[]> => request('/v1/projects')
export const fileTicket = (what: TicketRequest): Promise<TicketResult> =>
  request('/v1/tickets', what)
/** Hands the app one of a saved card's files. `attachmentId` is the file's id on Trello. */
export const sendAttachment = (
  ticketId: string,
  attachmentId: string,
  file: Blob
): Promise<AttachmentResult> =>
  request(
    `/v1/tickets/attachment?${new URLSearchParams({ ticket: ticketId, attachment: attachmentId })}`,
    file
  )

/** Whether a tab shows something that can be bookmarked: a web page, not one of Chrome's own. */
export const isWebPage = (url: string | undefined): url is string => /^https?:\/\//.test(url ?? '')
