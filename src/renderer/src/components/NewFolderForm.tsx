import { useState } from 'react'

/**
 * Naming a new bookmarks folder, made inside `parentId` or at the top level without one.
 * Shown by the bookmarks panel and by the bookmarks card in the left column.
 */
export default function NewFolderForm(props: {
  parentId?: string
  /** Called once the folder is made, or the form is put away. */
  onDone: () => void
  className?: string
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    try {
      await window.api.bookmarks.addFolder(name, props.parentId)
      props.onDone()
    } catch (err) {
      setError(
        (err instanceof Error ? err.message : String(err)).replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          ''
        )
      )
    }
  }

  return (
    <form
      className={`flex flex-wrap items-center gap-2 ${props.className ?? ''}`}
      onSubmit={(e) => void create(e)}
      onKeyDown={(e) => {
        // Escape here puts the form away, not the panel it may be in.
        if (e.key === 'Escape') {
          e.stopPropagation()
          e.nativeEvent.stopImmediatePropagation()
          props.onDone()
        }
      }}
    >
      <input
        value={name}
        autoFocus
        maxLength={120}
        aria-label="Name for the new folder"
        placeholder="Folder name"
        className="min-w-0 flex-[1_1_120px] rounded-full bg-tile px-4 py-2 text-[14.5px] outline-none placeholder:text-muted focus:bg-bubble"
        onChange={(e) => {
          setName(e.target.value)
          setError('')
        }}
      />
      <button type="submit" className="pill pill-dark shrink-0" disabled={!name.trim()}>
        Create
      </button>
      <button type="button" className="pill shrink-0" onClick={props.onDone}>
        Cancel
      </button>
      {error && (
        <p role="alert" className="w-full pl-4 text-[13.5px] text-bad">
          {error}
        </p>
      )}
    </form>
  )
}
