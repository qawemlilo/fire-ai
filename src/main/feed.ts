// Tiny signals that the update cards or the todo list changed, so the window can reload them,
// and the way a chat turn started outside the window (a head start on an email) reaches it.
// They live on their own so the monitor, tools and IPC can use them without importing each other.

import type { ChatEvent } from '../shared/types'

let feedListener: () => void = () => {}
let todosListener: () => void = () => {}

export const onFeedChanged = (fn: () => void): void => void (feedListener = fn)
export const feedChanged = (): void => feedListener()

export const onTodosChanged = (fn: () => void): void => void (todosListener = fn)
export const todosChanged = (): void => todosListener()

let chatListener: (event: ChatEvent) => void = () => {}

export const onChatEvent = (fn: (event: ChatEvent) => void): void => void (chatListener = fn)
export const chatEvent = (event: ChatEvent): void => chatListener(event)

let shoppingListener: () => void = () => {}

export const onShoppingChanged = (fn: () => void): void => void (shoppingListener = fn)
export const shoppingChanged = (): void => shoppingListener()

let remindersListener: () => void = () => {}

export const onRemindersChanged = (fn: () => void): void => void (remindersListener = fn)
export const remindersChanged = (): void => remindersListener()

let bookmarksListener: () => void = () => {}

export const onBookmarksChanged = (fn: () => void): void => void (bookmarksListener = fn)
export const bookmarksChanged = (): void => bookmarksListener()

let projectsListener: () => void = () => {}

export const onProjectsChanged = (fn: () => void): void => void (projectsListener = fn)
export const projectsChanged = (): void => projectsListener()

let filesListener: () => void = () => {}

export const onFilesChanged = (fn: () => void): void => void (filesListener = fn)
export const filesChanged = (): void => filesListener()
