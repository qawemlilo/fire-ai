import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '../shared/types'

// The renderer's only door into the main process. Each entry maps to one handler in main/ipc.ts.

const call =
  (channel: string) =>
  (...args: unknown[]): Promise<never> =>
    ipcRenderer.invoke(channel, ...args) as Promise<never>

function listen<T>(channel: string) {
  return (cb: (payload: T) => void): (() => void) => {
    const handler = (_e: unknown, payload: T): void => cb(payload)
    ipcRenderer.on(channel, handler)
    return () => ipcRenderer.removeListener(channel, handler)
  }
}

const api: Api = {
  settings: {
    get: call('settings:get'),
    update: call('settings:update'),
    setSecret: call('settings:setSecret'),
    listModels: call('settings:listModels'),
    onChanged: listen('settings:changed')
  },
  wallpapers: {
    list: call('wallpapers:list'),
    install: call('wallpapers:install'),
    add: call('wallpapers:add'),
    remove: call('wallpapers:remove')
  },
  accounts: {
    status: call('accounts:status'),
    connectGoogle: call('accounts:connectGoogle'),
    connectGithub: call('accounts:connectGithub'),
    disconnect: call('accounts:disconnect'),
    onDeviceCode: listen('accounts:device-code'),
    onChanged: listen('accounts:changed')
  },
  chat: {
    list: call('chat:list'),
    load: call('chat:load'),
    create: call('chat:create'),
    remove: call('chat:remove'),
    removeAll: call('chat:removeAll'),
    send: call('chat:send'),
    pickFiles: call('chat:pickFiles'),
    droppedPath: (file: unknown): string => {
      try {
        return webUtils.getPathForFile(file as File)
      } catch {
        return ''
      }
    },
    stop: call('chat:stop'),
    resolveApproval: call('chat:resolveApproval'),
    onEvent: listen('chat:event')
  },
  panels: {
    calendar: call('panels:calendar'),
    weather: call('panels:weather'),
    news: call('panels:news')
  },
  news: {
    detect: call('news:detect'),
    findSource: call('news:findSource'),
    publishers: call('news:publishers'),
    vote: call('news:vote'),
    resetVotes: call('news:resetVotes'),
    thumbnail: call('news:thumbnail'),
    article: call('news:article'),
    tldr: call('news:tldr'),
    opened: call('news:opened'),
    history: call('news:history'),
    removeFromHistory: call('news:removeFromHistory'),
    clearHistory: call('news:clearHistory')
  },
  weather: {
    search: call('weather:search')
  },
  feed: {
    list: call('feed:list'),
    dismiss: call('feed:dismiss'),
    dismissAll: call('feed:dismissAll'),
    mute: call('feed:mute'),
    rename: call('feed:rename'),
    original: call('feed:original'),
    setProject: call('feed:setProject'),
    checkNow: call('feed:checkNow'),
    onChanged: listen('feed:changed'),
    onShow: listen('feed:show')
  },
  attachments: {
    download: call('attachments:download'),
    reveal: call('attachments:reveal'),
    saveToDrive: call('attachments:saveToDrive'),
    saveToKnowledge: call('attachments:saveToKnowledge'),
    saveToFiles: call('attachments:saveToFiles')
  },
  automations: {
    list: call('automations:list'),
    save: call('automations:save'),
    remove: call('automations:remove'),
    runs: call('automations:runs')
  },
  library: {
    list: call('library:list'),
    addFolder: call('library:addFolder'),
    renameFolder: call('library:renameFolder'),
    removeFolder: call('library:removeFolder'),
    addFiles: call('library:addFiles'),
    open: call('library:open'),
    remove: call('library:remove')
  },
  drive: {
    folders: call('drive:folders'),
    createFolder: call('drive:createFolder')
  },
  reminders: {
    list: call('reminders:list'),
    remove: call('reminders:remove'),
    reschedule: call('reminders:reschedule'),
    onChanged: listen('reminders:changed')
  },
  shopping: {
    list: call('shopping:list'),
    createList: call('shopping:createList'),
    removeList: call('shopping:removeList'),
    setProject: call('shopping:setProject'),
    setCompleted: call('shopping:setCompleted'),
    addItem: call('shopping:addItem'),
    updateItem: call('shopping:updateItem'),
    removeItem: call('shopping:removeItem'),
    onChanged: listen('shopping:changed')
  },
  todos: {
    list: call('todos:list'),
    lists: call('todos:lists'),
    createList: call('todos:createList'),
    renameList: call('todos:renameList'),
    removeList: call('todos:removeList'),
    add: call('todos:add'),
    setDone: call('todos:setDone'),
    remove: call('todos:remove'),
    onChanged: listen('todos:changed')
  },
  bookmarks: {
    list: call('bookmarks:list'),
    add: call('bookmarks:add'),
    addFolder: call('bookmarks:addFolder'),
    update: call('bookmarks:update'),
    remove: call('bookmarks:remove'),
    removeUrl: call('bookmarks:removeUrl'),
    chromeProfiles: call('bookmarks:chromeProfiles'),
    importChrome: call('bookmarks:importChrome'),
    onChanged: listen('bookmarks:changed')
  },
  extension: {
    status: call('extension:status'),
    newCode: call('extension:newCode'),
    turnOff: call('extension:turnOff')
  },
  projects: {
    list: call('projects:list'),
    create: call('projects:create'),
    update: call('projects:update'),
    remove: call('projects:remove'),
    board: call('projects:board'),
    addList: call('projects:addList'),
    renameList: call('projects:renameList'),
    removeList: call('projects:removeList'),
    moveList: call('projects:moveList'),
    addTicket: call('projects:addTicket'),
    updateTicket: call('projects:updateTicket'),
    moveTicket: call('projects:moveTicket'),
    removeTicket: call('projects:removeTicket'),
    attachFiles: call('projects:attachFiles'),
    attachData: call('projects:attachData'),
    removeAttachment: call('projects:removeAttachment'),
    openAttachment: call('projects:openAttachment'),
    repo: call('projects:repo'),
    testServer: call('projects:testServer'),
    files: call('projects:files'),
    addFiles: call('projects:addFiles'),
    removeFile: call('projects:removeFile'),
    openFile: call('projects:openFile'),
    chooseFolder: call('projects:chooseFolder'),
    onChanged: listen('projects:changed')
  },
  files: {
    grants: call('files:grants'),
    addGrant: call('files:addGrant'),
    setAccess: call('files:setAccess'),
    removeGrant: call('files:removeGrant'),
    list: call('files:list'),
    read: call('files:read'),
    write: call('files:write'),
    create: call('files:create'),
    chooseFolder: call('files:chooseFolder'),
    stage: call('files:stage'),
    staged: call('files:staged'),
    apply: call('files:apply'),
    discard: call('files:discard'),
    scripts: call('files:scripts'),
    saveScript: call('files:saveScript'),
    removeScript: call('files:removeScript'),
    runScript: call('files:runScript'),
    trash: call('files:trash'),
    open: call('files:open'),
    chooseApp: call('files:chooseApp'),
    setOpener: call('files:setOpener'),
    reveal: call('files:reveal'),
    onChanged: listen('files:changed')
  },
  radio: {
    state: call('radio:state'),
    search: call('radio:search'),
    countries: call('radio:countries'),
    play: call('radio:play'),
    setPlaying: call('radio:setPlaying'),
    toggleFavourite: call('radio:toggleFavourite'),
    addStation: call('radio:addStation'),
    editStation: call('radio:editStation'),
    removeStation: call('radio:removeStation'),
    checkStream: call('radio:checkStream'),
    addLibrary: call('radio:addLibrary'),
    editLibrary: call('radio:editLibrary'),
    refreshLibrary: call('radio:refreshLibrary'),
    refreshLibraries: call('radio:refreshLibraries'),
    removeLibrary: call('radio:removeLibrary'),
    update: call('radio:update'),
    sleep: call('radio:sleep'),
    clearRecent: call('radio:clearRecent'),
    setMode: call('radio:setMode'),
    onChanged: listen('radio:changed')
  },
  podcasts: {
    state: call('podcasts:state'),
    search: call('podcasts:search'),
    follow: call('podcasts:follow'),
    unfollow: call('podcasts:unfollow'),
    episodes: call('podcasts:episodes'),
    refresh: call('podcasts:refresh'),
    progress: call('podcasts:progress'),
    setPlayed: call('podcasts:setPlayed'),
    playedAll: call('podcasts:playedAll'),
    download: call('podcasts:download'),
    removeDownload: call('podcasts:removeDownload'),
    onChanged: listen('podcasts:changed')
  },
  activity: { viewing: call('activity:viewing'), years: call('activity:years') },
  openExternal: call('openExternal'),
  onNavigate: listen('app:navigate')
}

contextBridge.exposeInMainWorld('api', api)
