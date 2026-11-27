import { useId, useState } from 'react'
import { Check, Trash2, TriangleAlert } from 'lucide-react'
import {
  PROJECT_FEATURES,
  type ProjectEnv,
  type ProjectFeature,
  type ProjectInput,
  type ProjectServer,
  type ProjectView,
  type ServerTest
} from '../../../shared/types'
import { useApp } from '../store'

// A project's settings: what it is, the features switched on for it and, with the GitHub
// feature, where it runs and the accounts it works through. Only the title is required. The same form sets up a new project.

const input =
  'w-full rounded-[14px] bg-tile px-3.5 py-2 text-[14.5px] outline-none placeholder:text-muted focus:bg-bubble'

function Field(props: {
  label: string
  hint?: string
  className?: string
  children: (id: string) => React.ReactNode
}): React.JSX.Element {
  const id = useId()
  return (
    <div className={props.className}>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium text-muted">
        {props.label}
      </label>
      {props.children(id)}
      {props.hint && <p className="mt-1 text-[12.5px] leading-snug text-muted">{props.hint}</p>}
    </div>
  )
}

function Section(props: {
  title: string
  note?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="card p-5">
      <h3 className="text-[16px] font-medium">{props.title}</h3>
      {props.note && <p className="mt-1 text-[13.5px] leading-snug text-muted">{props.note}</p>}
      <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3.5">{props.children}</div>
    </section>
  )
}

/** A server as the form holds it: every part as typed. */
interface ServerText {
  host: string
  port: string
  user: string
  keyPath: string
  path: string
}

const serverText = (s?: ProjectServer): ServerText => ({
  host: s?.host ?? '',
  port: s?.port ? String(s.port) : '',
  user: s?.user ?? '',
  keyPath: s?.keyPath ?? '',
  path: s?.path ?? ''
})

/** The features a project can have on top of what every project has, as the form offers them. */
const FEATURES: Record<ProjectFeature, { name: string; about: string }> = {
  todos: { name: 'To Do', about: 'Named lists of tasks to check off.' },
  github: { name: 'GitHub', about: 'A software project: the repository, the code and servers.' },
  shopping: { name: 'Shopping', about: 'Shopping lists with price estimates.' }
}

interface Draft {
  title: string
  features: ProjectFeature[]
  description: string
  productionUrl: string
  stagingUrl: string
  staging: ServerText
  production: ServerText
  github: string
  localRepo: string
}

const draftOf = (p?: ProjectView): Draft => ({
  title: p?.title ?? '',
  features: p?.features ?? [],
  description: p?.description ?? '',
  productionUrl: p?.productionUrl ?? '',
  stagingUrl: p?.stagingUrl ?? '',
  staging: serverText(p?.staging),
  production: serverText(p?.production),
  github: p?.github ?? '',
  localRepo: p?.localRepo ?? ''
})

/** What is sent to be saved. The main process checks it and reports what is wrong. */
const inputOf = (d: Draft): ProjectInput => {
  const server = (s: ServerText): ProjectServer | undefined =>
    s.host.trim()
      ? {
          host: s.host,
          port: s.port.trim() ? Number(s.port) : undefined,
          user: s.user,
          keyPath: s.keyPath,
          path: s.path
        }
      : undefined
  return {
    title: d.title,
    features: d.features,
    description: d.description,
    productionUrl: d.productionUrl,
    stagingUrl: d.stagingUrl,
    staging: server(d.staging),
    production: server(d.production),
    github: d.github,
    localRepo: d.localRepo
  }
}

const message = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

function ServerFields(props: {
  env: ProjectEnv
  value: ServerText
  onChange: (next: ServerText) => void
  /** Saves the form, then tries the sign-in. Absent until the project exists. */
  onTest?: () => Promise<ServerTest>
}): React.JSX.Element {
  const { value, onChange } = props
  const [test, setTest] = useState<ServerTest | 'running' | null>(null)
  const set = (key: keyof ServerText) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setTest(null)
    onChange({ ...value, [key]: e.target.value })
  }
  return (
    <>
      <Field label="Host" className="col-span-2 sm:col-span-1">
        {(id) => (
          <input
            id={id}
            className={input}
            value={value.host}
            placeholder={props.env === 'staging' ? 'staging.example.com' : 'example.com'}
            spellCheck={false}
            onChange={set('host')}
          />
        )}
      </Field>
      <Field label="Account" className="col-span-1">
        {(id) => (
          <input
            id={id}
            className={input}
            value={value.user}
            placeholder="deploy"
            spellCheck={false}
            onChange={set('user')}
          />
        )}
      </Field>
      <Field label="Port" className="col-span-1">
        {(id) => (
          <input
            id={id}
            className={input}
            value={value.port}
            placeholder="22"
            inputMode="numeric"
            onChange={set('port')}
          />
        )}
      </Field>
      <Field
        label="Key file"
        className="col-span-1"
        hint="Leave empty to use your SSH settings and agent."
      >
        {(id) => (
          <input
            id={id}
            className={input}
            value={value.keyPath}
            placeholder="~/.ssh/id_ed25519"
            spellCheck={false}
            onChange={set('keyPath')}
          />
        )}
      </Field>
      <Field
        label="Project folder"
        className="col-span-2"
        hint="Where the project lives on the server."
      >
        {(id) => (
          <input
            id={id}
            className={input}
            value={value.path}
            placeholder="/var/www/app"
            spellCheck={false}
            onChange={set('path')}
          />
        )}
      </Field>
      <div className="col-span-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="pill"
          disabled={!props.onTest || !value.host.trim() || test === 'running'}
          title={
            props.onTest
              ? 'Saves the project, then signs in to the server'
              : 'Save the project first'
          }
          onClick={() => {
            setTest('running')
            props
              .onTest?.()
              .then(setTest)
              .catch((err) => setTest({ ok: false, message: message(err) }))
          }}
        >
          {test === 'running' ? 'Signing in…' : 'Test sign-in'}
        </button>
        {test && test !== 'running' && (
          <p
            className={`selectable min-w-0 flex-1 text-[13.5px] leading-snug ${test.ok ? 'text-ok' : 'text-bad'}`}
            role="status"
          >
            {test.message}
          </p>
        )}
      </div>
    </>
  )
}

/** `project` is absent while a new project is being set up. */
export default function ProjectForm({ project }: { project?: ProjectView }): React.JSX.Element {
  const openProject = useApp((s) => s.openProject)
  const closeProject = useApp((s) => s.closeProject)
  const loadProjects = useApp((s) => s.loadProjects)
  const githubConnected = useApp((s) => Boolean(s.accounts?.github.connected))
  const openSettings = useApp((s) => s.toggleSettings)
  const [draft, setDraft] = useState<Draft>(() => draftOf(project))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setSaved(false)
    setDraft((d) => ({ ...d, [key]: value }))
  }
  const has = (f: ProjectFeature): boolean => draft.features.includes(f)
  const tech = has('github')
  const toggle = (f: ProjectFeature): void =>
    set(
      'features',
      PROJECT_FEATURES.filter((x) => (x === f ? !has(f) : has(x)))
    )
  const lists = useApp((s) => s.shopping.filter((l) => l.projectId === project?.id).length)
  const tasks = useApp((s) => s.todos.filter((t) => t.projectId === project?.id).length)
  // What saving with a feature switched off lets go of.
  const dropped = (f: ProjectFeature): boolean => Boolean(project?.features.includes(f)) && !has(f)
  const hasSoftware = Boolean(
    project &&
    (project.github ||
      project.localRepo ||
      project.staging ||
      project.production ||
      project.stagingUrl ||
      project.productionUrl)
  )
  const featureWarnings = [
    dropped('todos') &&
      tasks > 0 &&
      `This project’s ${tasks === 1 ? 'task is' : `${tasks} tasks are`} kept but hidden while To Do is off.`,
    dropped('github') &&
      hasSoftware &&
      'Saving with GitHub off removes the project’s addresses, servers and repositories from it.',
    dropped('shopping') &&
      lists > 0 &&
      `This project’s ${lists === 1 ? 'shopping list is' : `${lists} shopping lists are`} kept but hidden while Shopping is off; move ${lists === 1 ? 'it' : 'them'} to another project first to keep using ${lists === 1 ? 'it' : 'them'}.`
  ].filter((w): w is string => Boolean(w))

  /** Saves the form. Resolves to the saved project, or null if it failed. */
  const save = async (): Promise<ProjectView | null> => {
    setSaving(true)
    setError('')
    try {
      const next = project
        ? await window.api.projects.update(project.id, inputOf(draft))
        : await window.api.projects.create(inputOf(draft))
      await loadProjects()
      setDraft(draftOf(next))
      setSaved(true)
      // A new project now has a workspace of its own; stay on its settings to finish them.
      if (!project) await openProject(next.id, 'settings')
      return next
    } catch (err) {
      setError(message(err))
      return null
    } finally {
      setSaving(false)
    }
  }

  const tester = (env: ProjectEnv): (() => Promise<ServerTest>) | undefined =>
    project
      ? async (): Promise<ServerTest> => {
          const next = await save()
          if (!next) return { ok: false, message: 'The project could not be saved; see below.' }
          return window.api.projects.testServer(next.id, env)
        }
      : undefined

  const remove = async (): Promise<void> => {
    if (!project) return
    const sure = window.confirm(
      `Delete the project "${project.title}"? Its To Do lists, its shopping lists, its board and the files in its knowledge base are deleted from the app. Its chats and updates are kept, without a project.${project.features.includes('github') ? ' Nothing on its servers or GitHub is touched.' : ''}`
    )
    if (!sure) return
    await window.api.projects.remove(project.id)
    closeProject()
  }

  return (
    <form
      className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <Section title={project ? 'Details' : 'New project'}>
        <Field label="Title" className="col-span-2">
          {(id) => (
            <input
              id={id}
              className={input}
              value={draft.title}
              maxLength={120}
              autoFocus={!project}
              required
              onChange={(e) => set('title', e.target.value)}
            />
          )}
        </Field>
        <div className="col-span-2">
          <p id="project-features" className="mb-1 block text-[13px] font-medium text-muted">
            Features
          </p>
          <div
            role="group"
            aria-labelledby="project-features"
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {PROJECT_FEATURES.map((f) => (
              <label
                key={f}
                className={`flex cursor-pointer items-start gap-2.5 rounded-[14px] px-3.5 py-2.5 ${has(f) ? 'bg-bubble ring-2 ring-[var(--fire)]' : 'bg-tile hover:bg-bubble'}`}
              >
                <input
                  type="checkbox"
                  className="mt-1 shrink-0 accent-[var(--fire)]"
                  checked={has(f)}
                  onChange={() => toggle(f)}
                />
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-medium">{FEATURES[f].name}</span>
                  <span className="block text-[12.5px] leading-snug text-muted">
                    {FEATURES[f].about}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[12.5px] leading-snug text-muted">
            Every project has a Workspace, Updates, Chat and Knowledge.
          </p>
          {featureWarnings.map((w) => (
            <p key={w} className="mt-1.5 text-[12.5px] leading-snug text-muted" role="status">
              {w}
            </p>
          ))}
        </div>
        <Field
          label="Description"
          className="col-span-2"
          hint={
            tech
              ? "Optional. What it is, who it is for and what it is built with. The assistant reads this in the project's chats, and it is how emails and other updates are matched to the project."
              : "Optional. What it is about and who is involved. The assistant reads this in the project's chats, and it is how emails and other updates are matched to the project."
          }
        >
          {(id) => (
            <textarea
              id={id}
              className={`${input} min-h-24 resize-y leading-normal`}
              value={draft.description}
              maxLength={4000}
              onChange={(e) => set('description', e.target.value)}
            />
          )}
        </Field>
        {tech && (
          <>
            <Field label="Production address" className="col-span-2 sm:col-span-1">
              {(id) => (
                <input
                  id={id}
                  className={input}
                  value={draft.productionUrl}
                  placeholder="https://example.com"
                  spellCheck={false}
                  onChange={(e) => set('productionUrl', e.target.value)}
                />
              )}
            </Field>
            <Field label="Staging address" className="col-span-2 sm:col-span-1">
              {(id) => (
                <input
                  id={id}
                  className={input}
                  value={draft.stagingUrl}
                  placeholder="https://staging.example.com"
                  spellCheck={false}
                  onChange={(e) => set('stagingUrl', e.target.value)}
                />
              )}
            </Field>
          </>
        )}
      </Section>

      {tech && (
        <>
          <Section
            title="Staging server"
            note="Read and write. The assistant can list folders and read files here, and write files and run commands once you confirm each one. Sign-in is with an SSH key; the app never asks for a password."
          >
            <ServerFields
              env="staging"
              value={draft.staging}
              onChange={(v) => set('staging', v)}
              onTest={tester('staging')}
            />
          </Section>

          <Section
            title="Production server"
            note="Read only. The assistant can list folders and read files here, such as logs, and has no way to change anything. That limit is kept by this app, so for a firm guarantee give it an account that can only read."
          >
            <ServerFields
              env="production"
              value={draft.production}
              onChange={(v) => set('production', v)}
              onTest={tester('production')}
            />
          </Section>

          <Section
            title="Code on this Mac"
            note="The folder of the project’s git repository on this Mac. The assistant can read and search the code there and look at its git history, for troubleshooting and questions about the code, and write files once you confirm each one."
          >
            <Field label="Repository folder" className="col-span-2">
              {(id) => (
                <div className="flex gap-2">
                  <input
                    id={id}
                    className={input}
                    value={draft.localRepo}
                    placeholder="~/code/app"
                    spellCheck={false}
                    onChange={(e) => set('localRepo', e.target.value)}
                  />
                  <button
                    type="button"
                    className="pill shrink-0"
                    onClick={() =>
                      void window.api.projects
                        .chooseFolder()
                        .then((folder) => folder && set('localRepo', folder))
                        .catch((err) => setError(message(err)))
                    }
                  >
                    Choose…
                  </button>
                </div>
              )}
            </Field>
          </Section>

          <Section
            title="GitHub"
            note={
              githubConnected ? (
                'The repository this project lives in. It is read with the GitHub account connected in Settings.'
              ) : (
                <>
                  The repository this project lives in.{' '}
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => openSettings(true)}
                  >
                    Connect GitHub in Settings
                  </button>{' '}
                  to read it.
                </>
              )
            }
          >
            <Field label="Repository" className="col-span-2">
              {(id) => (
                <input
                  id={id}
                  className={input}
                  value={draft.github}
                  placeholder="owner/name"
                  spellCheck={false}
                  onChange={(e) => set('github', e.target.value)}
                />
              )}
            </Field>
          </Section>
        </>
      )}

      {error && (
        <p
          className="selectable flex gap-2.5 rounded-[20px] bg-bubble px-4 py-3 text-[14px]"
          role="alert"
        >
          <TriangleAlert size={17} className="mt-0.5 shrink-0 text-bad" />
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 pb-4">
        <button type="submit" className="pill pill-dark" disabled={saving || !draft.title.trim()}>
          {saved && <Check size={16} />}
          {saving ? 'Saving…' : saved ? 'Saved' : project ? 'Save changes' : 'Create project'}
        </button>
        {!project && (
          <button type="button" className="pill" onClick={closeProject}>
            Cancel
          </button>
        )}
        {project && (
          <button
            type="button"
            className="pill ml-auto hover:text-bad"
            onClick={() => void remove()}
          >
            <Trash2 size={15} />
            Delete project
          </button>
        )}
      </div>
    </form>
  )
}
