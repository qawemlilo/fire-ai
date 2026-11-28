import { create } from 'zustand'
import { useApp } from './store'

// Where the Files tab is, shared with whatever sends the user there.

export interface Crumb {
  path: string
  name: string
}

/** Where the tab is: the folders from the top level down to the open one. Kept across tabs. */
export const useLibrary = create<{ trail: Crumb[] }>(() => ({ trail: [] }))

const PROJECTS: Crumb = { path: 'projects', name: 'Projects' }

/** Shows the Files tab at a folder: one of the user's own, or a project's. */
export function openLibraryAt(path: string, name: string): void {
  useLibrary.setState({
    trail: path.startsWith('projects/') ? [PROJECTS, { path, name }] : [{ path, name }]
  })
  useApp.getState().setTab('files')
}
