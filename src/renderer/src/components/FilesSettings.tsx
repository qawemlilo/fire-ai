import { useRef, useState } from 'react'
import { AppWindow, Plus, X } from 'lucide-react'
import { appName, problem } from '../files'
import { useApp } from '../store'

// The Settings tab of My Computer: which app opens each kind of file. A kind is a file
// ending, such as pdf. Kinds not listed open in whatever macOS opens them with.

const field =
  'min-w-0 rounded-full bg-tile px-4 py-2 text-[14px] outline-none placeholder:text-muted focus:bg-bubble'
const iconButton = 'shrink-0 rounded-full p-1.5 text-muted hover:text-ink disabled:opacity-40'

/** Endings as typed, "pdf, .JPG *.png", one by one. */
const endings = (text: string): string[] =>
  text
    .split(/[\s,;]+/)
    .map((t) =>
      t
        .trim()
        .toLowerCase()
        .replace(/^\*?\./, '')
    )
    .filter(Boolean)

export default function FilesSettings(): React.JSX.Element {
  const openers = useApp((s) => s.settings?.fileOpeners ?? {})
  const setSettings = useApp((s) => s.setSettings)
  const [types, setTypes] = useState('')
  const [app, setApp] = useState('')
  const [error, setError] = useState('')
  const typesBox = useRef<HTMLInputElement>(null)
  // One row for each app, with every file type it opens.
  const apps = [...new Set(Object.values(openers))].sort((a, b) =>
    appName(a).localeCompare(appName(b))
  )

  const save = (which: string[], to: string | null): Promise<void> => {
    setError('')
    return window.api.files
      .setOpener(which, to)
      .then(setSettings)
      .catch((err) => setError(problem(err)))
  }
  const choose = async (): Promise<string | null> => {
    setError('')
    return window.api.files.chooseApp().catch((err) => {
      setError(problem(err))
      return null
    })
  }
  const add = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const which = endings(types)
    if (!which.length) {
      setError('Type a file type first: the ending of the file’s name, such as pdf.')
      typesBox.current?.focus()
      return
    }
    // With no app picked yet, Add asks for one.
    const to = app || (await choose())
    if (!to) return
    setApp(to)
    try {
      setSettings(await window.api.files.setOpener(which, to))
      setTypes('')
      setApp('')
    } catch (err) {
      setError(problem(err))
    }
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges]"
      data-under-reader
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-4">
        <section className="card flex flex-col gap-4 p-5">
          <div>
            <h2 className="text-[16px] font-semibold">Apps for file types</h2>
            <p className="mt-1 text-[14px] leading-snug text-muted">
              Which app a file opens in when you open it from My Computer. A type is the ending of a
              file’s name, such as pdf. Types not listed here open as they do in the Finder.
            </p>
          </div>
          {apps.length > 0 && (
            <ul className="flex flex-col">
              {apps.map((path) => {
                const mine = Object.keys(openers)
                  .filter((t) => openers[t] === path)
                  .sort()
                return (
                  <li
                    key={path}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-3 first:border-t-0"
                  >
                    <AppWindow size={17} className="shrink-0 text-accent" />
                    <span
                      className="min-w-0 flex-[0_1_180px] truncate text-[15px] font-medium"
                      title={path}
                    >
                      {appName(path)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                      {mine.map((t) => (
                        <span
                          key={t}
                          className="flex items-center gap-1 rounded-full bg-tile py-1 pr-1 pl-2.5 text-[13px] font-medium"
                        >
                          .{t}
                          <button
                            className="rounded-full p-0.5 text-muted hover:text-bad"
                            aria-label={`Stop opening .${t} files in ${appName(path)}`}
                            title="Open this type as the Finder does"
                            onClick={() => void save([t], null)}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </span>
                    <button
                      className="pill shrink-0"
                      title="Open these types in another app"
                      onClick={() =>
                        void choose().then((chosen) => {
                          if (chosen) void save(mine, chosen)
                        })
                      }
                    >
                      Change app
                    </button>
                    <button
                      className={`${iconButton} hover:text-bad`}
                      aria-label={`Remove ${appName(path)}`}
                      title="Open all of these types as the Finder does"
                      onClick={() => void save(mine, null)}
                    >
                      <X size={16} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void add(e)}>
            <label className="flex min-w-0 flex-[1_1_220px] flex-col gap-1 text-[12.5px] font-medium text-muted">
              File types
              <input
                ref={typesBox}
                value={types}
                spellCheck={false}
                placeholder="pdf, or several: jpg, png, gif"
                className={field}
                onChange={(e) => {
                  setTypes(e.target.value)
                  setError('')
                }}
              />
            </label>
            <div className="flex flex-col gap-1 text-[12.5px] font-medium text-muted">
              Open in
              <button
                type="button"
                className="pill"
                onClick={() => void choose().then((chosen) => chosen && setApp(chosen))}
              >
                <AppWindow size={15} />
                {app ? appName(app) : 'Choose an app'}
              </button>
            </div>
            <button type="submit" className="pill pill-dark">
              <Plus size={15} />
              Add
            </button>
          </form>
          {error && (
            <p role="alert" className="text-[13.5px] text-bad">
              {error}
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
