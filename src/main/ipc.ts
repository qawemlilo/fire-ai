import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { statSync } from 'fs'
import { basename } from 'path'
import { MAX_ATTACHMENTS } from './ai/attach'
import type {
  ArticleAbout,
  ChatEvent,
  Mention,
  NewBookmark,
  NewFileOp,
  NewTodo,
  PanelResult,
  ProjectEnv,
  AutomationInput,
  ProjectInput,
  RadioQuery,
  SecretKey,
  Settings,
  ProviderId
} from '../shared/types'
import { muteId } from '../shared/types'
import { viewing } from './activity'
import { activityYears } from './store/db'
import { listModels } from './ai/models'
import { PROVIDERS } from './ai/providers'
import { accountStatus, openConversation, resolveApproval, runTurn, stopTurn } from './ai/chat'
import {
  connectGithubDevice,
  disconnectGithub,
  githubStatus,
  GithubNotConnectedError,
  repoOverview,
  verifyGithub
} from './connectors/github'
import { createProject, projectOrThrow, projectViews, updateProject } from './connectors/projects'
import {
  addKnowledge,
  forgetKnowledge,
  knowledgeFiles,
  knowledgePath,
  removeKnowledge
} from './connectors/projects/knowledge'
import { fileCards, reconsiderCards } from './connectors/projects/match'
import { serverName, testServer } from './connectors/projects/ssh'
import {
  board,
  changeTicket,
  deleteTicket,
  forgetTrelloSecrets,
  moveList,
  newList,
  newTicket,
  placeTicket,
  removeList,
  renameList
} from './connectors/projects/tickets'
import {
  attachData,
  attachFiles,
  attachmentPath,
  removeAttachment,
  sweepAttachments
} from './connectors/projects/attachments'
import {
  connectGoogle,
  disconnectGoogle,
  googleStatus,
  NotConnectedError,
  onGoogleSignedOut
} from './connectors/google/auth'
import {
  downloadAttachment,
  revealDownload,
  saveAttachmentToDrive,
  saveAttachmentToFiles,
  saveAttachmentToKnowledge
} from './connectors/google/attachments'
import { storeAutomation } from './automation'
import {
  addToLibrary,
  deleteFolder,
  libraryPath,
  listLibrary,
  newLibraryFolder,
  removeFromLibrary,
  renameFolder
} from './connectors/library'
import { calendarPanel } from './connectors/google/calendar'
import { createFolder, listFolders } from './connectors/google/drive'
import { readArticle, summarizeArticle } from './connectors/reader'
import {
  cleanNewsFeeds,
  cleanNewsHidden,
  detectInterests,
  findNewsSource,
  markStoryOpened,
  newsPanel,
  newsThumbnail,
  recentPublishers,
  resetNewsVotes,
  voteOnStory
} from './connectors/news'
import { cleanClockCities, cleanLocations, searchPlaces, weatherPanel } from './connectors/weather'
import {
  feedChanged,
  remindersChanged,
  bookmarksChanged,
  onBookmarksChanged,
  onChatEvent,
  onFeedChanged,
  onFilesChanged,
  filesChanged,
  onProjectsChanged,
  onRemindersChanged,
  projectsChanged,
  onShoppingChanged,
  onNavigate,
  onProjectsEdited,
  onSettingsChanged,
  onTodosChanged,
  shoppingChanged,
  todosChanged
} from './feed'
import { chromeProfiles, importChrome, isProfile } from './connectors/bookmarks'
import { followChrome } from './chromeWatch'
import { allow, follow } from './connectors/files/access'
import {
  addGrants,
  applyOps,
  trashNow,
  createEntry,
  discardOps,
  grantsView,
  listFolder,
  readFileView,
  setAccess,
  stage,
  writeText
} from './connectors/files/ops'
import { openFile, setOpener } from './connectors/files/openers'
import { runScript, saveScript, startScripts } from './connectors/files/scripts'
import { extensionStatus, newExtensionCode, startExtension, turnOffExtension } from './extension'
import { readMessageDisplayText } from './connectors/google/gmail'
import { clip } from './ai/tooldef'
import { checkNow, scheduleMonitor, startMonitor } from './monitor'
import { startReminders } from './reminders'
import {
  addBookmark,
  addBookmarkFolder,
  addShoppingItems,
  addTodo,
  addTodoList,
  listBookmarks,
  listReadArticles,
  clearReadArticles,
  deleteReadArticle,
  removeBookmark,
  removeBookmarkUrl,
  updateBookmark,
  createConversation,
  createShoppingList,
  listShoppingLists,
  removeShoppingItem,
  removeShoppingList,
  setShoppingListCompleted,
  setShoppingListProject,
  updateShoppingItem,
  deleteAllConversations,
  deleteConversation,
  dismissAllFeedCards,
  dismissFeedCard,
  dismissFeedOrigin,
  getProject,
  removeProject,
  setFeedCardProject,
  listConversations,
  listFeed,
  listFileOps,
  listFileScripts,
  removeFileGrant,
  removeFileScript,
  listReminders,
  listTodoLists,
  listTodos,
  pendingFeed,
  actor,
  record,
  removeReminder,
  rescheduleReminder,
  removeTodo,
  removeTodoList,
  renameTodoList,
  renameFeedOrigin,
  setTodoDone,
  automationRuns,
  listAutomations,
  removeAutomation
} from './store/db'
import { setSecret } from './store/secrets'
import { getSettings, isSecretKey, settingsView, updateSettings } from './store/settings'
import { cleanLandingLayout } from '../shared/landing'
import { cleanThemes, DEFAULT_THEME_ID, findTheme } from '../shared/themes'
import {
  addWallpaper,
  installWallpaper,
  listWallpapers,
  removeWallpaper,
  wallpaperInstalled
} from './wallpapers'

import {
  clearRecent,
  onRadioChanged,
  addLibrary,
  editLibrary,
  refreshLibraries,
  refreshLibrary,
  removeLibrary,
  addStation,
  checkStream,
  editStation,
  removeStation,
  playStation,
  radioCountries,
  isRadioWindow,
  radioState,
  searchStations,
  setRadioMode,
  setRadioPlaying,
  sleepRadio,
  toggleFavourite,
  updateRadio
} from './radio'
import {
  downloadEpisode,
  followPodcast,
  onPodcastsChanged,
  playedAll,
  podcastEpisodes,
  podcastState,
  refreshPodcast,
  removeDownload,
  saveProgress,
  searchPodcasts,
  setPlayed,
  unfollowPodcast,
  watchPodcasts
} from './podcasts'

function broadcast(channel: string, payload?: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, payload)
}

/** Panels never throw to the renderer; they report why they have nothing to show. */
async function panel<T>(connected: boolean, load: () => Promise<T>): Promise<PanelResult<T>> {
  if (!connected) return { ok: false, reason: 'not-connected' }
  try {
    return { ok: true, data: await load() }
  } catch (err) {
    if (err instanceof NotConnectedError || err instanceof GithubNotConnectedError) {
      return { ok: false, reason: 'not-connected' }
    }
    return { ok: false, reason: 'error', message: err instanceof Error ? err.message : String(err) }
  }
}

export function registerIpc(): void {
  onFeedChanged(() => broadcast('feed:changed'))
  onTodosChanged(() => broadcast('todos:changed'))
  onBookmarksChanged(() => broadcast('bookmarks:changed'))
  onShoppingChanged(() => broadcast('shopping:changed'))
  onChatEvent((event) => broadcast('chat:event', event))
  onRemindersChanged(() => broadcast('reminders:changed'))
  onProjectsChanged(() => broadcast('projects:changed'))
  onFilesChanged(() => broadcast('files:changed'))
  onSettingsChanged(() => {
    // The interval between background checks may be what changed.
    scheduleMonitor()
    broadcast('settings:changed', settingsView())
  })
  onNavigate((to) => {
    // Only the app's own window has screens to show; the radio's window is left alone.
    for (const win of BrowserWindow.getAllWindows()) {
      if (!isRadioWindow(win)) win.webContents.send('app:navigate', to)
    }
  })
  onRadioChanged((state) => broadcast('radio:changed', state))
  onPodcastsChanged((state) => broadcast('podcasts:changed', state))
  watchPodcasts()
  onGoogleSignedOut(() => broadcast('accounts:changed', accountStatus()))
  startScripts()
  startMonitor()
  startReminders()
  void startExtension()
  followChrome()
  void sweepAttachments()
  try {
    forgetTrelloSecrets()
  } catch (err) {
    console.error('Could not delete the old Trello keys:', err)
  }

  ipcMain.handle('settings:get', () => settingsView())
  ipcMain.handle('settings:listModels', (_e, provider: ProviderId) => {
    if (!(provider in PROVIDERS)) throw new Error('Unknown provider.')
    return listModels(provider)
  })
  ipcMain.handle('settings:update', (_e, patch: Partial<Settings>) => {
    if ('weatherLocations' in patch) patch.weatherLocations = cleanLocations(patch.weatherLocations)
    if ('clockCities' in patch) patch.clockCities = cleanClockCities(patch.clockCities)
    if ('newsFeeds' in patch) patch.newsFeeds = cleanNewsFeeds(patch.newsFeeds)
    if ('newsAuto' in patch) patch.newsAuto = Boolean(patch.newsAuto)
    if ('landingOnLaunch' in patch) patch.landingOnLaunch = Boolean(patch.landingOnLaunch)
    if ('landingIdleMinutes' in patch) {
      const minutes = Math.trunc(Number(patch.landingIdleMinutes))
      patch.landingIdleMinutes = minutes >= 0 && minutes <= 240 ? minutes : 5
    }
    if ('landingLayout' in patch) patch.landingLayout = cleanLandingLayout(patch.landingLayout)
    if ('newsHidden' in patch) patch.newsHidden = cleanNewsHidden(patch.newsHidden)
    if ('skipNewsletters' in patch) patch.skipNewsletters = Boolean(patch.skipNewsletters)
    if ('proactive' in patch) patch.proactive = Boolean(patch.proactive)
    if ('activityHiddenYears' in patch) {
      const years = Array.isArray(patch.activityHiddenYears) ? patch.activityHiddenYears : []
      patch.activityHiddenYears = [...new Set(years)]
        .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 9999)
        .slice(0, 200)
    }
    delete patch.newsDetected
    // Votes change only through news:vote and news:resetVotes.
    delete patch.newsVotes
    // Rules for sorting mail change only through the assistant's mail_rules tool.
    delete patch.mailRules
    // Sender names change only through feed:rename.
    delete patch.senderNames
    // Apps for file types change only through files:setOpener, which checks the app.
    delete patch.fileOpeners
    // The window can only unmute; muting goes through feed:mute, which knows the card's origin.
    if ('mutedOrigins' in patch) {
      const keep = new Set(
        (Array.isArray(patch.mutedOrigins) ? patch.mutedOrigins : [])
          .filter((m) => typeof m?.key === 'string')
          .map(muteId)
      )
      patch.mutedOrigins = getSettings().mutedOrigins.filter((m) => keep.has(muteId(m)))
    }
    if ('weatherUnit' in patch && patch.weatherUnit !== 'fahrenheit') patch.weatherUnit = 'celsius'
    if ('theme' in patch && patch.theme !== 'light' && patch.theme !== 'dark') {
      patch.theme = 'system'
    }
    if ('customThemes' in patch) patch.customThemes = cleanThemes(patch.customThemes)
    // The theme in use must exist, also after this change removes one.
    const themes = patch.customThemes ?? getSettings().customThemes
    const themeId = 'themeId' in patch ? String(patch.themeId) : getSettings().themeId
    if ('themeId' in patch || 'customThemes' in patch) {
      patch.themeId = findTheme(themeId, themes) ? themeId : DEFAULT_THEME_ID
    }
    if ('wallpaper' in patch && !wallpaperInstalled(patch.wallpaper)) patch.wallpaper = ''
    if ('wallpaperDim' in patch) {
      const dim = Math.round(Number(patch.wallpaperDim))
      patch.wallpaperDim = Number.isFinite(dim) ? Math.min(80, Math.max(0, dim)) : 30
    }
    if ('chromeFollow' in patch) {
      const profiles = Array.isArray(patch.chromeFollow) ? patch.chromeFollow : []
      patch.chromeFollow = [
        ...new Set(profiles.filter((p) => typeof p === 'string' && isProfile(p)))
      ]
    }
    updateSettings(patch)
    scheduleMonitor()
    followChrome()
    return settingsView()
  })
  ipcMain.handle('settings:setSecret', async (_e, key: SecretKey, value: string) => {
    if (!isSecretKey(key)) throw new Error('Unknown setting.')
    setSecret(key, value.trim() || undefined)
    // The name only: the value itself is never written anywhere but the encrypted store.
    record(
      value.trim() ? 'secret.set' : 'secret.removed',
      `${value.trim() ? 'Saved' : 'Removed'} ${key}`
    )
    if (key === 'github.token') {
      if (value.trim()) {
        // A pasted token is checked straight away so a typo shows up here, not mid-chat.
        try {
          await verifyGithub()
        } catch (err) {
          disconnectGithub()
          throw err
        }
      } else disconnectGithub()
    }
    return settingsView()
  })

  ipcMain.handle('wallpapers:list', () => listWallpapers())
  ipcMain.handle('wallpapers:install', async (_e, file: string) => {
    await installWallpaper(String(file))
    return listWallpapers()
  })
  ipcMain.handle('wallpapers:add', (e) => addWallpaper(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('wallpapers:remove', (_e, file: string) => {
    removeWallpaper(String(file))
    if (getSettings().wallpaper === file) updateSettings({ wallpaper: '' })
    return settingsView()
  })

  ipcMain.handle('accounts:status', () => accountStatus())
  ipcMain.handle('accounts:connectGoogle', async () => {
    await connectGoogle()
    record('account.connected', 'Connected Google')
    return accountStatus()
  })
  ipcMain.handle('accounts:connectGithub', async () => {
    await connectGithubDevice((code) => broadcast('accounts:device-code', code))
    record('account.connected', 'Connected GitHub')
    return accountStatus()
  })
  ipcMain.handle('accounts:disconnect', (_e, account: 'google' | 'github') => {
    if (account === 'google') disconnectGoogle()
    else disconnectGithub()
    record('account.disconnected', `Disconnected ${account === 'google' ? 'Google' : 'GitHub'}`)
    return accountStatus()
  })

  ipcMain.handle('chat:list', () => listConversations())
  ipcMain.handle('chat:load', (_e, id: string) => {
    const c = openConversation(id)
    return (
      c && {
        id: c.id,
        title: c.title,
        updatedAt: c.updatedAt,
        items: c.items,
        ...(c.projectId ? { projectId: c.projectId } : {})
      }
    )
  })
  ipcMain.handle('chat:create', (_e, projectId?: string) => {
    const project = typeof projectId === 'string' ? getProject(projectId) : undefined
    const c = createConversation(project?.id)
    return {
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      items: c.items,
      ...(c.projectId ? { projectId: c.projectId } : {})
    }
  })
  ipcMain.handle('chat:remove', (_e, id: string) => {
    stopTurn(id)
    deleteConversation(id)
  })
  ipcMain.handle('chat:removeAll', () => {
    for (const c of listConversations()) stopTurn(c.id)
    deleteAllConversations()
  })
  ipcMain.handle(
    'chat:send',
    (_e, id: string, text: string, mentions?: Mention[], files?: string[]) => {
      const pointed = (Array.isArray(mentions) ? mentions : []).slice(0, 5).map((m) => ({
        id: String(m.id),
        label: String(m.label).slice(0, 120),
        text: String(m.text).slice(0, 4000)
      }))
      const attached = (Array.isArray(files) ? files : [])
        .filter((f) => typeof f === 'string' && f)
        .slice(0, MAX_ATTACHMENTS)
      // Runs in the background; progress reaches the window as chat events.
      void runTurn(
        id,
        String(text ?? ''),
        pointed,
        (event: ChatEvent) => broadcast('chat:event', event),
        {
          files: attached
        }
      )
    }
  )
  ipcMain.handle('chat:pickFiles', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const options: Electron.OpenDialogOptions = {
      title: 'Attach files',
      buttonLabel: 'Attach',
      properties: ['openFile', 'multiSelections']
    }
    const picked = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (picked.canceled) return []
    return picked.filePaths.slice(0, MAX_ATTACHMENTS).map((path) => {
      let bytes = 0
      try {
        bytes = statSync(path).size
      } catch {
        // Reported when the message is sent.
      }
      return { path, name: basename(path), bytes }
    })
  })
  ipcMain.handle('chat:stop', (_e, id: string) => stopTurn(id))
  ipcMain.handle('chat:resolveApproval', (_e, toolCallId: string, approved: boolean) =>
    resolveApproval(toolCallId, approved)
  )

  ipcMain.handle('panels:calendar', () => panel(googleStatus().connected, calendarPanel))

  ipcMain.handle('panels:weather', () => panel(true, weatherPanel))
  ipcMain.handle('panels:news', (_e, feedId?: string) =>
    panel(true, () => newsPanel(typeof feedId === 'string' ? feedId : undefined))
  )
  ipcMain.handle('news:detect', () => detectInterests())
  ipcMain.handle('news:findSource', (_e, address: string) => findNewsSource(String(address)))
  ipcMain.handle('news:publishers', () => recentPublishers())
  ipcMain.handle('news:vote', (_e, itemId: string, vote: number) => {
    voteOnStory(String(itemId), vote === 1 ? 1 : vote === -1 ? -1 : 0)
    return settingsView()
  })
  ipcMain.handle('news:resetVotes', (_e, publisher?: string) => {
    resetNewsVotes(typeof publisher === 'string' ? publisher : undefined)
    return settingsView()
  })
  ipcMain.handle('news:thumbnail', (_e, itemId: string, large?: boolean) =>
    newsThumbnail(String(itemId), large === true)
  )
  ipcMain.handle('news:article', (_e, itemId: string, about?: ArticleAbout) =>
    panel(true, () =>
      readArticle(String(itemId), {
        title: typeof about?.title === 'string' ? about.title.trim().slice(0, 300) : undefined,
        source: typeof about?.source === 'string' ? about.source.trim().slice(0, 120) : undefined,
        at: typeof about?.at === 'number' && about.at > 0 ? about.at : undefined
      })
    )
  )
  ipcMain.handle('news:tldr', (_e, itemId: string) =>
    panel(true, () => summarizeArticle(String(itemId)))
  )
  ipcMain.handle('news:opened', (_e, itemId: string) => markStoryOpened(String(itemId)))
  ipcMain.handle('news:history', () => listReadArticles())
  ipcMain.handle('news:removeFromHistory', (_e, url: string) => deleteReadArticle(String(url)))
  ipcMain.handle('news:clearHistory', () => clearReadArticles())
  ipcMain.handle('weather:search', (_e, query: string) => searchPlaces(String(query)))

  ipcMain.handle('feed:list', () => listFeed())
  ipcMain.handle('feed:dismiss', (_e, id: string) => dismissFeedCard(id))
  ipcMain.handle('feed:dismissAll', () => dismissAllFeedCards())
  ipcMain.handle('feed:mute', (_e, id: string, subject?: string) => {
    // One line, as subjects are.
    const start = String(subject ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200)
    const origin = dismissFeedOrigin(String(id), start)
    const muted = getSettings().mutedOrigins
    if (origin && !muted.some((m) => muteId(m) === muteId(origin))) {
      updateSettings({ mutedOrigins: [...muted, origin] })
    }
    return settingsView()
  })
  ipcMain.handle('feed:rename', (_e, id: string, name: string) => {
    const origin = listFeed().find((c) => c.id === String(id) && c.source === 'gmail')?.origin
    // One line, of a length that fits the card.
    const to = String(name).replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!origin || !to || to === origin.name) return settingsView()
    const count = renameFeedOrigin(origin.key, to)
    record('sender.renamed', `Renamed the sender ${origin.name} to ${to}`, {
      key: origin.key,
      from: origin.name,
      to,
      cards: count
    })
    const settings = getSettings()
    updateSettings({
      senderNames: { ...settings.senderNames, [origin.key]: to },
      // The muted list shows the same name.
      mutedOrigins: settings.mutedOrigins.map((m) =>
        m.key === origin.key ? { ...m, name: to } : m
      )
    })
    feedChanged()
    return settingsView()
  })
  ipcMain.handle('feed:original', async (_e, id: string) => {
    const key = pendingFeed().find(
      (r) => r.card.id === String(id) && r.card.source === 'gmail'
    )?.key
    if (!key) throw new Error('This email is no longer in your updates.')
    // Text only: nothing from the email is ever drawn as a page. The window lays the text out.
    return clip(await readMessageDisplayText(key.slice('gmail:'.length)), 50_000)
  })
  ipcMain.handle('feed:setProject', (_e, id: string, projectId: string | null) => {
    const project = typeof projectId === 'string' ? projectOrThrow(projectId) : null
    if (setFeedCardProject(String(id), project?.id ?? null)) {
      record(
        'card.filed',
        project
          ? `Filed a card under the project "${project.title}"`
          : 'Took a card out of its project',
        { cardId: id, projectId: project?.id ?? null }
      )
      feedChanged()
    }
  })
  ipcMain.handle('feed:checkNow', () => checkNow())

  ipcMain.handle('attachments:download', (_e, cardId: string, attachmentId: string) =>
    downloadAttachment(String(cardId), String(attachmentId))
  )
  ipcMain.handle('attachments:reveal', (_e, path: string) => revealDownload(String(path)))
  ipcMain.handle(
    'attachments:saveToDrive',
    (_e, cardId: string, attachmentId: string, folderId: string) =>
      saveAttachmentToDrive(String(cardId), String(attachmentId), String(folderId))
  )
  ipcMain.handle(
    'attachments:saveToKnowledge',
    async (_e, cardId: string, attachmentId: string, projectId: string) => {
      const saved = await saveAttachmentToKnowledge(
        String(cardId),
        String(attachmentId),
        String(projectId)
      )
      projectsChanged()
      return saved
    }
  )
  ipcMain.handle(
    'attachments:saveToFiles',
    async (_e, cardId: string, attachmentId: string, folderPath: string) => {
      const saved = await saveAttachmentToFiles(String(cardId), String(attachmentId), folderPath)
      projectsChanged()
      return saved
    }
  )
  ipcMain.handle('automations:list', () => listAutomations())
  ipcMain.handle('automations:save', (_e, id: string | null, input: AutomationInput) =>
    storeAutomation(id, input)
  )
  ipcMain.handle('automations:remove', (_e, id: string) => removeAutomation(String(id)))
  ipcMain.handle('automations:runs', () => automationRuns())
  // The Files tab. It lists the projects' files too, so it is told of changes as projects are.
  ipcMain.handle('library:list', (_e, path: string) => listLibrary(path))
  ipcMain.handle('library:addFolder', (_e, name: string) => {
    const folder = newLibraryFolder(name)
    projectsChanged()
    return folder
  })
  ipcMain.handle('library:renameFolder', (_e, path: string, name: string) => {
    renameFolder(path, name)
    projectsChanged()
  })
  ipcMain.handle('library:removeFolder', async (_e, path: string) => {
    await deleteFolder(path)
    projectsChanged()
  })
  ipcMain.handle('library:addFiles', async (e, folderPath: string, paths?: string[]) => {
    let sources = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && p) : null
    if (!sources) {
      const win = BrowserWindow.fromWebContents(e.sender)
      const options: Electron.OpenDialogOptions = {
        title: 'Add files',
        buttonLabel: 'Add',
        properties: ['openFile', 'multiSelections']
      }
      const picked = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      sources = picked.canceled ? [] : picked.filePaths
    }
    const result = await addToLibrary(folderPath, sources)
    if (result.added) projectsChanged()
    return result
  })
  ipcMain.handle('library:open', async (_e, kind: string, id: string) => {
    const problem = await shell.openPath(libraryPath(kind, id))
    if (problem) throw new Error(problem)
  })
  ipcMain.handle('library:remove', async (_e, kind: string, id: string) => {
    await removeFromLibrary(kind, id)
    projectsChanged()
  })
  ipcMain.handle('drive:folders', (_e, parentId?: string) =>
    listFolders(typeof parentId === 'string' ? parentId : undefined)
  )
  ipcMain.handle('drive:createFolder', (_e, name: string, parentId?: string) =>
    createFolder(String(name), typeof parentId === 'string' ? parentId : undefined)
  )

  ipcMain.handle('todos:list', () => listTodos())
  ipcMain.handle('todos:add', (_e, todo: NewTodo) => {
    addTodo({
      title: String(todo.title),
      origin: todo.origin ? String(todo.origin) : undefined,
      url: todo.url && /^https?:\/\//.test(todo.url) ? todo.url : undefined,
      listId: typeof todo.listId === 'string' ? todo.listId : undefined,
      projectId: typeof todo.projectId === 'string' ? todo.projectId : undefined
    })
    todosChanged()
  })
  ipcMain.handle('todos:lists', () => listTodoLists())
  ipcMain.handle('todos:createList', (_e, projectId: string, name: string) => {
    const list = addTodoList(String(projectId), String(name))
    todosChanged()
    return list
  })
  ipcMain.handle('todos:renameList', (_e, id: string, name: string) => {
    renameTodoList(String(id), String(name))
    todosChanged()
  })
  ipcMain.handle('todos:removeList', (_e, id: string) => {
    removeTodoList(String(id))
    todosChanged()
  })
  ipcMain.handle('todos:setDone', (_e, id: string, done: boolean) => {
    setTodoDone(id, Boolean(done))
    todosChanged()
  })
  ipcMain.handle('todos:remove', (_e, id: string) => {
    removeTodo(id)
    todosChanged()
  })

  const optional = (value: unknown): string | undefined =>
    typeof value === 'string' && value ? value : undefined
  ipcMain.handle('bookmarks:list', () => listBookmarks())
  ipcMain.handle('bookmarks:add', (_e, input: NewBookmark) => {
    const saved = addBookmark({
      title: String(input.title ?? ''),
      url: String(input.url ?? ''),
      parentId: optional(input.parentId),
      source: optional(input.source),
      story: Boolean(input.story)
    })
    bookmarksChanged()
    return saved
  })
  ipcMain.handle('bookmarks:addFolder', (_e, name: string, parentId?: string) => {
    const folder = addBookmarkFolder(String(name), optional(parentId))
    bookmarksChanged()
    return folder
  })
  ipcMain.handle(
    'bookmarks:update',
    (_e, id: string, change: { title?: unknown; url?: unknown; parentId?: unknown }) => {
      updateBookmark(String(id), {
        title: typeof change?.title === 'string' ? change.title : undefined,
        url: typeof change?.url === 'string' ? change.url : undefined,
        parentId:
          change?.parentId === null
            ? null
            : typeof change?.parentId === 'string'
              ? change.parentId
              : undefined
      })
      bookmarksChanged()
    }
  )
  ipcMain.handle('bookmarks:remove', (_e, id: string) => {
    removeBookmark(String(id))
    bookmarksChanged()
  })
  ipcMain.handle('bookmarks:removeUrl', (_e, url: string) => {
    removeBookmarkUrl(String(url))
    bookmarksChanged()
  })
  ipcMain.handle('bookmarks:chromeProfiles', () => chromeProfiles())
  ipcMain.handle('bookmarks:importChrome', (_e, profileId: string) =>
    importChrome(String(profileId))
  )

  ipcMain.handle('extension:status', () => extensionStatus())
  ipcMain.handle('extension:newCode', () => newExtensionCode())
  ipcMain.handle('extension:turnOff', () => turnOffExtension())

  ipcMain.handle('reminders:list', () => listReminders())
  ipcMain.handle('reminders:remove', (_e, id: string) => {
    removeReminder(String(id))
    remindersChanged()
  })
  ipcMain.handle('reminders:reschedule', (_e, id: string, dueAt: number) => {
    if (typeof dueAt !== 'number' || !Number.isFinite(dueAt)) {
      throw new Error('That is not a valid date and time.')
    }
    // A time already gone would make it go off straight away.
    if (dueAt <= Date.now()) throw new Error('Pick a time that has not passed yet.')
    const moved = rescheduleReminder(String(id), Math.round(dueAt))
    if (!moved) throw new Error('This reminder has already gone off or been cancelled.')
    remindersChanged()
    return moved
  })

  ipcMain.handle('shopping:list', () => listShoppingLists())
  ipcMain.handle('shopping:createList', (_e, name: string, projectId: string) => {
    const list = createShoppingList({ name: String(name), projectId: String(projectId) })
    shoppingChanged()
    return list
  })
  ipcMain.handle('shopping:removeList', (_e, id: string) => {
    removeShoppingList(String(id))
    shoppingChanged()
  })
  ipcMain.handle('shopping:setProject', (_e, id: string, projectId: string) => {
    setShoppingListProject(String(id), String(projectId))
    shoppingChanged()
  })
  ipcMain.handle('shopping:setCompleted', (_e, id: string, completed: boolean) => {
    setShoppingListCompleted(String(id), Boolean(completed))
    shoppingChanged()
  })
  ipcMain.handle('shopping:addItem', (_e, listId: string, name: string) => {
    addShoppingItems(String(listId), [{ name: String(name) }])
    shoppingChanged()
  })
  ipcMain.handle(
    'shopping:updateItem',
    (
      _e,
      id: string,
      patch: { name?: string; quantity?: string | null; done?: boolean; price?: number | null }
    ) => {
      updateShoppingItem(String(id), {
        ...(typeof patch?.name === 'string' ? { name: patch.name } : {}),
        ...(patch?.quantity === null || typeof patch?.quantity === 'string'
          ? { quantity: patch.quantity }
          : {}),
        ...(typeof patch?.done === 'boolean' ? { done: patch.done } : {}),
        ...(patch?.price === null || typeof patch?.price === 'number' ? { price: patch.price } : {})
      })
      shoppingChanged()
    }
  )
  ipcMain.handle('shopping:removeItem', (_e, id: string) => {
    removeShoppingItem(String(id))
    shoppingChanged()
  })

  // Cards found to belong to no project are worth another look once the projects change.
  const refile = (): void => {
    reconsiderCards()
    void actor
      .run('app', fileCards)
      .then((changed) => changed && feedChanged())
      .catch((err) => console.error('Could not file update cards under projects:', err))
  }
  onProjectsEdited(refile)
  ipcMain.handle('projects:list', () => projectViews())
  ipcMain.handle('projects:create', (_e, input: ProjectInput) => {
    const project = createProject(input)
    projectsChanged()
    todosChanged() // it starts with a To Do list
    refile()
    return project
  })
  ipcMain.handle('projects:update', (_e, id: string, input: ProjectInput) => {
    const project = updateProject(String(id), input)
    projectsChanged()
    shoppingChanged()
    refile()
    return project
  })
  ipcMain.handle('projects:remove', async (_e, id: string) => {
    for (const c of listConversations()) if (c.projectId === id) stopTurn(c.id)
    if (removeProject(String(id))) {
      await forgetKnowledge(String(id))
      await sweepAttachments()
    }
    projectsChanged()
    todosChanged()
    shoppingChanged()
    feedChanged()
  })
  ipcMain.handle('projects:board', (_e, id: string) => board(projectOrThrow(id)))
  // Each change to a board tells the window, which reads the board again.
  const onBoard = (channel: string, change: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (_e, ...args: unknown[]) => {
      try {
        change(...args)
      } finally {
        projectsChanged()
        // A deleted ticket's files go with it.
        if (/remove/.test(channel)) void sweepAttachments()
      }
    })
  }
  onBoard('projects:addList', (id, name) => newList(projectOrThrow(String(id)), name))
  onBoard('projects:renameList', renameList)
  onBoard('projects:removeList', removeList)
  onBoard('projects:moveList', moveList)
  onBoard('projects:addTicket', newTicket)
  onBoard('projects:updateTicket', (id, patch) =>
    changeTicket(id, patch as { title?: unknown; description?: unknown } | undefined)
  )
  onBoard('projects:moveTicket', placeTicket)
  onBoard('projects:removeTicket', deleteTicket)
  ipcMain.handle('projects:attachFiles', async (e, ticketId: string, paths?: string[]) => {
    let sources = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && p) : null
    if (!sources) {
      const win = BrowserWindow.fromWebContents(e.sender)
      const options: Electron.OpenDialogOptions = {
        title: 'Attach files to the ticket',
        buttonLabel: 'Attach',
        properties: ['openFile', 'multiSelections']
      }
      const picked = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      sources = picked.canceled ? [] : picked.filePaths
    }
    const result = await attachFiles(ticketId, sources)
    if (result.added) projectsChanged()
    return result
  })
  ipcMain.handle('projects:attachData', async (_e, ticketId: string, name: string, data) => {
    const result = await attachData(ticketId, name, data)
    if (result.added) projectsChanged()
    return result
  })
  ipcMain.handle('projects:removeAttachment', async (_e, fileId: string) => {
    if (await removeAttachment(fileId)) projectsChanged()
  })
  ipcMain.handle('projects:openAttachment', async (_e, fileId: string) => {
    const problem = await shell.openPath(attachmentPath(fileId))
    if (problem) throw new Error(problem)
  })
  ipcMain.handle('projects:repo', (_e, id: string) => {
    const project = projectOrThrow(id)
    return panel(githubStatus().connected, () => {
      if (!project.github) throw new Error('No repository is set for this project.')
      return repoOverview(project.github)
    })
  })
  ipcMain.handle('projects:testServer', async (_e, id: string, env: ProjectEnv) => {
    const server = projectOrThrow(id)[env === 'production' ? 'production' : 'staging']
    if (!server) return { ok: false, message: 'Save the server first.' }
    try {
      const account = await testServer(server)
      return { ok: true, message: `Signed in to ${serverName(server)} as ${account}.` }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('projects:files', (_e, id: string) => knowledgeFiles(projectOrThrow(id).id))
  ipcMain.handle('projects:addFiles', async (e, id: string, paths?: string[]) => {
    const project = projectOrThrow(id)
    let sources = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && p) : null
    if (!sources) {
      const win = BrowserWindow.fromWebContents(e.sender)
      const options: Electron.OpenDialogOptions = {
        title: `Add files to the knowledge base of ${project.title}`,
        buttonLabel: 'Add',
        properties: ['openFile', 'multiSelections']
      }
      const picked = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      sources = picked.canceled ? [] : picked.filePaths
    }
    const result = await addKnowledge(project, sources)
    if (result.added) projectsChanged()
    return result
  })
  ipcMain.handle('projects:removeFile', async (_e, fileId: string) => {
    await removeKnowledge(String(fileId))
    projectsChanged()
  })
  ipcMain.handle('projects:openFile', async (_e, fileId: string) => {
    const problem = await shell.openPath(knowledgePath(String(fileId)))
    if (problem) throw new Error(problem)
  })
  ipcMain.handle('projects:chooseFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const options: Electron.OpenDialogOptions = {
      title: "Choose the project's repository",
      buttonLabel: 'Choose',
      properties: ['openDirectory']
    }
    const picked = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return picked.canceled ? null : (picked.filePaths[0] ?? null)
  })

  // The file manager. Every path is checked against what the user shared (files/access.ts).
  const pick = async (
    e: Electron.IpcMainInvokeEvent,
    options: Electron.OpenDialogOptions
  ): Promise<string[]> => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const picked = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return picked.canceled ? [] : picked.filePaths
  }
  /** Runs something that changes the files or what is known about them, then tells the window. */
  const changing = async <T>(work: () => T | Promise<T>): Promise<T> => {
    try {
      return await work()
    } finally {
      filesChanged()
    }
  }
  const ids = (value: unknown): string[] =>
    (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === 'string')
  ipcMain.handle('files:grants', () => grantsView())
  ipcMain.handle('files:addGrant', async (e) => {
    const paths = await pick(e, {
      title: 'Share files or folders with FireAI',
      message:
        'What you pick can be read by My Computer and the assistant. You decide what else is allowed.',
      buttonLabel: 'Share',
      properties: ['openDirectory', 'openFile', 'multiSelections']
    })
    return changing(async () => {
      await addGrants(paths)
      return grantsView()
    })
  })
  ipcMain.handle('files:setAccess', (_e, path: string, permissions: unknown) =>
    changing(async () => {
      await setAccess(String(path), permissions)
      return grantsView()
    })
  )
  ipcMain.handle('files:removeGrant', (_e, id: string) =>
    changing(() => {
      removeFileGrant(String(id))
      return grantsView()
    })
  )
  ipcMain.handle('files:list', (_e, path: string) => listFolder(String(path)))
  ipcMain.handle('files:read', (_e, path: string) => readFileView(String(path)))
  ipcMain.handle('files:write', (_e, path: string, text: string, modifiedAt?: number) =>
    changing(async () =>
      readFileView(
        await writeText(
          String(path),
          String(text ?? ''),
          typeof modifiedAt === 'number' ? modifiedAt : undefined
        )
      )
    )
  )
  ipcMain.handle('files:create', (_e, folder: string, name: string, kind: string) =>
    changing(() => createEntry(String(folder), String(name), kind === 'folder' ? 'folder' : 'file'))
  )
  ipcMain.handle('files:chooseFolder', async (e, start?: string) => {
    const [folder] = await pick(e, {
      title: 'Choose a folder',
      buttonLabel: 'Choose',
      ...(typeof start === 'string' && start ? { defaultPath: start } : {}),
      properties: ['openDirectory', 'createDirectory']
    })
    return folder ?? null
  })
  ipcMain.handle('files:stage', (_e, ops: NewFileOp[]) =>
    changing(() =>
      stage(
        (Array.isArray(ops) ? ops : []).map((o) => ({
          kind: o?.kind,
          source: String(o?.source ?? ''),
          ...(typeof o?.dest === 'string' ? { dest: o.dest } : {})
        })),
        { origin: 'user' }
      )
    )
  )
  ipcMain.handle('files:staged', () => listFileOps())
  ipcMain.handle('files:apply', (_e, wanted: string[]) => changing(() => applyOps(ids(wanted))))
  ipcMain.handle('files:discard', (_e, wanted: string[]) =>
    changing(() => void discardOps(ids(wanted)))
  )
  ipcMain.handle('files:scripts', () => listFileScripts())
  ipcMain.handle('files:saveScript', (_e, input: unknown) => changing(() => saveScript(input)))
  ipcMain.handle('files:removeScript', (_e, id: string) =>
    changing(() => void removeFileScript(String(id)))
  )
  ipcMain.handle('files:runScript', (_e, id: string) => changing(() => runScript(String(id))))
  ipcMain.handle('files:trash', (_e, path: string) => changing(() => trashNow(String(path))))
  // Opening hands the file to another program, so it needs the same leave as reading it here.
  const readable = async (path: string): Promise<string> => {
    const full = await follow(String(path))
    allow(full, 'read')
    return full
  }
  ipcMain.handle('files:open', async (_e, path: string) => {
    await openFile(await readable(path))
  })
  ipcMain.handle('files:chooseApp', async (e) => {
    const [chosen] = await pick(e, {
      title: 'Choose an app',
      buttonLabel: 'Choose',
      defaultPath: '/Applications',
      filters: [{ name: 'Apps', extensions: ['app'] }],
      properties: ['openFile']
    })
    return chosen ?? null
  })
  ipcMain.handle('files:setOpener', async (_e, types: unknown, chosen: unknown) => {
    await setOpener(types, chosen)
    return settingsView()
  })
  ipcMain.handle('files:reveal', async (_e, path: string) =>
    shell.showItemInFolder(await readable(path))
  )

  ipcMain.handle('radio:state', () => radioState())
  ipcMain.handle('radio:search', (_e, query: RadioQuery) => searchStations(query))
  ipcMain.handle('radio:countries', () => radioCountries())
  ipcMain.handle('radio:play', (_e, station: unknown, queue?: unknown) =>
    playStation(station, queue)
  )
  ipcMain.handle('radio:setPlaying', (_e, playing: unknown) => setRadioPlaying(playing))
  ipcMain.handle('radio:toggleFavourite', (_e, station: unknown) => toggleFavourite(station))
  ipcMain.handle('radio:addStation', (_e, details: unknown) => addStation(details))
  ipcMain.handle('radio:editStation', (_e, id: unknown, details: unknown) =>
    editStation(id, details)
  )
  ipcMain.handle('radio:removeStation', (_e, id: unknown) => removeStation(id))
  ipcMain.handle('radio:checkStream', (_e, url: unknown) => checkStream(url))
  ipcMain.handle('radio:addLibrary', (_e, details: unknown) => addLibrary(details))
  ipcMain.handle('radio:editLibrary', (_e, id: unknown, details: unknown) =>
    editLibrary(id, details)
  )
  ipcMain.handle('radio:refreshLibrary', (_e, id: unknown) => refreshLibrary(id))
  ipcMain.handle('radio:refreshLibraries', () => refreshLibraries())
  ipcMain.handle('radio:removeLibrary', (_e, id: unknown) => removeLibrary(id))
  ipcMain.handle('radio:update', (_e, patch: unknown) => updateRadio(patch))
  ipcMain.handle('radio:sleep', (_e, minutes: unknown) => sleepRadio(minutes))
  ipcMain.handle('radio:clearRecent', () => clearRecent())
  ipcMain.handle('radio:setMode', (_e, mode: unknown) => setRadioMode(mode))

  ipcMain.handle('podcasts:state', () => podcastState())
  ipcMain.handle('podcasts:search', (_e, term: unknown) => searchPodcasts(term))
  ipcMain.handle('podcasts:follow', (_e, show: unknown) => followPodcast(show))
  ipcMain.handle('podcasts:unfollow', (_e, id: unknown) => unfollowPodcast(id))
  ipcMain.handle('podcasts:episodes', (_e, id: unknown) => podcastEpisodes(id))
  ipcMain.handle('podcasts:refresh', (_e, id: unknown) => refreshPodcast(id))
  ipcMain.handle('podcasts:progress', (_e, id: unknown, position: unknown, duration: unknown) =>
    saveProgress(id, position, duration)
  )
  ipcMain.handle('podcasts:setPlayed', (_e, ids: unknown, played: unknown) =>
    setPlayed(ids, played)
  )
  ipcMain.handle('podcasts:playedAll', (_e, showId: unknown) => playedAll(showId))
  ipcMain.handle('podcasts:download', (_e, id: unknown) => downloadEpisode(id))
  ipcMain.handle('podcasts:removeDownload', (_e, id: unknown) => removeDownload(id))

  // What the window is showing, for the record of how the app is used. A window that closes
  // is showing nothing.
  const watched = new WeakSet<Electron.WebContents>()
  ipcMain.handle('activity:viewing', (e, view: unknown) => {
    if (!watched.has(e.sender)) {
      watched.add(e.sender)
      e.sender.once('destroyed', () => viewing(null))
    }
    viewing(view)
  })

  ipcMain.handle('activity:years', () => activityYears())

  ipcMain.handle('openExternal', (_e, url: string) => {
    if (/^https?:\/\//.test(url)) return shell.openExternal(url)
    return undefined
  })
}
