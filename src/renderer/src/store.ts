import { create } from 'zustand'
import type {
  Bookmark,
  AccountStatus,
  CalendarEntry,
  ChatEvent,
  ChatItem,
  ConversationSummary,
  FeedAction,
  FeedCard,
  FileGrant,
  FileOp,
  FileScript,
  Mention,
  NewsItem,
  ProjectView,
  Reminder,
  SettingsView,
  ShoppingList,
  Todo,
  TodoList
} from '../../shared/types'
import { subjectStartsWith } from '../../shared/types'

interface State {
  settings: SettingsView | null
  accounts: AccountStatus | null
  conversations: ConversationSummary[]
  /** null means a fresh chat that is not saved until the first message. */
  activeId: string | null
  /** The open chat's own messages. Update cards are not part of them. */
  items: ChatItem[]
  /** Which tab the right column shows: the update cards or the open chat. */
  tab: Tab
  /** Update cards waiting to be acted on or dismissed, oldest first. */
  feed: FeedCard[]
  /** Open tasks, then tasks checked off today. */
  todos: Todo[]
  /** Every project's To Do lists, oldest first. */
  todoLists: TodoList[]
  /** Reminders still to go off, soonest first. */
  reminders: Reminder[]
  /** Shopping lists with their items, newest list first. */
  shopping: ShoppingList[]
  /** Every bookmark and folder, in the order they show within their folder. */
  bookmarks: Bookmark[]
  busy: Set<string>
  settingsOpen: boolean
  /** Whether the landing screen covers the window: at launch, after sitting idle, or on request. */
  landing: boolean
  /** Ids of the update cards already waiting when the landing screen came up; later ones are new. */
  landingKnown: string[]
  /** Text a panel wants placed in the message box; `n` changes so repeats still register. */
  suggestion: { text: string; n: number }
  /** Messages and cards the user has picked to point at in their next message. */
  mentions: Mention[]
  /** The news story open in the reader, which slides over the right column. */
  article: NewsItem | null
  /** The shopping list open over the right column, by id. */
  shoppingOpen: string | null
  /** The To Do list open over the right column, by id. */
  todoOpen: string | null
  /** The reminder whose details are open over the right column, by id. */
  reminderOpen: string | null
  /** The calendar event whose details are open over the right column. */
  eventOpen: CalendarEntry | null
  /** The bookmarks open over the right column, and the folder shown (none: the top level). */
  bookmarksOpen: { folderId?: string } | null
  /** Whether the stories read before are open over the right column. */
  newsHistoryOpen: boolean
  /** Bumped when accounts change so panels reload. */
  panelsVersion: number
  /** Every project, in the order they were made. */
  projects: ProjectView[]
  /**
   * The project whose workspace fills the right column, by id; `new` while one is being
   * set up; null for the ordinary updates and chat.
   */
  projectOpen: string | null
  /** Which part of the open project's workspace is showing. */
  projectTab: ProjectTab
  /**
   * Whether the grid of every project fills the right column. A project opened from it shows
   * in its place, and going back from that project returns to the grid.
   */
  projectsOpen: boolean
  /** Whether the file manager fills the right column. */
  filesOpen: boolean
  /** Which part of the file manager is showing. */
  filesTab: FilesTab
  /** The files and folders on this Mac shared with the app, by path. */
  fileGrants: FileGrant[]
  /** Changes to files waiting to be confirmed, and those that failed, oldest first. */
  fileOps: FileOp[]
  fileScripts: FileScript[]
  /** Bumped whenever files may have changed on disk, so open folders are read again. */
  filesVersion: number
  /** The file or folder picked in the file manager's tree. */
  fileSelected: { path: string; folder: boolean } | null

  init(): Promise<void>
  setSettings(view: SettingsView): void
  setAccounts(status: AccountStatus): void
  toggleSettings(open: boolean): void
  showLanding(show: boolean): void
  setTab(tab: Tab): void
  openArticle(item: NewsItem): void
  closeArticle(): void
  openShopping(id: string): void
  closeShopping(): void
  openTodoList(id: string): void
  closeTodoList(): void
  openReminder(id: string): void
  closeReminder(): void
  openEvent(event: CalendarEntry): void
  /** Opens the bookmarks at a folder, or at the top level. */
  openBookmarks(folderId?: string): void
  closeBookmarks(): void
  openNewsHistory(): void
  closeNewsHistory(): void
  loadBookmarks(): Promise<void>
  /** Opens a bookmark: a saved story in the reader, anything else in the browser. */
  visitBookmark(bookmark: Bookmark): void
  closeEvent(): void
  suggest(text: string): void
  loadProjects(): Promise<void>
  /**
   * Opens a project's workspace. The open chat becomes the project's most recent one, so a
   * message written there goes to the project.
   */
  openProject(id: string, tab?: ProjectTab): Promise<void>
  /** Opens the form for setting up a new project. */
  newProject(): void
  closeProject(): void
  openProjects(): void
  closeProjects(): void
  setProjectTab(tab: ProjectTab): void
  /** A fresh chat in the open project, not saved until the first message. */
  newProjectChat(): void
  loadFiles(): Promise<void>
  /** Opens the file manager, on the tab given or the one last shown. */
  openFiles(tab?: FilesTab, select?: { path: string; folder: boolean }): void
  closeFiles(): void
  setFilesTab(tab: FilesTab): void
  selectFile(selected: { path: string; folder: boolean } | null): void
  /** Files an update card under a project, or under none. */
  fileCard(id: string, projectId: string | null): Promise<void>
  /** A fresh chat outside any project. */
  newChat(): void
  openChat(id: string): Promise<void>
  removeChat(id: string): Promise<void>
  /** Deletes every saved chat and leaves a fresh one open. */
  clearChats(): Promise<void>
  mention(m: Mention): void
  unmention(id: string): void
  /** Sends the text along with any picked mentions, which are then cleared, and attached files. */
  send(text: string, mentions?: Mention[], files?: string[]): Promise<void>
  stop(): void
  loadFeed(): Promise<void>
  dismissCard(id: string): Promise<void>
  /** Clears every update card. */
  clearFeed(): Promise<void>
  /** Clears every card from the same origin as this one and stops new ones arriving. */
  /** Mutes where the card came from, or with `subject` only its emails whose subject starts so. */
  muteCard(card: FeedCard, subject?: string): Promise<void>
  /** Renames the sender on an email card, and on every other card from that sender. */
  renameSender(card: FeedCard, name: string): Promise<void>
  /** Opens the chat where the assistant got a head start on the card, and clears the card. */
  openPrepared(card: FeedCard): Promise<void>
  /** Opens the link, or hands the request to the assistant and clears the card. */
  actOnCard(card: FeedCard, action: FeedAction): Promise<void>
  loadShopping(): Promise<void>
  loadTodos(): Promise<void>
  loadReminders(): Promise<void>
  removeReminder(id: string): Promise<void>
  /** Moves a reminder to a new time. Rejects with the reason if it cannot be moved. */
  rescheduleReminder(id: string, dueAt: number): Promise<void>
  addTodo(title: string, listId: string): Promise<void>
  /** Puts the card's task on a To Do list and clears the card. */
  addCardToTodos(card: FeedCard, origin: string, to: TodoTarget): Promise<void>
  setTodoDone(id: string, done: boolean): Promise<void>
  removeTodo(id: string): Promise<void>
}

export type Tab = 'updates' | 'chat'
export type ProjectTab =
  'todos' | 'board' | 'shopping' | 'updates' | 'chat' | 'knowledge' | 'github' | 'settings'

export type FilesTab = 'browse' | 'staged' | 'scripts' | 'chat' | 'access' | 'settings'

/** Stands in for a project's id while the project is being set up. */
export const NEW_PROJECT = 'new'

/** AI providers that can search the web themselves, with no key beyond their own. */
const SEARCHING_PROVIDERS = ['anthropic', 'openai', 'google']

/** How the assistant searches the web with the current settings, or null if it cannot. */
export function webSearchVia(settings: SettingsView | null): 'tavily' | 'provider' | null {
  if (!settings) return null
  if (settings.secretsSet.tavily) return 'tavily'
  const { provider } = settings
  return SEARCHING_PROVIDERS.includes(provider) &&
    provider !== 'ollama' &&
    settings.secretsSet[`apiKey.${provider}`]
    ? 'provider'
    : null
}

export const MAX_MENTIONS = 5

let started = false

/** Puts away whatever panel is over the right column. */
const noPanel = {
  article: null,
  shoppingOpen: null,
  todoOpen: null,
  reminderOpen: null,
  eventOpen: null,
  bookmarksOpen: null,
  newsHistoryOpen: false
}

/** An address as bookmarks store it, so the same page compares equal however it was written. */
export function pageAddress(url: string): string {
  try {
    return new URL(url).href
  } catch {
    return url
  }
}

/**
 * Email cards stay in the updates after one of their actions is used, until the user clears
 * them; other cards are cleared by the action.
 */
const staysAfterAction = (card: FeedCard): boolean => card.source === 'gmail'

/** Where a new task goes: a list, or a project that has no list yet (it then gets its first). */
export type TodoTarget = { listId: string } | { projectId: string }

/** Asks first when the list still has tasks on it. True when the list is being deleted. */
export function removeTodoList(list: TodoList, tasks: number): boolean {
  const sure =
    tasks === 0 ||
    window.confirm(
      `Delete the list "${list.name}" and the ${tasks} task${tasks === 1 ? '' : 's'} on it?`
    )
  if (sure) void window.api.todos.removeList(list.id)
  return sure
}

export const useApp = create<State>((set, get) => ({
  settings: null,
  accounts: null,
  conversations: [],
  activeId: null,
  items: [],
  tab: 'updates',
  feed: [],
  todos: [],
  todoLists: [],
  reminders: [],
  shopping: [],
  bookmarks: [],
  busy: new Set(),
  settingsOpen: false,
  landing: false,
  landingKnown: [],
  suggestion: { text: '', n: 0 },
  mentions: [],
  article: null,
  shoppingOpen: null,
  todoOpen: null,
  reminderOpen: null,
  eventOpen: null,
  bookmarksOpen: null,
  newsHistoryOpen: false,
  panelsVersion: 0,
  projects: [],
  projectsOpen: false,
  projectOpen: null,
  projectTab: 'board',
  filesOpen: false,
  filesTab: 'browse',
  fileGrants: [],
  fileOps: [],
  fileScripts: [],
  filesVersion: 0,
  fileSelected: null,

  async init() {
    // React's StrictMode runs effects twice in development; subscribe to events only once.
    if (started) return
    started = true
    const [settings, accounts, conversations] = await Promise.all([
      window.api.settings.get(),
      window.api.accounts.status(),
      window.api.chat.list()
    ])
    set({ settings, accounts, conversations, landing: settings.landingOnLaunch })
    // Pick up where the user left off: the Chat tab reopens on the most recent chat.
    // The app itself starts on the updates, so loading that chat must not switch tabs.
    if (conversations[0]) {
      await get().openChat(conversations[0].id)
      set({ tab: 'updates', projectOpen: null, projectsOpen: false, filesOpen: false })
    }
    window.api.chat.onEvent((event) => applyEvent(event, set, get))
    window.api.feed.onChanged(() => void get().loadFeed())
    window.api.accounts.onChanged((accounts) => get().setAccounts(accounts))
    // The assistant changed a setting: the cards drawn from settings load again.
    window.api.settings.onChanged((settings) =>
      set((s) => ({ settings, panelsVersion: s.panelsVersion + 1 }))
    )
    window.api.feed.onShow(() => {
      set({
        tab: 'updates',
        projectOpen: null,
        projectsOpen: false,
        filesOpen: false,
        settingsOpen: false,
        ...noPanel
      })
      get().showLanding(false)
    })
    window.api.onNavigate((to) => {
      const s = get()
      if (to.screen !== 'settings') s.toggleSettings(false)
      if (to.screen === 'landing') return s.showLanding(true)
      s.showLanding(false)
      const home = { projectOpen: null, projectsOpen: false, filesOpen: false, ...noPanel }
      if (to.screen === 'updates' || to.screen === 'chat') set({ ...home, tab: to.screen })
      else if (to.screen === 'settings') s.toggleSettings(true)
      else if (to.screen === 'projects') s.openProjects()
      else if (to.screen === 'project' && to.projectId) {
        void s.loadProjects().then(() => s.openProject(to.projectId!, to.projectTab))
      } else if (to.screen === 'files') s.openFiles()
      else if (to.screen === 'bookmarks') s.openBookmarks()
      else if (to.screen === 'news-history') s.openNewsHistory()
    })
    window.api.projects.onChanged(() => void get().loadProjects())
    window.api.todos.onChanged(() => void get().loadTodos())
    window.api.bookmarks.onChanged(() => void get().loadBookmarks())
    window.api.shopping.onChanged(() => void get().loadShopping())
    window.api.reminders.onChanged(() => void get().loadReminders())
    window.api.files.onChanged(() => void get().loadFiles())
    // Reload now and then so tasks checked off yesterday drop away after midnight.
    setInterval(() => void get().loadTodos(), 5 * 60_000)
    await Promise.all([
      get().loadFeed(),
      get().loadTodos(),
      get().loadShopping(),
      get().loadBookmarks(),
      get().loadReminders(),
      get().loadProjects(),
      get().loadFiles()
    ])
    // Cards from before this launch are not news to a landing screen shown at launch.
    set((s) => ({ landingKnown: s.feed.map((c) => c.id) }))
  },

  setSettings: (settings) => set({ settings }),
  setAccounts: (accounts) => set((s) => ({ accounts, panelsVersion: s.panelsVersion + 1 })),
  toggleSettings: (settingsOpen) => set({ settingsOpen }),
  showLanding: (landing) => set((s) => ({ landing, landingKnown: s.feed.map((c) => c.id) })),
  // Anything that changes what the right column shows also puts the reader away.
  setTab: (tab) =>
    set({ tab, projectOpen: null, projectsOpen: false, filesOpen: false, ...noPanel }),
  // One panel at a time: a story, a shopping list, a reminder and an event take each other's place.
  openArticle: (article) => {
    // Sent before the reader appears, so the headlines reloading after it leave the story out.
    void window.api.news.opened(article.id)
    set({ ...noPanel, article })
  },
  closeArticle: () => set({ article: null }),
  openShopping: (shoppingOpen) => set({ ...noPanel, shoppingOpen }),
  closeShopping: () => set({ shoppingOpen: null }),
  openTodoList: (todoOpen) => set({ ...noPanel, todoOpen }),
  closeTodoList: () => set({ todoOpen: null }),
  openReminder: (reminderOpen) => set({ ...noPanel, reminderOpen }),
  closeReminder: () => set({ reminderOpen: null }),
  openEvent: (eventOpen) => set({ ...noPanel, eventOpen }),
  closeEvent: () => set({ eventOpen: null }),
  openBookmarks: (folderId) => set({ ...noPanel, bookmarksOpen: { folderId } }),
  closeBookmarks: () => set({ bookmarksOpen: null }),
  openNewsHistory: () => set({ ...noPanel, newsHistoryOpen: true }),
  closeNewsHistory: () => set({ newsHistoryOpen: false }),
  async loadBookmarks() {
    set({ bookmarks: await window.api.bookmarks.list() })
  },
  visitBookmark(b) {
    if (!b.url) return
    if (b.story) {
      // The reader takes a headline; a saved story is one whose id is its address.
      get().openArticle({ id: b.url, title: b.title, url: b.url, at: 0, feed: b.source })
    } else void window.api.openExternal(b.url)
  },
  // The message box is under the panels, so they are put away for the text to be seen.
  suggest: (text) =>
    set((s) => ({
      suggestion: { text, n: s.suggestion.n + 1 },
      // In a project or the file manager the message box is on its Chat tab.
      ...(s.filesOpen
        ? { filesTab: 'chat' as const }
        : s.projectOpen
          ? { projectTab: 'chat' as const }
          : { projectsOpen: false }),
      ...noPanel
    })),

  async loadProjects() {
    const projects = await window.api.projects.list()
    set((s) => ({
      projects,
      // A project deleted while its workspace is open leaves nothing to show there.
      ...(s.projectOpen &&
      s.projectOpen !== NEW_PROJECT &&
      !projects.some((p) => p.id === s.projectOpen)
        ? { projectOpen: null }
        : {})
    }))
  },

  async loadFiles() {
    const [fileGrants, fileOps, fileScripts] = await Promise.all([
      window.api.files.grants(),
      window.api.files.staged(),
      window.api.files.scripts()
    ])
    set((s) => ({ fileGrants, fileOps, fileScripts, filesVersion: s.filesVersion + 1 }))
  },

  openFiles(tab, select) {
    const { conversations, activeId } = get()
    // The file manager's chat is an ordinary one; a project's chat stays with its project.
    const inProject = Boolean(conversations.find((c) => c.id === activeId)?.projectId)
    set((s) => ({
      filesOpen: true,
      projectOpen: null,
      projectsOpen: false,
      filesTab: tab ?? s.filesTab,
      ...(select ? { fileSelected: select } : {}),
      ...(inProject ? { activeId: null, items: [] } : {}),
      ...noPanel
    }))
  },
  closeFiles: () => set({ filesOpen: false, ...noPanel }),
  setFilesTab: (filesTab) => set({ filesTab, ...noPanel }),
  selectFile: (fileSelected) => set({ fileSelected }),

  async openProject(id, tab) {
    set((s) => ({
      filesOpen: false,
      projectOpen: id,
      projectTab: tab ?? (s.projectTab === 'settings' ? 'board' : s.projectTab),
      ...noPanel
    }))
    const { conversations, activeId } = get()
    if (conversations.find((c) => c.id === activeId)?.projectId === id) return
    const latest = conversations.find((c) => c.projectId === id)
    const conversation = latest ? await window.api.chat.load(latest.id) : null
    // The user may have moved on while the chat was loading.
    if (get().projectOpen !== id) return
    set({ activeId: conversation?.id ?? null, items: conversation?.items ?? [] })
  },

  newProject: () =>
    set({ filesOpen: false, projectOpen: NEW_PROJECT, projectTab: 'settings', ...noPanel }),
  closeProject: () => set({ projectOpen: null, ...noPanel }),
  openProjects: () => set({ projectsOpen: true, projectOpen: null, filesOpen: false, ...noPanel }),
  closeProjects: () => set({ projectsOpen: false, ...noPanel }),
  setProjectTab: (projectTab) => set({ projectTab, ...noPanel }),
  newProjectChat: () => set({ activeId: null, items: [], projectTab: 'chat', ...noPanel }),

  async fileCard(id, projectId) {
    set((s) => ({
      feed: s.feed.map((c) =>
        c.id === id ? { ...c, projectId: projectId ?? undefined, projectTried: true } : c
      )
    }))
    await window.api.feed.setProject(id, projectId)
  },

  mention: (m) =>
    set((s) =>
      s.mentions.some((x) => x.id === m.id) || s.mentions.length >= MAX_MENTIONS
        ? {}
        : { mentions: [...s.mentions, m] }
    ),
  unmention: (id) => set((s) => ({ mentions: s.mentions.filter((m) => m.id !== id) })),

  // In the file manager a new chat stays there, on its Chat tab.
  newChat: () =>
    set((s) => ({
      activeId: null,
      items: [],
      projectOpen: null,
      ...(s.filesOpen
        ? { filesTab: 'chat' as const }
        : { tab: 'chat' as const, projectsOpen: false }),
      ...noPanel
    })),

  async openChat(id) {
    const conversation = await window.api.chat.load(id)
    if (!conversation) return
    // A project's chat opens in the project's workspace; any other in the Chat tab.
    const project = get().projects.find((p) => p.id === conversation.projectId)
    set({
      activeId: id,
      items: conversation.items,
      ...(project
        ? { projectOpen: project.id, projectTab: 'chat' as const, filesOpen: false }
        : get().filesOpen
          ? { projectOpen: null, filesTab: 'chat' as const }
          : { projectOpen: null, projectsOpen: false, tab: 'chat' as const }),
      ...noPanel
    })
    // A chat the assistant started by itself is not in the list yet.
    if (!get().conversations.some((c) => c.id === id)) {
      set({ conversations: await window.api.chat.list() })
    }
  },

  async removeChat(id) {
    await window.api.chat.remove(id)
    set((s) => ({
      conversations: s.conversations.filter((c) => c.id !== id),
      ...(s.activeId === id ? { activeId: null, items: [] } : {})
    }))
  },

  async clearChats() {
    await window.api.chat.removeAll()
    set({ conversations: [], activeId: null, items: [], busy: new Set() })
  },

  async send(text, mentions = [], files = []) {
    // Whatever tab the message was sent from, the reply is in the chat. In a project's
    // workspace that is the project's Chat tab, and a new chat belongs to the project.
    const open = get().projectOpen
    const projectId = open && open !== NEW_PROJECT ? open : undefined
    set({
      ...(get().filesOpen
        ? { filesTab: 'chat' as const }
        : projectId
          ? { projectTab: 'chat' as const }
          : { tab: 'chat' as const, projectsOpen: false }),
      ...noPanel,
      ...(mentions.length ? { mentions: [] } : {})
    })
    let id = get().activeId
    if (!id) {
      const created = await window.api.chat.create(projectId)
      id = created.id
      set((s) => ({ activeId: id, items: [], conversations: [created, ...s.conversations] }))
    }
    set((s) => ({ busy: new Set(s.busy).add(id!) }))
    await window.api.chat.send(id, text, mentions, files)
  },

  stop() {
    const id = get().activeId
    if (id) void window.api.chat.stop(id)
  },
  async loadFeed() {
    set({ feed: await window.api.feed.list() })
  },

  async dismissCard(id) {
    set((s) => ({ feed: s.feed.filter((c) => c.id !== id) }))
    await window.api.feed.dismiss(id)
  },

  async clearFeed() {
    set({ feed: [] })
    await window.api.feed.dismissAll()
  },

  async muteCard(card, subject) {
    const key = card.origin?.key
    const gone = (c: FeedCard): boolean =>
      c.id === card.id ||
      (key !== undefined &&
        c.origin?.key === key &&
        (!subject || subjectStartsWith(c.title, subject)))
    set((s) => ({ feed: s.feed.filter((c) => !gone(c)) }))
    set({ settings: await window.api.feed.mute(card.id, subject) })
  },

  async renameSender(card, name) {
    const key = card.origin?.key
    const to = name.replace(/\s+/g, ' ').trim()
    if (!key || !to) return
    // Show it straight away on every card from the sender; the reload that follows confirms it.
    set((s) => ({
      feed: s.feed.map((c) =>
        c.origin?.key === key ? { ...c, meta: to, origin: { key, name: to } } : c
      )
    }))
    set({ settings: await window.api.feed.rename(card.id, to) })
    await get().loadFeed()
  },

  async openPrepared(card) {
    const id = card.prepared?.conversationId
    if (!id) return
    await get().openChat(id)
    // The work continues in that chat, so the card has done its job. An email card stays.
    if (get().activeId === id && !staysAfterAction(card)) await get().dismissCard(card.id)
  },

  async actOnCard(card, action) {
    if (action.kind === 'open') {
      await window.api.openExternal(action.value)
    } else if (action.kind === 'ask') {
      // The request continues in the chat, so the card has done its job. An email card stays.
      if (!staysAfterAction(card)) await get().dismissCard(card.id)
      await get().send(action.value)
    }
  },

  async loadShopping() {
    set({ shopping: await window.api.shopping.list() })
  },

  async loadReminders() {
    set({ reminders: await window.api.reminders.list() })
  },

  async removeReminder(id) {
    set((s) => ({ reminders: s.reminders.filter((r) => r.id !== id) }))
    await window.api.reminders.remove(id)
  },

  async rescheduleReminder(id, dueAt) {
    const moved = await window.api.reminders.reschedule(id, dueAt)
    set((s) => ({
      reminders: s.reminders.map((r) => (r.id === id ? moved : r)).sort((a, b) => a.dueAt - b.dueAt)
    }))
  },

  async loadTodos() {
    const [todos, todoLists] = await Promise.all([
      window.api.todos.list(),
      window.api.todos.lists()
    ])
    set({ todos, todoLists })
  },

  async addTodo(title, listId) {
    await window.api.todos.add({ title, listId })
  },

  async addCardToTodos(card, origin, to) {
    if (!card.todo) return
    await window.api.todos.add({
      title: card.todo.title,
      url: card.todo.url,
      origin,
      ...to
    })
    // The task now carries the link back, so the card has done its job. An email card stays.
    if (!staysAfterAction(card)) await get().dismissCard(card.id)
  },

  async setTodoDone(id, done) {
    // Show the tick straight away; the reload that follows puts the list in its final order.
    set((s) => ({
      todos: s.todos.map((t) => (t.id === id ? { ...t, doneAt: done ? Date.now() : undefined } : t))
    }))
    await window.api.todos.setDone(id, done)
  },

  async removeTodo(id) {
    set((s) => ({ todos: s.todos.filter((t) => t.id !== id) }))
    await window.api.todos.remove(id)
  }
}))

function applyEvent(
  event: ChatEvent,
  set: (fn: (s: State) => Partial<State>) => void,
  get: () => State
): void {
  const active = get().activeId === event.conversationId
  switch (event.type) {
    case 'item':
      if (!active) return
      set((s) => {
        const at = s.items.findIndex((i) => i.id === event.item.id)
        const items =
          at >= 0 ? s.items.map((i, n) => (n === at ? event.item : i)) : [...s.items, event.item]
        return { items }
      })
      break
    case 'delta':
      if (!active) return
      set((s) => ({
        items: s.items.map((i) =>
          i.id === event.id && i.kind === 'assistant' ? { ...i, text: i.text + event.text } : i
        )
      }))
      break
    case 'title':
      set((s) => ({
        conversations: s.conversations.map((c) =>
          c.id === event.conversationId ? { ...c, title: event.title, updatedAt: Date.now() } : c
        )
      }))
      break
    case 'done':
      set((s) => {
        const busy = new Set(s.busy)
        busy.delete(event.conversationId)
        return { busy }
      })
      break
  }
}

/** Asks before every saved chat is deleted. */
export function confirmClearChats(count: number): boolean {
  return window.confirm(`Delete all ${count} chat${count === 1 ? '' : 's'}? This can't be undone.`)
}
