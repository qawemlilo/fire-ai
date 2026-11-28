import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, TriangleAlert, Zap } from 'lucide-react'
import {
  UPDATE_HAS,
  UPDATE_HAS_LABELS,
  UPDATE_KIND_LABELS,
  UPDATE_KINDS,
  type Automation as Recipe,
  type AutomationAction,
  type AutomationInput,
  type AutomationRun,
  type DriveFolder,
  type LibraryFolder,
  type UpdateHas,
  type UpdateKind
} from '../../../shared/types'
import { problem, short } from '../files'
import { ago, useMinute } from '../glance'
import { useApp } from '../store'
import { FolderPicker } from './Attachments'

// The Automation tab: recipes run on every new update. Each says what the update is, what it
// has, and what is then done with it. No action is carried out twice for one update.

type Save = Extract<AutomationAction, { type: 'save-files' }>

const list = (items: string[], last: string): string =>
  items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`

/** A recipe as a sentence. `folders` gives the names of the folders in the Files tab. */
function sentence(a: AutomationInput, folders: LibraryFolder[]): string {
  const is = a.is.map((k) => UPDATE_KIND_LABELS[k].name.toLowerCase())
  const has = a.has.map((h) => UPDATE_HAS_LABELS[h].toLowerCase())
  const when = [
    is.length ? `is ${/^[aeiou]/.test(is[0]) ? 'an' : 'a'} ${list(is, 'or')}` : '',
    has.length ? `has ${list(has, 'and')}` : ''
  ].filter(Boolean)
  const does = a.actions.map((x) => {
    if (x.type === 'reminder') return 'set a reminder'
    if (x.type === 'calendar') return 'add its date to Google Calendar'
    if (x.type === 'troubleshoot') return 'have the assistant troubleshoot it'
    const local = x.local && (folders.find((f) => f.path === x.local)?.name ?? 'a deleted folder')
    const places = [
      local ? `${local} in Files` : '',
      x.disk ? `${short(x.disk)} on this Mac` : '',
      x.drive ? `${x.drive.name} on Google Drive` : ''
    ]
    return `save its files to ${list(places.filter(Boolean), 'and')}`
  })
  return `When a new update ${when.length ? when.join(' and ') : 'arrives'}: ${list(does, 'and')}.`
}

const chip = (on: boolean): string =>
  `rounded-full px-3 py-1.5 text-[13.5px] font-medium ${on ? 'bg-ink text-surface' : 'bg-tile text-ink hover:bg-line/60'}`

const label = 'text-[12.5px] font-semibold tracking-wide text-muted uppercase'

const BLANK: AutomationInput = { name: '', enabled: true, is: [], has: [], actions: [] }

function Form(props: {
  recipe?: Recipe
  folders: LibraryFolder[]
  onDone: () => void
}): React.JSX.Element {
  const { recipe, folders } = props
  const driveConnected = useApp((s) => s.accounts?.google.connected ?? false)
  const [draft, setDraft] = useState<AutomationInput>(recipe ?? BLANK)
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)

  const change = (patch: Partial<AutomationInput>): void => {
    setError('')
    setDraft((d) => ({ ...d, ...patch }))
  }
  const flip = <T,>(all: readonly T[], on: T[], item: T): T[] =>
    all.filter((x) => (x === item ? !on.includes(x) : on.includes(x)))
  const action = <K extends AutomationAction['type']>(
    type: K
  ): Extract<AutomationAction, { type: K }> | undefined =>
    draft.actions.find((a) => a.type === type) as Extract<AutomationAction, { type: K }> | undefined
  const setAction = (type: AutomationAction['type'], next: AutomationAction | null): void =>
    change({
      actions: [...draft.actions.filter((a) => a.type !== type), ...(next ? [next] : [])]
    })
  const save = action('save-files')
  const setSave = (patch: Partial<Save>): void =>
    setAction('save-files', { type: 'save-files', ...save, ...patch })

  const submit = (e: React.FormEvent): void => {
    e.preventDefault()
    setBusy(true)
    window.api.automations
      .save(recipe?.id ?? null, draft)
      .then(props.onDone)
      .catch((err) => setError(problem(err)))
      .finally(() => setBusy(false))
  }

  const check = (
    type: Exclude<AutomationAction['type'], 'save-files'>,
    name: string,
    means: string
  ): React.JSX.Element => (
    <label className="flex items-start gap-2.5 text-[14.5px]">
      <input
        type="checkbox"
        className="mt-1"
        checked={Boolean(action(type))}
        onChange={(e) => setAction(type, e.target.checked ? { type } : null)}
      />
      <span>
        {name}
        <span className="block text-[13px] leading-snug text-muted">{means}</span>
      </span>
    </label>
  )

  return (
    <form className="card flex flex-col gap-5 p-5" onSubmit={submit}>
      <input
        value={draft.name}
        autoFocus
        maxLength={80}
        aria-label="Name of the automation"
        placeholder="Name, such as File my invoices"
        className="rounded-full bg-tile px-4 py-2 text-[15px] outline-none placeholder:text-muted focus:bg-bubble"
        onChange={(e) => change({ name: e.target.value })}
      />

      <div className="flex flex-col gap-2">
        <h3 className={label}>When</h3>
        <p className="text-[14.5px]">A new update arrives</p>
      </div>

      <div className="flex flex-col gap-2" role="group" aria-label="The update is">
        <h3 className={label}>
          Is <span className="font-normal normal-case">any of these; none chosen means any</span>
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {UPDATE_KINDS.map((k: UpdateKind) => (
            <button
              key={k}
              type="button"
              aria-pressed={draft.is.includes(k)}
              title={UPDATE_KIND_LABELS[k].means}
              className={chip(draft.is.includes(k))}
              onClick={() => change({ is: flip(UPDATE_KINDS, draft.is, k) })}
            >
              {UPDATE_KIND_LABELS[k].name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2" role="group" aria-label="The update has">
        <h3 className={label}>
          Has <span className="font-normal normal-case">all of these</span>
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {UPDATE_HAS.map((h: UpdateHas) => (
            <button
              key={h}
              type="button"
              aria-pressed={draft.has.includes(h)}
              className={chip(draft.has.includes(h))}
              onClick={() => change({ has: flip(UPDATE_HAS, draft.has, h) })}
            >
              {UPDATE_HAS_LABELS[h]}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3" role="group" aria-label="Actions">
        <h3 className={label}>Action</h3>
        <label className="flex items-start gap-2.5 text-[14.5px]">
          <input
            type="checkbox"
            className="mt-1"
            checked={Boolean(save)}
            onChange={(e) =>
              setAction(
                'save-files',
                e.target.checked ? { type: 'save-files', local: folders[0]?.path } : null
              )
            }
          />
          <span>
            Save files
            <span className="block text-[13px] leading-snug text-muted">
              The attached files; only the receipts, invoices or reports when Has names one. A file
              already in the folder is not saved again.
            </span>
          </span>
        </label>
        {save && (
          <div className="ml-6 flex flex-col gap-2 text-[14px]">
            <label className="flex flex-wrap items-center gap-2">
              <span className="w-28 text-muted">In Files</span>
              <select
                className="rounded-full bg-tile px-3 py-1.5 outline-none"
                value={save.local ?? ''}
                onChange={(e) => setSave({ local: e.target.value || undefined })}
              >
                <option value="">Not saved here</option>
                {folders.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-28 text-muted">On this Mac</span>
              <button
                type="button"
                className="pill max-w-full"
                title={save.disk}
                onClick={() =>
                  void window.api.files
                    .chooseFolder(save.disk)
                    .then((disk) => disk && setSave({ disk }))
                    .catch((err) => setError(problem(err)))
                }
              >
                <span className="truncate">{save.disk ? short(save.disk) : 'Choose a folder'}</span>
              </button>
              {save.disk && (
                <button
                  type="button"
                  className="text-[13px] text-muted hover:text-ink"
                  onClick={() => setSave({ disk: undefined })}
                >
                  Not saved here
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-28 text-muted">On Google Drive</span>
              <button
                type="button"
                className="pill"
                disabled={!driveConnected}
                title={driveConnected ? undefined : 'Connect Google in Settings first'}
                onClick={() => setPicking(true)}
              >
                {save.drive ? save.drive.name : 'Choose a folder'}
              </button>
              {save.drive && (
                <button
                  type="button"
                  className="text-[13px] text-muted hover:text-ink"
                  onClick={() => setSave({ drive: undefined })}
                >
                  Not saved here
                </button>
              )}
            </div>
          </div>
        )}
        {check(
          'reminder',
          'Create reminder',
          'For the date the update gives: a payment’s due day, or shortly before a meeting. The next morning when it gives none.'
        )}
        {check(
          'calendar',
          'Save to Google Calendar',
          'Puts the date the update gives on your calendar, unless it is there already.'
        )}
        {check(
          'troubleshoot',
          'Troubleshoot',
          'The assistant looks into the problem and has its findings ready on the update, under “See what I prepared”. Emails only.'
        )}
      </div>

      <p className="rounded-[14px] bg-tile px-3.5 py-2.5 text-[13.5px] leading-snug">
        {draft.actions.length ? sentence(draft, folders) : 'Choose at least one action.'}
      </p>
      {error && (
        <p role="alert" className="flex gap-2 text-[13.5px] text-bad">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          className="pill pill-dark"
          disabled={busy || !draft.name.trim() || draft.actions.length === 0}
        >
          {recipe ? 'Save' : 'Create'}
        </button>
        <button type="button" className="pill" onClick={props.onDone}>
          Cancel
        </button>
      </div>
      {picking && (
        <FolderPicker
          fileName="Where this automation saves files"
          onClose={() => setPicking(false)}
          onPick={(drive: DriveFolder) => {
            setPicking(false)
            setSave({ drive })
          }}
        />
      )}
    </form>
  )
}

export default function Automation(): React.JSX.Element {
  // Automations run as updates arrive, so what they did is read again when the updates change.
  const feed = useApp((s) => s.feed)
  const projects = useApp((s) => s.projects)
  const [recipes, setRecipes] = useState<Recipe[] | null>(null)
  const [runs, setRuns] = useState<AutomationRun[]>([])
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  /** The recipe in the form: one being changed, 'new', or none. */
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState('')
  useMinute()

  const load = useCallback(() => {
    void window.api.automations.list().then(setRecipes)
  }, [])
  useEffect(load, [load])
  useEffect(() => {
    void window.api.automations.runs().then(setRuns)
  }, [feed])
  useEffect(() => {
    void window.api.library
      .list('')
      .then((top) => setFolders(top.folders.filter((f) => f.kind === 'folder')))
  }, [projects])

  const done = (): void => {
    setEditing(null)
    load()
  }
  const act = (work: Promise<unknown>): void => {
    setError('')
    work.then(load).catch((err) => setError(problem(err)))
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]"
      data-under-reader
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-[1_1_260px] text-[14.5px] leading-normal text-muted">
            Recipes carried out on every new update: what the update is, what it has, and what to do
            with it. Nothing is done twice for the same update.
          </p>
          {editing !== 'new' && (
            <button className="pill pill-dark shrink-0" onClick={() => setEditing('new')}>
              <Plus size={15} />
              New automation
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        {editing === 'new' && <Form folders={folders} onDone={done} />}
        {recipes?.length === 0 && editing !== 'new' && (
          <p className="card px-5 py-8 text-center text-[14.5px] text-muted">
            No automations yet. Try one that saves the invoices you are sent to a folder and sets a
            reminder to pay them.
          </p>
        )}
        {recipes?.map((r) =>
          editing === r.id ? (
            <Form key={r.id} recipe={r} folders={folders} onDone={done} />
          ) : (
            <section key={r.id} className={`card p-5 ${r.enabled ? '' : 'opacity-60'}`}>
              <div className="flex items-center gap-2">
                <Zap size={16} className={`shrink-0 ${r.enabled ? 'text-fire' : 'text-muted'}`} />
                <h3 className="min-w-0 flex-1 truncate text-[15.5px] font-semibold">{r.name}</h3>
                <label className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) =>
                      act(window.api.automations.save(r.id, { ...r, enabled: e.target.checked }))
                    }
                  />
                  On
                </label>
                <button
                  className="shrink-0 rounded-full p-1.5 text-muted hover:text-ink"
                  aria-label={`Change ${r.name}`}
                  title="Change"
                  onClick={() => setEditing(r.id)}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="shrink-0 rounded-full p-1.5 text-muted hover:text-bad"
                  aria-label={`Delete ${r.name}`}
                  title="Delete"
                  onClick={() => {
                    if (window.confirm(`Delete the automation "${r.name}"?`)) {
                      act(window.api.automations.remove(r.id))
                    }
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <p className="mt-1.5 text-[14px] leading-snug text-muted">{sentence(r, folders)}</p>
            </section>
          )
        )}
        {runs.length > 0 && (
          <section className="card p-5">
            <h3 className="text-[15.5px] font-semibold">Recently done</h3>
            <ul className="mt-2 flex flex-col">
              {runs.map((run, i) => (
                <li
                  key={i}
                  className="selectable border-t border-line py-2 text-[14px] leading-snug first:border-t-0"
                >
                  <span className={run.failed ? 'text-bad' : ''}>{run.summary}</span>
                  <span className="block truncate text-[12.5px] text-muted">
                    {run.automation} · {run.update} · {ago(run.at)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
