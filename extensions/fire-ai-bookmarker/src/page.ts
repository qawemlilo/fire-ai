import type { ExportedTicket, ProjectChoice } from '../../../src/shared/extension'

// What the extension runs inside a Trello page when the user exports a ticket: reading the
// card, fetching the files attached to it, and showing how it went or asking which project
// and list it is for.
//
// Chrome sends each of these functions to the page as text, on its own. So each one must stand
// alone: nothing from outside its own body, not even a constant of this file, exists where it
// runs. Types are fine; they are gone by then.

/** What the page's chooser sends back to the extension, and what it is told. */
export interface FileTicketMessage {
  type: 'fireai-file-ticket'
  ticket: ExportedTicket
  projectId: string
  listId: string
}
export interface FileTicketReply {
  ok: boolean
  text: string
}

/**
 * Reads the card with this short link, as the signed-in user sees it. Trello's own pages get
 * their data from the same address, with the user's session, so no API key is involved.
 */
export async function readCard(
  shortLink: string
): Promise<{ ticket: ExportedTicket } | { error: string }> {
  const text = (value: unknown, max: number): string =>
    (typeof value === 'string' ? value : '').slice(0, max)
  const number = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined

  const query = new URLSearchParams({
    fields: 'name,desc,shortUrl,url,due,dueComplete,dateLastActivity,labels,pos,closed',
    list: 'true',
    list_fields: 'name,pos',
    board: 'true',
    board_fields: 'name,url',
    members: 'true',
    member_fields: 'fullName,username',
    checklists: 'all',
    checklist_fields: 'name,pos',
    actions: 'commentCard',
    actions_limit: '50',
    attachments: 'true',
    attachment_fields: 'name,fileName,url,bytes,isUpload'
  })
  interface Card {
    id?: string
    name?: string
    desc?: string
    shortUrl?: string
    url?: string
    due?: string | null
    dueComplete?: boolean
    dateLastActivity?: string
    labels?: { name?: string; color?: string | null }[]
    pos?: number
    closed?: boolean
    list?: { id?: string; name?: string; pos?: number }
    board?: { id?: string; name?: string; url?: string }
    members?: { fullName?: string; username?: string }[]
    checklists?: {
      name?: string
      pos?: number
      checkItems?: { name?: string; state?: string; pos?: number }[]
    }[]
    actions?: { date?: string; data?: { text?: string }; memberCreator?: { fullName?: string } }[]
    attachments?: {
      id?: string
      name?: string
      fileName?: string | null
      url?: string
      bytes?: number | null
      isUpload?: boolean
    }[]
  }
  let card: Card
  try {
    const res = await fetch(`/1/cards/${encodeURIComponent(shortLink)}?${query}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' }
    })
    if (!res.ok) {
      return {
        error:
          res.status === 401 || res.status === 404
            ? 'Trello would not show this ticket. Check that you are signed in and can open it.'
            : `Trello answered with an error (${res.status}).`
      }
    }
    card = (await res.json()) as Card
  } catch {
    return { error: 'Trello could not be reached to read the ticket.' }
  }
  if (!card.id || !card.board?.id)
    return { error: 'Trello did not say which board this ticket is on.' }

  const pos = (a: { pos?: number }, z: { pos?: number }): number => (a.pos ?? 0) - (z.pos ?? 0)
  const boardUrl = text(card.board.url, 500)
  const due = text(card.due, 40)
  const updated = Date.parse(card.dateLastActivity ?? '')
  return {
    ticket: {
      id: card.id,
      title: text(card.name, 2000) || 'Untitled ticket',
      description: text(card.desc, 200_000).trim() || undefined,
      url: text(card.shortUrl ?? card.url, 500) || `https://trello.com/c/${shortLink}`,
      due: due || undefined,
      dueDone: card.dueComplete || undefined,
      labels: (card.labels ?? []).slice(0, 100).map((l) => ({
        name: text(l.name || l.color || 'label', 200),
        color: text(l.color, 40) || undefined
      })),
      updatedAt: Number.isFinite(updated) ? updated : undefined,
      pos: number(card.pos),
      closed: card.closed || undefined,
      list: card.list?.id
        ? { id: card.list.id, name: text(card.list.name, 500), pos: number(card.list.pos) }
        : undefined,
      board: {
        id: card.board.id,
        name: text(card.board.name, 500) || 'Trello board',
        url: boardUrl.startsWith('https://trello.com/') ? boardUrl : undefined
      },
      members: (card.members ?? [])
        .slice(0, 200)
        .map((m) => text(m.fullName || m.username, 200))
        .filter(Boolean),
      checklists: (card.checklists ?? [])
        .slice(0, 100)
        .sort(pos)
        .map((c) => ({
          name: text(c.name, 500),
          items: (c.checkItems ?? [])
            .slice(0, 500)
            .sort(pos)
            .map((i) => ({ name: text(i.name, 4000), done: i.state === 'complete' }))
        })),
      comments: (card.actions ?? [])
        .slice(0, 50)
        .map((a) => ({
          at: text(a.date, 40),
          by: text(a.memberCreator?.fullName, 200) || undefined,
          text: text(a.data?.text, 20_000)
        }))
        .filter((c) => c.text),
      attachments: (card.attachments ?? [])
        .slice(0, 200)
        .map((a) => ({
          id: text(a.id, 40),
          // A file keeps the name it was uploaded under, which has its extension.
          name: text((a.isUpload && a.fileName) || a.name || a.fileName, 500) || 'file',
          url: text(a.url, 2000),
          bytes: number(a.bytes),
          upload: a.isUpload === true
        }))
        .filter((a) => a.id && /^https?:\/\//.test(a.url))
    }
  }
}

/** The files this page is holding for the extension, by a key each. */
type Held = Record<string, Blob>

/**
 * Fetches one of the card's files as the signed-in user, which only the page can do, and holds
 * it for `attachmentPart` to hand over piece by piece. Gives the key it is held under and its
 * size, or why it could not be fetched.
 */
export async function holdAttachment(
  url: string
): Promise<{ key: string; size: number } | { error: string }> {
  // Only Trello's own address for a card's file; nothing else is fetched with the session.
  let address: URL
  try {
    address = new URL(url, location.href)
  } catch {
    return { error: 'has no address.' }
  }
  if (
    address.origin !== location.origin ||
    !/^\/1\/cards\/[^/]+\/attachments\//.test(address.pathname)
  ) {
    return { error: 'is not kept by Trello itself.' }
  }
  try {
    const res = await fetch(address.href, { credentials: 'same-origin' })
    if (!res.ok) return { error: `was not given by Trello (${res.status}).` }
    const blob = await res.blob()
    if (blob.size === 0) return { error: 'came back empty.' }
    const store = globalThis as unknown as { fireaiHeld?: Held }
    store.fireaiHeld ??= {}
    const key = crypto.randomUUID()
    store.fireaiHeld[key] = blob
    return { key, size: blob.size }
  } catch {
    return { error: 'could not be fetched from Trello.' }
  }
}

/**
 * A piece of a held file, as base64 (what Chrome can carry back to the extension). With no
 * `end` the file is let go of instead, which is how the extension says it is finished with it.
 */
export async function attachmentPart(key: string, start: number, end?: number): Promise<string> {
  const store = globalThis as unknown as { fireaiHeld?: Held }
  const blob = store.fireaiHeld?.[key]
  if (!blob || end === undefined) {
    delete store.fireaiHeld?.[key]
    return ''
  }
  const bytes = new Uint8Array(await blob.slice(start, end).arrayBuffer())
  let binary = ''
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(binary)
}

/** What to show in the page: how a save went, or the projects and lists to choose from. */
export type PageView =
  | { kind: 'done'; ok: boolean; text: string }
  | { kind: 'choose'; ticket: ExportedTicket; projects: ProjectChoice[] }

/**
 * Slides a FireAI panel in from the right of the page, as tall as the window and against its
 * right edge, over a dimmed page. To choose, it lists the projects, then the lists of the one
 * clicked; the list clicked is sent to the extension with the ticket, and the answer is shown
 * in the panel. Escape, the close button or a click on the dimmed page slides it away.
 */
export function showInPage(view: PageView): void {
  const ID = 'fireai-export-panel'
  document.getElementById(ID)?.remove()

  const host = document.createElement('div')
  host.id = ID
  const root = host.attachShadow({ mode: 'closed' })
  const css = `
    :host { all: initial; position: fixed; inset: 0; width: 100vw; height: 100vh; margin: 0;
      padding: 0; border: 0; background: transparent; overflow: hidden; z-index: 2147483647; }
    .scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.45); opacity: 0;
      transition: opacity 0.22s ease; }
    .panel { box-sizing: border-box; position: absolute; top: 0; right: 0; bottom: 0;
      width: 400px; max-width: 100vw; display: flex; flex-direction: column; outline: none;
      background: #1d1c1a; color: #f4f1ea; box-shadow: -12px 0 40px rgba(0, 0, 0, 0.35);
      font: 14px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      transform: translateX(100%); transition: transform 0.22s ease; }
    .open .scrim { opacity: 1; }
    .open .panel { transform: none; }
    @media (prefers-reduced-motion: reduce) { .scrim, .panel { transition: none; } }
    header { display: flex; align-items: center; gap: 12px; padding: 16px 16px 14px 20px;
      border-bottom: 1px solid #34312c; }
    .brand { flex: 1; margin: 0; font-size: 12px; font-weight: 600; letter-spacing: 0.04em;
      text-transform: uppercase; color: #ff8a3d; }
    .body { flex: 1; min-height: 0; overflow-y: auto; padding: 18px 20px 20px; }
    p { margin: 0; }
    .ticket { margin-bottom: 16px; padding: 10px 12px; border-radius: 10px; background: #262421;
      font-weight: 600; overflow-wrap: anywhere; }
    .ticket small { display: block; margin-bottom: 2px; font-size: 11.5px; font-weight: 400;
      color: #b9b3a6; }
    .ask { font-size: 13px; color: #b9b3a6; }
    .outcome { font-size: 15px; overflow-wrap: anywhere; }
    .bad { color: #ffb4a8; }
    ul { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column;
      gap: 6px; }
    button { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 10px 12px;
      border-radius: 10px; background: #2f2d29; color: inherit; font: inherit; cursor: pointer;
      overflow-wrap: anywhere; }
    button:hover { background: #45413a; }
    button:focus-visible { background: #45413a; outline: 2px solid #ff8a3d; outline-offset: 1px; }
    button:disabled { opacity: 0.5; cursor: default; }
    .plain { width: auto; padding: 4px 8px; background: transparent; color: #b9b3a6;
      font-size: 13px; }
    .plain:hover, .plain:focus-visible { background: #2f2d29; color: #f4f1ea; }
    .x { font-size: 20px; line-height: 1; padding: 4px 9px 6px; }
    .back { margin: 0 0 12px -8px; }
  `
  try {
    // Not a <style> element: the page's own rules about which styles may load do not apply to this.
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    root.adoptedStyleSheets = [sheet]
  } catch {
    const style = document.createElement('style')
    style.textContent = css
    root.append(style)
  }

  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text = '',
    className = ''
  ): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag)
    el.textContent = text
    if (className) el.className = className
    return el
  }
  const button = (label: string, className: string, click: () => void): HTMLButtonElement => {
    const el = make('button', label, className)
    el.type = 'button'
    el.addEventListener('click', click)
    return el
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  /** Escape closes the panel and nothing else: the page's own dialog stays open. */
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !host.isConnected) return
    event.stopImmediatePropagation()
    event.preventDefault()
    close()
  }
  const close = (): void => {
    clearTimeout(timer)
    window.removeEventListener('keydown', onKey, true)
    frame.classList.remove('open')
    // Gone once it has slid out of view.
    setTimeout(() => host.remove(), 240)
  }

  const frame = make('div')
  const scrim = make('div', '', 'scrim')
  scrim.addEventListener('click', close)
  const panel = make('div', '', 'panel')
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-modal', 'true')
  panel.setAttribute('aria-label', 'Save to FireAI')
  panel.tabIndex = -1
  const header = make('header')
  const closeX = button('×', 'plain x', close)
  closeX.setAttribute('aria-label', 'Close')
  header.append(make('p', 'FireAI', 'brand'), closeX)
  const body = make('div', '', 'body')
  body.setAttribute('aria-live', 'polite')
  panel.append(header, body)
  frame.append(scrim, panel)
  root.append(frame)

  /** The ticket being saved, shown above every step. */
  const heading = (title: string): HTMLElement => {
    const el = make('p', '', 'ticket')
    el.append(make('small', 'Ticket'), title.slice(0, 200))
    return el
  }
  /** How it went. Good news goes away by itself; bad news waits to be read. */
  const done = (ok: boolean, text: string, title?: string): void => {
    body.replaceChildren(
      ...(title ? [heading(title)] : []),
      make('p', text, ok ? 'outcome' : 'outcome bad')
    )
    if (ok) timer = setTimeout(close, 3500)
  }

  if (view.kind === 'done') {
    done(view.ok, view.text)
  } else if (view.projects.length === 0) {
    done(
      false,
      'FireAI has no project yet. Create one in the app, then save the ticket again.',
      view.ticket.title
    )
  } else {
    const { ticket, projects } = view
    /** A column of buttons, one for each choice. */
    const choices = <T extends { id: string }>(
      of: T[],
      label: (item: T) => string,
      pick: (item: T, chosen: HTMLButtonElement, all: HTMLUListElement) => void
    ): HTMLUListElement => {
      const list = make('ul')
      for (const one of of) {
        const item = make('li')
        const el = button(label(one) || 'Untitled', '', () => pick(one, el, list))
        item.append(el)
        list.append(item)
      }
      return list
    }
    const showLists = (project: (typeof projects)[number]): void => {
      body.replaceChildren(
        ...(projects.length > 1 ? [button('‹ Projects', 'plain back', showProjects)] : []),
        heading(ticket.title),
        make('p', `Which list of ${project.title || 'Untitled'}?`, 'ask'),
        choices(
          project.lists,
          (l) => l.name,
          (l, chosen, all) => {
            for (const other of all.querySelectorAll('button')) other.disabled = true
            chosen.textContent = `Saving to ${l.name || 'Untitled'}…`
            chrome.runtime
              .sendMessage({
                type: 'fireai-file-ticket',
                ticket,
                projectId: project.id,
                listId: l.id
              })
              .then((reply: { ok: boolean; text: string } | undefined) =>
                done(
                  Boolean(reply?.ok),
                  reply?.text ?? 'The extension did not answer. Try again.',
                  ticket.title
                )
              )
              .catch(() =>
                done(
                  false,
                  'The extension did not answer. Reload the page and try again.',
                  ticket.title
                )
              )
          }
        )
      )
    }
    function showProjects(): void {
      body.replaceChildren(
        heading(ticket.title),
        make('p', 'Which project is it for?', 'ask'),
        choices(projects, (p) => p.title, showLists)
      )
    }
    if (projects.length === 1) showLists(projects[0])
    else showProjects()
  }

  // A page showing a modal dialog lets nothing outside it be clicked, so the panel goes inside.
  const modal = document.querySelector('dialog:modal')
  ;(modal ?? document.documentElement).append(host)
  try {
    // Above everything else the page shows, whatever its stacking.
    host.setAttribute('popover', 'manual')
    host.showPopover()
  } catch {
    host.removeAttribute('popover')
  }
  window.addEventListener('keydown', onKey, true)
  // Drawn once off the edge, then slid in.
  void panel.offsetWidth
  frame.classList.add('open')
  panel.focus()
}
