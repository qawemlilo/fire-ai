import { LinkError, folders, getFolder, isWebPage, save, setFolder } from './api'

// What opens from the toolbar button or the keyboard shortcut: the page's name, a choice of
// folder, and Save. Enter saves straight away.

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const form = el<HTMLFormElement>('save')
const title = el<HTMLInputElement>('title')
const folder = el<HTMLSelectElement>('folder')
const submit = el<HTMLButtonElement>('submit')
const message = el<HTMLParagraphElement>('message')
const setup = el<HTMLButtonElement>('setup')

function say(text: string, tone: 'plain' | 'good' | 'bad' = 'plain'): void {
  message.textContent = text
  message.dataset.tone = tone
}

function fail(err: unknown): void {
  say(err instanceof Error ? err.message : String(err), 'bad')
  // Both are put right in the options: a missing code and a code the app no longer has.
  setup.hidden = !(err instanceof LinkError && err.kind === 'unpaired')
}

setup.addEventListener('click', () => void chrome.runtime.openOptionsPage())

async function start(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  const url = tab?.url
  if (!isWebPage(url)) return say('This page cannot be bookmarked.')

  const [choices, last] = await Promise.all([folders(), getFolder()])
  folder.append(new Option('Bookmarks (top level)', ''))
  for (const f of choices) folder.append(new Option(f.path, f.id))
  // A folder deleted since it was last used leaves the top level chosen.
  folder.value = choices.some((f) => f.id === last) ? last : ''
  title.value = tab.title ?? ''
  form.hidden = false
  say('')
  submit.focus()

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    submit.disabled = true
    const place = folder.selectedOptions[0]?.text ?? 'Bookmarks'
    save({ kind: 'page', url, title: title.value, folderId: folder.value || undefined })
      .then(async (result) => {
        await setFolder(folder.value)
        form.hidden = true
        say(result.status === 'exists' ? `Already in ${place}.` : `Saved to ${place}.`, 'good')
        setTimeout(() => window.close(), 1100)
      })
      .catch((err: unknown) => {
        submit.disabled = false
        fail(err)
      })
  })
}

start().catch(fail)
