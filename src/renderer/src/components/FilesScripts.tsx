import { useState } from 'react'
import { File, Folder, FolderSearch, Pencil, Play, Plus, Sparkles, Trash2, X } from 'lucide-react'
import type {
  FileScript,
  FileScriptInput,
  ListedFile,
  ScriptAction,
  ScriptMatch,
  ScriptRunResult,
  ScriptSchedule,
  ScriptStep
} from '../../../shared/types'
import { parentOf, problem, short, size, stepSentence, when } from '../files'
import { ago } from '../glance'
import { useApp } from '../store'

// The Scripts tab: saved sets of file operations. A script is a list of steps, each naming a
// folder, which of its contents it means and what to do with them. Running one stages what
// it finds; nothing changes until those changes are confirmed.

const field =
  'min-w-0 rounded-full bg-tile px-4 py-2 text-[14px] outline-none placeholder:text-muted focus:bg-bubble'
const label = 'flex flex-col gap-1 text-[12.5px] font-medium text-muted'
const iconButton = 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-40'

const SCHEDULES: Record<ScriptSchedule, string> = {
  manual: 'Only when I run it',
  hourly: 'Every hour',
  daily: 'Every day',
  weekly: 'Every week'
}

const HOUR = 60 * 60_000
/** How long the app waits between runs; the same intervals the scheduler in main uses. */
const EVERY: Record<ScriptSchedule, number> = {
  manual: Infinity,
  hourly: HOUR,
  daily: 24 * HOUR,
  weekly: 7 * 24 * HOUR
}

/**
 * When a scheduled script runs next. There is no fixed time of day: it runs one interval after
 * it last ran (or was last saved), so this is the only place the user can see the time.
 */
function nextRun(script: FileScript): string {
  if (script.schedule === 'manual') return ''
  const at = new Date((script.lastRunAt ?? script.updatedAt) + EVERY[script.schedule])
  // Overdue, as after the app was closed; the scheduler picks it up within a few minutes.
  if (at.getTime() <= Date.now()) return 'next run due now'
  const clock = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const midnight = new Date().setHours(0, 0, 0, 0)
  const days = Math.floor((at.getTime() - midnight) / (24 * HOUR))
  if (days === 0) return `next run at ${clock}`
  if (days === 1) return `next run tomorrow at ${clock}`
  return `next run ${at.toLocaleDateString(undefined, { weekday: 'long' })} at ${clock}`
}

const ACTIONS: Record<ScriptAction, string> = {
  move: 'Move',
  copy: 'Copy',
  delete: 'Delete',
  list: 'List, and let me decide',
  mkdir: 'Make a folder'
}

const blankStep = (): ScriptStep => ({ action: 'move', folder: '' })

/** A number box that is empty for "no limit". */
function Amount(props: {
  label: string
  value: number | undefined
  onChange: (value: number | undefined) => void
}): React.JSX.Element {
  return (
    <label className={label}>
      {props.label}
      <input
        type="number"
        min={0}
        step="any"
        value={props.value ?? ''}
        placeholder="Any"
        className={`${field} w-28`}
        onChange={(e) => {
          const n = Number(e.target.value)
          props.onChange(e.target.value !== '' && Number.isFinite(n) && n >= 0 ? n : undefined)
        }}
      />
    </label>
  )
}

/** A box for a folder's path, with a picker beside it. */
function FolderField(props: {
  label: string
  value: string
  placeholder: string
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-1 items-end gap-1.5">
      <label className={`${label} min-w-0 flex-1`}>
        {props.label}
        <input
          value={props.value}
          spellCheck={false}
          placeholder={props.placeholder}
          className={field}
          onChange={(e) => props.onChange(e.target.value)}
        />
      </label>
      <button
        type="button"
        className={`${iconButton} mb-1`}
        aria-label={`Choose a folder: ${props.label}`}
        title="Choose a folder"
        onClick={() =>
          void window.api.files
            // A path with {year} and the like in it is no place to start looking.
            .chooseFolder(props.value.includes('{') ? undefined : props.value || undefined)
            .then((folder) => folder && props.onChange(folder))
        }
      >
        <FolderSearch size={16} />
      </button>
    </div>
  )
}

function StepEditor(props: {
  n: number
  step: ScriptStep
  onChange: (step: ScriptStep) => void
  onRemove?: () => void
}): React.JSX.Element {
  const { step } = props
  const set = (patch: Partial<ScriptStep>): void => props.onChange({ ...step, ...patch })
  const match = (patch: Partial<ScriptMatch>): void => set({ match: { ...step.match, ...patch } })
  const m = step.match ?? {}
  return (
    <fieldset className="flex flex-col gap-3 rounded-[var(--radius-tile)] bg-tile/60 p-4">
      <div className="flex items-center gap-2">
        <legend className="flex-1 text-[13px] font-semibold">Step {props.n}</legend>
        {props.onRemove && (
          <button
            type="button"
            className={iconButton}
            aria-label={`Remove step ${props.n}`}
            title="Remove this step"
            onClick={props.onRemove}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className={label}>
          Do this
          <select
            value={step.action}
            className={field}
            onChange={(e) => set({ action: e.target.value as ScriptAction })}
          >
            {(Object.keys(ACTIONS) as ScriptAction[]).map((a) => (
              <option key={a} value={a}>
                {ACTIONS[a]}
              </option>
            ))}
          </select>
        </label>
        <FolderField
          label={step.action === 'mkdir' ? 'Folder to make' : 'In this folder'}
          value={step.folder}
          placeholder="~/Downloads"
          onChange={(folder) => set({ folder })}
        />
      </div>
      {step.action !== 'mkdir' && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className={`${label} min-w-0 flex-[1_1_180px]`}>
              Names like
              <input
                value={m.pattern ?? ''}
                spellCheck={false}
                placeholder="Every name, or *.pdf, *.docx"
                className={field}
                onChange={(e) => match({ pattern: e.target.value })}
              />
            </label>
            <label className={label}>
              That are
              <select
                value={m.kind ?? 'files'}
                className={field}
                onChange={(e) => match({ kind: e.target.value as ScriptMatch['kind'] })}
              >
                <option value="files">Files</option>
                <option value="folders">Folders</option>
                <option value="any">Files and folders</option>
              </select>
            </label>
            <Amount
              label="Older than (days)"
              value={m.olderThanDays}
              onChange={(olderThanDays) => match({ olderThanDays })}
            />
            <Amount
              label="Larger than (MB)"
              value={m.largerThanMB}
              onChange={(largerThanMB) => match({ largerThanMB })}
            />
          </div>
          <label className="flex w-fit items-center gap-2 text-[13.5px]">
            <input
              type="checkbox"
              checked={Boolean(m.recursive)}
              onChange={(e) => match({ recursive: e.target.checked })}
            />
            Look in the folders inside it too
          </label>
        </>
      )}
      {(step.action === 'move' || step.action === 'copy') && (
        <div className="flex flex-wrap items-end gap-3">
          <FolderField
            label={step.action === 'move' ? 'Move to (empty: stay in place)' : 'Copy to'}
            value={step.to ?? ''}
            placeholder="~/Documents/Archive/{year}"
            onChange={(to) => set({ to })}
          />
          <label className={`${label} min-w-0 flex-[0_1_220px]`}>
            New name (empty: keep)
            <input
              value={step.rename ?? ''}
              spellCheck={false}
              placeholder="{year}-{month}-{day} {name}"
              className={field}
              onChange={(e) => set({ rename: e.target.value })}
            />
          </label>
        </div>
      )}
    </fieldset>
  )
}

function ScriptForm(props: { script?: FileScript; onDone: () => void }): React.JSX.Element {
  const [draft, setDraft] = useState<FileScriptInput>(() =>
    props.script
      ? {
          id: props.script.id,
          name: props.script.name,
          description: props.script.description,
          steps: props.script.steps,
          schedule: props.script.schedule
        }
      : { name: '', steps: [blankStep()], schedule: 'manual' }
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const steps = (next: ScriptStep[]): void => setDraft({ ...draft, steps: next })

  const save = (e: React.FormEvent): void => {
    e.preventDefault()
    setBusy(true)
    setError('')
    window.api.files
      .saveScript(draft)
      .then(props.onDone)
      .catch((err) => setError(problem(err)))
      .finally(() => setBusy(false))
  }

  return (
    <form className="card flex flex-col gap-4 bg-bubble p-5 shadow-card" onSubmit={save}>
      <div className="flex flex-wrap items-end gap-3">
        <label className={`${label} min-w-0 flex-[2_1_200px]`}>
          Name
          <input
            value={draft.name}
            autoFocus
            maxLength={80}
            placeholder="Tidy Downloads"
            className={field}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label className={label}>
          Runs
          <select
            value={draft.schedule}
            className={field}
            onChange={(e) => setDraft({ ...draft, schedule: e.target.value as ScriptSchedule })}
          >
            {(Object.keys(SCHEDULES) as ScriptSchedule[]).map((s) => (
              <option key={s} value={s}>
                {SCHEDULES[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={label}>
        What it is for
        <input
          value={draft.description ?? ''}
          maxLength={500}
          placeholder="Optional"
          className={field}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
      </label>
      {draft.steps.map((step, i) => (
        <StepEditor
          key={i}
          n={i + 1}
          step={step}
          onChange={(next) => steps(draft.steps.map((s, n) => (n === i ? next : s)))}
          onRemove={
            draft.steps.length > 1 ? () => steps(draft.steps.filter((_, n) => n !== i)) : undefined
          }
        />
      ))}
      <p className="text-[12.5px] leading-snug text-muted">
        “Move to” and “New name” can use {'{year}'}, {'{month}'} and {'{day}'} (when the file last
        changed), {'{name}'}, {'{stem}'} (the name without its ending), {'{ext}'} and {'{n}'} (1, 2,
        3…). A scheduled script only stages what it finds; you still confirm. A “List” step shows
        what it finds when you run the script yourself.
      </p>
      {error && (
        <p role="alert" className="text-[13.5px] text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="pill"
          disabled={draft.steps.length >= 20}
          onClick={() => steps([...draft.steps, blankStep()])}
        >
          <Plus size={15} />
          Add a step
        </button>
        <span className="flex-1" />
        <button type="button" className="pill" onClick={props.onDone}>
          Cancel
        </button>
        <button type="submit" className="pill pill-dark" disabled={busy || !draft.name.trim()}>
          Save script
        </button>
      </div>
    </form>
  )
}

/** How many found things are shown before "Show more". */
const LIST_SHORT = 25

/**
 * What a script's list steps found, the largest first. Each can be shown in the Finder or
 * moved to the Trash; one that is deleted leaves the list.
 */
function Listed(props: { files: ListedFile[]; more: boolean }): React.JSX.Element {
  const [files, setFiles] = useState(props.files)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const remove = (f: ListedFile): void => {
    const what = f.folder ? `the folder “${f.name}” and everything in it` : `“${f.name}”`
    if (!window.confirm(`Move ${what} to the Trash?`)) return
    setBusy(f.path)
    setError('')
    window.api.files
      .trash(f.path)
      .then(() => setFiles((list) => list.filter((x) => x.path !== f.path)))
      .catch((err) => setError(problem(err)))
      .finally(() => setBusy(''))
  }

  if (files.length === 0) {
    return <p>{props.files.length ? 'Nothing left on the list.' : 'It found nothing.'}</p>
  }
  const total = files.reduce((sum, f) => sum + f.bytes, 0)
  return (
    <>
      <p>
        Found {files.length}
        {props.more ? ' or more' : ''} {files.length === 1 ? 'thing' : 'things'}
        {total > 0 ? `, ${size(total)} in all` : ''}. Nothing has changed.
      </p>
      {error && (
        <p role="alert" className="mt-1 text-[13px] text-bad">
          {error}
        </p>
      )}
      <ul className="mt-2 flex flex-col">
        {files.slice(0, all ? undefined : LIST_SHORT).map((f) => (
          <li
            key={f.path}
            className="group -mx-2 flex items-center gap-2.5 rounded-[12px] px-2 py-1.5 hover:bg-bubble"
          >
            {f.folder ? (
              <Folder size={16} className="shrink-0 text-muted" />
            ) : (
              <File size={16} className="shrink-0 text-muted" />
            )}
            <button
              className="min-w-0 flex-1 text-left"
              title="Show in the Finder"
              onClick={() => void window.api.files.reveal(f.path).catch(() => {})}
            >
              <span className="block truncate leading-snug group-hover:underline">{f.name}</span>
              <span className="block truncate text-[12.5px] text-muted">
                {short(parentOf(f.path))} · changed {when(f.modifiedAt)}
              </span>
            </button>
            {!f.folder && (
              <span className="shrink-0 text-[13px] tabular-nums">{size(f.bytes)}</span>
            )}
            <button
              className={`${iconButton} hover:text-bad`}
              aria-label={`Move ${f.name} to the Trash`}
              title="Move to the Trash"
              disabled={busy === f.path}
              onClick={() => remove(f)}
            >
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ul>
      {files.length > LIST_SHORT && (
        <button
          className="mt-1.5 text-[13px] font-medium text-muted hover:text-ink"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? 'Show fewer' : `Show ${files.length - LIST_SHORT} more`}
        </button>
      )}
    </>
  )
}

function ScriptCard(props: { script: FileScript; onEdit: () => void }): React.JSX.Element {
  const { script } = props
  const setTab = useApp((s) => s.setFilesTab)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ScriptRunResult | null>(null)
  /** Counts runs, so each run's list starts afresh. */
  const [runs, setRuns] = useState(0)
  const [error, setError] = useState('')

  const run = (): void => {
    setBusy(true)
    setError('')
    setResult(null)
    window.api.files
      .runScript(script.id)
      .then((r) => {
        setResult(r)
        setRuns((n) => n + 1)
      })
      .catch((err) => setError(problem(err)))
      .finally(() => setBusy(false))
  }

  return (
    <li className="card flex flex-col gap-2.5 p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[16px] font-semibold">{script.name}</h3>
          <p className="text-[12.5px] text-muted">
            {[SCHEDULES[script.schedule], nextRun(script)].filter(Boolean).join(' · ')}
            {script.lastRunAt ? ` · last run ${ago(script.lastRunAt).toLowerCase()}` : ''}
          </p>
        </div>
        <button className="pill pill-dark shrink-0" disabled={busy} onClick={run}>
          <Play size={14} />
          {busy ? 'Looking…' : 'Run'}
        </button>
        <button
          className={iconButton}
          aria-label={`Edit ${script.name}`}
          title="Edit"
          onClick={props.onEdit}
        >
          <Pencil size={15} />
        </button>
        <button
          className={`${iconButton} hover:text-bad`}
          aria-label={`Delete ${script.name}`}
          title="Delete this script"
          onClick={() => {
            if (window.confirm(`Delete the script “${script.name}”?`)) {
              void window.api.files.removeScript(script.id)
            }
          }}
        >
          <Trash2 size={15} />
        </button>
      </div>
      {script.description && <p className="text-[14px] leading-snug">{script.description}</p>}
      <ol className="flex list-decimal flex-col gap-0.5 pl-5 text-[14px] leading-snug text-muted">
        {script.steps.map((s, i) => (
          <li key={i}>{stepSentence(s)}</li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-[13.5px] text-bad">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="rounded-[var(--radius-tile)] bg-tile px-4 py-2.5 text-[14px]">
          {result.staged ? (
            <>
              Staged {result.staged} change{result.staged === 1 ? '' : 's'}. Nothing has changed
              yet.{' '}
              <button
                className="font-medium text-accent hover:underline"
                onClick={() => setTab('staged')}
              >
                Review and confirm
              </button>
            </>
          ) : result.listed ? null : (
            'Nothing new to stage: it found nothing to do, or what it found is staged already.'
          )}
          {result.listed && (
            <div className={result.staged ? 'mt-2.5' : ''}>
              <Listed key={runs} files={result.listed} more={Boolean(result.listedMore)} />
            </div>
          )}
          {result.problems.length > 0 && (
            <ul className="mt-1.5 list-disc pl-5 text-[13px] text-bad">
              {result.problems.slice(0, 5).map((p) => (
                <li key={p}>{p}</li>
              ))}
              {result.problems.length > 5 && <li>And {result.problems.length - 5} more.</li>}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

export default function FilesScripts(): React.JSX.Element {
  const scripts = useApp((s) => s.fileScripts)
  const suggest = useApp((s) => s.suggest)
  /** The script in the form: its id, `new` for a fresh one, or null while the form is away. */
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]"
      data-under-reader
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-[1_1_260px] text-[14.5px] leading-normal text-muted">
            A script does the same file work again: it finds things in a folder and moves, copies,
            renames or deletes them, or just lists them for you to go through. Running one only
            stages the changes.
          </p>
          <button className="pill" onClick={() => suggest('Write a file script that ')}>
            <Sparkles size={15} />
            Ask the assistant
          </button>
          <button className="pill pill-dark" onClick={() => setEditing('new')}>
            <Plus size={15} />
            New script
          </button>
        </div>
        {editing === 'new' && <ScriptForm onDone={() => setEditing(null)} />}
        {scripts.length === 0 && editing !== 'new' ? (
          <p className="px-1 text-[14.5px] leading-normal text-muted">
            No scripts yet. Make one here, or describe it to the assistant: “every week, move PDFs
            older than a month from Downloads into Documents/Archive by year”.
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {scripts.map((s) =>
              editing === s.id ? (
                <li key={s.id}>
                  <ScriptForm script={s} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <ScriptCard key={s.id} script={s} onEdit={() => setEditing(s.id)} />
              )
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
