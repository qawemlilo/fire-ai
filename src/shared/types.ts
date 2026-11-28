// Types shared by the main process, the preload bridge and the renderer.

import type { ExtensionStatus } from './extension'
import type { LandingLayout } from './landing'
import type { Theme } from './themes'

export type ProviderId = 'anthropic' | 'openai' | 'google' | 'deepseek' | 'ollama'
export type ThemeChoice = 'system' | 'light' | 'dark'

export interface Settings {
  /** Light or dark for the original theme. Every other theme is one or the other by itself. */
  theme: ThemeChoice
  /** The colour theme in use: `fireai` (the original), a built-in theme or a custom one. */
  themeId: string
  /** Themes the user made. */
  customThemes: Theme[]
  /** File name of the installed picture behind the window, or empty for the theme's own background. */
  wallpaper: string
  /** How much the theme's colour is laid over the wallpaper to keep text readable, 0 to 80 percent. */
  wallpaperDim: number
  /** Whether the app opens on the landing screen: the clock, headlines, calendar and weather. */
  landingOnLaunch: boolean
  /** Minutes without a click or a key before the landing screen comes back. 0 means never. */
  landingIdleMinutes: number
  /** Where each tile of the landing screen is and how big, as the user arranged them. */
  landingLayout: LandingLayout
  provider: ProviderId
  models: Record<ProviderId, string>
  ollamaBaseUrl: string
  googleClientId: string
  githubClientId: string
  /** Minutes between background checks for new mail, GitHub activity and events. 0 turns them off. */
  checkMinutes: number
  /** Whether new emails get a one-sentence AI summary on their card. */
  aiSummaries: boolean
  /** Whether newsletters and other mail sent to subscriber lists get no update cards. */
  skipNewsletters: boolean
  /**
   * The user's own rules for sorting new email, the newest first, which is the order they win
   * in. Changed by the assistant's mail_rules tool only.
   */
  mailRules: MailRule[]
  /** Years of the activity record the assistant may not read (Settings > Activity). */
  activityHiddenYears: number[]
  /**
   * Whether the assistant starts on new emails it can help with before being asked.
   * Needs `aiSummaries`, which is where emails are read and sorted.
   */
  proactive: boolean
  /** Places shown on the weather card, in order. */
  weatherLocations: WeatherLocation[]
  weatherUnit: 'celsius' | 'fahrenheit'
  /** Cities shown on the world clock card, in order. */
  clockCities: ClockCity[]
  /** News feeds the user added to the headlines card, in order. */
  newsFeeds: NewsFeed[]
  /** Whether the "For you" feed works out the user's places and interests by itself. */
  newsAuto: boolean
  /** Publishers whose stories are left out of the headlines, as the stories name them. */
  newsHidden: string[]
  /** Thumbs up and down on stories, which decide how much the headlines show of each publisher. */
  newsVotes: NewsVotes
  /** What was last worked out, and when. Written by the main process only. */
  newsDetected?: { at: number; feeds: NewsFeed[] }
  /**
   * Senders, repositories and recurring events the user wants no more update cards from, and
   * senders muted only for subjects that start a certain way.
   */
  mutedOrigins: MutedOrigin[]
  /**
   * Names the user gave email senders, by origin key (gmail:<address>). Cards from a sender
   * listed here show this name instead of the one in the email's From line.
   */
  senderNames: Record<string, string>
  /**
   * The app that opens each kind of file from My Computer: a file ending in lower case with
   * no dot (`pdf`) to the full path of an app. An ending not listed opens as macOS would.
   */
  fileOpeners: Record<string, string>
  /**
   * The Chrome profiles whose bookmarks the app follows, by folder name (`Default`,
   * `Profile 1`): what is added, renamed, moved or removed in one is carried over to the
   * bookmarks here.
   */
  chromeFollow: string[]
}

/** Where update cards come from: one email sender, one repository or one recurring event. */
export interface CardOrigin {
  /** e.g. gmail:anna@example.com, github:org/repo, calendar:<recurring event id>. */
  key: string
  /** As shown to the user: the sender's name, the repository, the event's title. */
  name: string
}

export interface MutedOrigin extends CardOrigin {
  source: FeedCard['source']
  /**
   * For an email sender: mute only emails whose subject starts with this, whatever the case.
   * Without it, everything from the origin is muted.
   */
  subject?: string
}

/** Tells muted entries apart: one sender can have several, each for a different subject. */
export const muteId = (m: MutedOrigin): string =>
  m.subject ? `${m.key}\n${m.subject.toLowerCase()}` : m.key

/** Whether a subject, or the title of an email card, starts with the given text. */
export const subjectStartsWith = (subject: string, start: string): boolean =>
  subject.trim().toLowerCase().startsWith(start.trim().toLowerCase())

/** Votes for one publisher. The counts fade over time, so they need not be whole numbers. */
export interface PublisherVotes {
  /** The publisher as stories name it. */
  name: string
  up: number
  down: number
  /** When the counts were last brought up to date. */
  at: number
}

export interface NewsVotes {
  /** By publisher name in lower case. */
  publishers: Record<string, PublisherVotes>
  /** The vote on each recent story, by story id, so a vote can be shown, changed or taken back. */
  stories: Record<string, { vote: 1 | -1; at: number }>
}

/** News about one place or one subject, or everything from one publisher's own feed. */
export interface NewsFeed {
  id: string
  kind: 'location' | 'topic' | 'source'
  name: string
  /** For a source: the address of its RSS or Atom feed. */
  url?: string
}

export interface NewsItem {
  id: string
  title: string
  /** The publisher. */
  source?: string
  /** The feed's own sentence or two about the story. */
  summary?: string
  url: string
  at: number
  /** On the mixed "For you" feed, the feed the story came from. */
  feed?: string
}

/** A run of text in a story, with the little formatting that survives extraction. */
export interface ArticleSpan {
  text: string
  bold?: boolean
  italic?: boolean
  /** An http or https link. */
  href?: string
}

/** One piece of a story's body. The window draws these itself; no HTML from the page reaches it. */
export type ArticleBlock =
  | { kind: 'paragraph' | 'heading' | 'quote'; spans: ArticleSpan[] }
  | { kind: 'list'; ordered: boolean; items: ArticleSpan[][] }

/** A story's readable content, extracted from its page. */
export interface Article {
  title: string
  byline?: string
  /** The publisher, as the page names itself. */
  site?: string
  /** The page's lead picture as a data URL. */
  image?: string
  blocks: ArticleBlock[]
  /** Rough reading time. */
  minutes: number
  /** The story in a few short points, once the AI model has been asked for them. */
  tldr?: string[]
}

/** What the window knows about a story it asks to read, kept with the saved copy. */
export interface ArticleAbout {
  title?: string
  /** The publisher. */
  source?: string
  /** When the story was published. */
  at?: number
}

/** A story that has been opened in the reader and is kept on this computer. */
export interface ReadArticle {
  /** The story's address, which is also its id in the reader. */
  url: string
  title: string
  source?: string
  /** When the story was published, if known. */
  at?: number
  /** When it was last opened. */
  openedAt: number
  /** Rough reading time. */
  minutes: number
}

export interface NewsPanel {
  items: NewsItem[]
  /** On the "For you" feed: the places and interests it was built from. */
  detected?: NewsFeed[]
}

export interface WeatherLocation {
  id: string
  name: string
  /** State or province and country, to tell places with the same name apart. */
  region?: string
  latitude: number
  longitude: number
  /** IANA time zone, as the place search reports it. Not kept with saved weather locations. */
  timezone?: string
}

/** A city on the world clock card. */
export interface ClockCity {
  id: string
  name: string
  /** State or province and country, to tell places with the same name apart. */
  region?: string
  /** IANA time zone, e.g. Africa/Johannesburg. */
  timezone: string
}

export interface WeatherHour {
  at: number
  temperature: number
  /** WMO weather code. */
  code: number
  isDay: boolean
  /** Percent. */
  rainChance?: number
}

/** One day of the week ahead. */
export interface WeatherDay {
  /** Start of the day in the place's own time zone. */
  at: number
  /** WMO weather code. */
  code: number
  high: number
  low: number
  /** Percent. */
  rainChance?: number
  /** Average over the day, percent. */
  cloudCover?: number
  /** The day's strongest wind; km/h for Celsius, mph for Fahrenheit. */
  wind: number
}

export interface WeatherReport {
  location: WeatherLocation
  /** The place's own time zone, so hours read in local time there. */
  timezone: string
  unit: 'celsius' | 'fahrenheit'
  temperature: number
  feelsLike: number
  code: number
  isDay: boolean
  /** km/h for Celsius, mph for Fahrenheit. */
  wind: number
  humidity: number
  high: number
  low: number
  rainChance?: number
  hours: WeatherHour[]
  /** Seven days, starting today. */
  days: WeatherDay[]
}

/** A saved location's weather, or why it could not be loaded. */
export type WeatherResult = WeatherReport | { location: WeatherLocation; error: string }

/** Names of values kept in the encrypted secret store. The renderer can set them but never read them. */
export type SecretKey =
  | 'apiKey.anthropic'
  | 'apiKey.openai'
  | 'apiKey.google'
  | 'apiKey.deepseek'
  | 'tavily'
  | 'google.clientSecret'
  | 'github.token'

/** How to reach one of a project's servers over SSH. Sign-in is by key only, never a password. */
export interface ProjectServer {
  /** Host name or IP address. */
  host: string
  /** 22 when left out. */
  port?: number
  /** Account on the server. Without one, SSH's own settings for the host decide. */
  user?: string
  /** A private key file on this Mac. Without one, SSH's own settings and agent decide. */
  keyPath?: string
  /** The folder the project lives in on the server; paths are taken from here. */
  path?: string
}

export type ProjectEnv = 'staging' | 'production'

/**
 * A part of a project that is switched on for it. Every project has a workspace (its board),
 * updates, chats and a knowledge base; these are the parts picked on top of them. `todos` is its
 * To Do lists, `shopping` its shopping lists, and `github` the software side: the repository,
 * the code on this Mac, the servers and the site addresses.
 */
export type ProjectFeature = 'todos' | 'github' | 'shopping'

/** The features there are, in the order the form and the tabs show them. */
export const PROJECT_FEATURES: ProjectFeature[] = ['todos', 'github', 'shopping']

/** Whether a feature is switched on for a project. */
export const hasFeature = (project: Pick<Project, 'features'>, feature: ProjectFeature): boolean =>
  project.features.includes(feature)

/**
 * A piece of work with its own board, updates, chats and knowledge base. Only the title is
 * required. The addresses, servers and repository belong to the `github` feature; a project
 * without it has none.
 */
export interface Project {
  id: string
  title: string
  /** The optional parts switched on for it. */
  features: ProjectFeature[]
  description: string
  productionUrl?: string
  stagingUrl?: string
  /** The assistant may read and change files here and run commands, each change confirmed. */
  staging?: ProjectServer
  /** The assistant may only list folders and read files here. */
  production?: ProjectServer
  /** The repository on GitHub, as owner/name. Uses the GitHub account connected in Settings. */
  github?: string
  /**
   * The folder of its git repository on this Mac, as a full path. The assistant may read and
   * search the code there and look at its history, and write files, each one confirmed.
   */
  localRepo?: string
  createdAt: number
}

/** A project as the window gets it. */
export interface ProjectView extends Project {
  /** How many files its knowledge base holds. */
  files: number
  /** How many tickets are on its board. */
  tickets: number
}

/** A file in a project's knowledge base: a copy the app keeps, with its text read out. */
export interface KnowledgeFile {
  id: string
  projectId: string
  name: string
  bytes: number
  addedAt: number
  /** How many characters of text the assistant can read in it; 0 when none could be read out. */
  chars: number
  /** The email it was saved from, for one that came off an email card. */
  email?: EmailSource
}

/** The email a kept file was saved from, as the email was when the file was saved. */
export interface EmailSource {
  subject: string
  /** Who sent it. */
  from?: string
  /** When the email arrived. */
  at: number
  /** The email in Gmail. */
  url?: string
}

/**
 * The Files tab shows every file the app keeps itself, as folders two levels deep. `path` says
 * where a folder is: `projects` (one folder inside for each project), `projects/<id>` (that
 * project's knowledge base and the files on its tickets) or `folders/<id>` (a folder of the
 * user's own, such as Invoices). The top level is the empty path.
 */
export interface LibraryFolder {
  path: string
  name: string
  kind: 'projects' | 'project' | 'folder'
  /** How many files are in it, counting those in the folders inside. */
  files: number
}

/** A file the app keeps, as the Files tab lists it. */
export interface LibraryFile {
  id: string
  /** Where it is kept: a project's knowledge base, a ticket, or one of the user's folders. */
  kind: 'knowledge' | 'ticket' | 'file'
  name: string
  bytes: number
  addedAt: number
  /** For a file on a ticket: the ticket's title. */
  ticket?: string
  /** The email it was saved from, for one that came off an email card. */
  email?: EmailSource
}

export interface LibraryListing {
  folders: LibraryFolder[]
  files: LibraryFile[]
}

/** The outcome of adding files to a knowledge base. */
export interface KnowledgeAdded {
  added: number
  /** One line for each file that was not added, saying why. */
  problems: string[]
}

/** What the project form saves. Empty text clears an optional field. */
/** A screen of the app's window that the assistant can bring up. */
export interface AppPlace {
  screen:
    | 'updates'
    | 'chat'
    | 'landing'
    | 'settings'
    | 'projects'
    | 'project'
    | 'files'
    | 'bookmarks'
    | 'news-history'
  /** For `project`: its id, and the part of its workspace to show. */
  projectId?: string
  projectTab?: 'todos' | 'board' | 'shopping' | 'updates' | 'chat' | 'knowledge' | 'github'
}

export type ProjectInput = Omit<Project, 'id' | 'createdAt'>

/** The lists a new project's board starts with. */
export const DEFAULT_LISTS = ['To Do', 'In Progress', 'Done']

/**
 * A ticket on a project's board. It is kept in the app and nowhere else. One saved from Trello
 * through the Chrome extension also carries what the card said then (`url` and what follows).
 * The description is Markdown.
 */
export interface Ticket {
  id: string
  listId: string
  title: string
  description?: string
  createdAt: number
  updatedAt: number
  /** The Trello card it was saved from. */
  url?: string
  /** ISO date. */
  due?: string
  dueDone?: boolean
  labels: { name: string; color?: string }[]
  /** Archived on Trello when it was saved. */
  closed?: boolean
  /** When it was last saved from Trello: what came from the card is from then. */
  exportedAt?: number
  /** The files attached to it, oldest first. */
  attachments: TicketAttachment[]
}

/** A file attached to a ticket: a copy the app keeps. */
export interface TicketAttachment {
  id: string
  name: string
  bytes: number
  addedAt: number
  /** A picture the window can show; `attachmentUrl` gives its address. */
  image: boolean
}

/** The address the window shows an attached picture from. */
export const attachmentUrl = (id: string): string => `attachment://file/${id}`

/** The outcome of attaching files to a ticket. */
export interface AttachmentsAdded {
  added: number
  /** One line for each file that was not attached, saying why. */
  problems: string[]
}

/** One list of a project's board, with its tickets in order. */
export interface BoardList {
  id: string
  name: string
  tickets: Ticket[]
}

export interface RepoItem {
  number: number
  title: string
  url: string
  author?: string
  updatedAt: string
  draft?: boolean
  labels: string[]
}

/** What is going on in a project's repository. */
export interface RepoOverview {
  repo: string
  url: string
  description?: string
  defaultBranch: string
  pulls: RepoItem[]
  issues: RepoItem[]
  commits: { sha: string; message: string; author?: string; date?: string; url: string }[]
}

/** The outcome of trying a server's SSH sign-in from the project form. */
export interface ServerTest {
  ok: boolean
  message: string
}

export interface SettingsView extends Settings {
  secretsSet: Record<SecretKey, boolean>
}

/** A picture that can sit behind the window: one from the library, or one of the user's own. */
export interface Wallpaper {
  /** File name in the app's wallpapers folder, which is also how settings refer to it. */
  file: string
  name: string
  /** Who took a library picture, and its page. */
  author?: string
  url?: string
  /** Whether the picture is on this computer. Library pictures are downloaded on first use. */
  installed: boolean
  /** Whether the user added it from their own files. */
  own: boolean
}

export interface ModelOption {
  id: string
  /** The provider's display name, when it gives one. */
  name?: string
}

export interface ModelList {
  models: ModelOption[]
  recommended: string
  /** True when the list came from the provider just now; false for the built-in list. */
  live: boolean
  note?: string
}

export interface AccountStatus {
  google: { connected: boolean; email?: string }
  github: { connected: boolean; login?: string }
  web: { connected: boolean }
}

export interface ApprovalPreview {
  title: string
  confirmLabel: string
  fields: { label: string; value: string }[]
  body?: string
  /** A way to look at the thing concerned before deciding, e.g. the file about to be deleted. */
  link?: { label: string; url: string }
}

/** A question the assistant puts to the user in the chat, answered by clicking. */
export interface ChoicePrompt {
  text: string
  options: { label: string; detail?: string }[]
  /** Whether more than one option can be picked; the user then confirms the selection. */
  multiple?: boolean
}

export type ToolStatus = 'running' | 'awaiting' | 'done' | 'error' | 'declined'

/**
 * A message from the open chat or an update card that the user pointed at in their message.
 * `text` is a copy of what it said at that moment, which is what the assistant reads.
 */
export interface Mention {
  id: string
  /** Short name shown on the chip. */
  label: string
  text: string
}

/** A file sent with a chat message. */
export interface ChatAttachment {
  name: string
  bytes: number
  /** In a project's chat: the file's id in the project's knowledge base, where it was added. */
  fileId?: string
  /** Why the file could not be read, if it could not. */
  problem?: string
}

/** A file picked for the message being written, not yet sent. */
export interface PickedFile {
  path: string
  name: string
  bytes: number
}

/** `at` is when the item first appeared. */
export type ChatItem =
  | {
      kind: 'user'
      id: string
      at?: number
      text: string
      mentions?: Mention[]
      attachments?: ChatAttachment[]
    }
  | { kind: 'assistant'; id: string; at?: number; text: string }
  | { kind: 'error'; id: string; at?: number; text: string }
  | {
      kind: 'tool'
      id: string
      at?: number
      name: string
      label: string
      status: ToolStatus
      detail?: string
      approval?: ApprovalPreview
      /** Set by ask_user: options shown as buttons. The pick is sent as the user's next message. */
      question?: ChoicePrompt
    }

export interface ConversationSummary {
  id: string
  title: string
  updatedAt: number
  /** The project the chat belongs to; the assistant then works with that project's context. */
  projectId?: string
}

export interface Conversation extends ConversationSummary {
  items: ChatItem[]
}

export type ChatEvent =
  | { conversationId: string; type: 'item'; item: ChatItem }
  | { conversationId: string; type: 'delta'; id: string; text: string }
  | { conversationId: string; type: 'title'; title: string }
  | { conversationId: string; type: 'done' }

/**
 * A rule of the user's for sorting new email: which mail it is about, and what that mail is.
 * It has a sender, subject words or both, and decides `newsletter`, `kind` or both.
 */
export interface MailRule {
  id: string
  /** A sender's address in lower case, or `@domain` for everyone at a domain and under it. */
  from?: string
  /** Text the subject contains, whatever its case. */
  subject?: string
  /** Whether such mail is a newsletter, overriding what the app works out by itself. */
  newsletter?: boolean
  /** What kind of update such mail is, overriding what the AI or the keyword guess says. */
  kind?: UpdateKind
}

export interface InboxEntry {
  id: string
  threadId: string
  from: string
  subject: string
  snippet: string
  date: string
  unread: boolean
  /**
   * A newsletter or the like: sent to a list of subscribers and not about the user's own
   * account, or called one by a rule of the user's. Worked out in main/mailSort.ts.
   */
  newsletter?: boolean
  /** Why it was or was not sorted as a newsletter. */
  sorting?: string
  /** What kind of update a rule of the user's says it is. */
  kind?: UpdateKind
}

export interface CalendarEntry {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  location?: string
  link?: string
  /** Set on one occurrence of a recurring event: the id all its occurrences share. */
  seriesId?: string
  /** The event's notes as Google stores them, which may be HTML. */
  description?: string
  /** Where to join the video call, if the event has one. */
  meetingLink?: string
  /** Who set the event up: their name, or else their email address. */
  organizer?: string
  /** Everyone invited, other than rooms and other resources. */
  attendees?: CalendarAttendee[]
}

export interface CalendarAttendee {
  email: string
  name?: string
  /** True for the user themself. */
  self?: boolean
  response?: 'accepted' | 'declined' | 'tentative' | 'needsAction'
}

export interface GithubEntry {
  id: number
  kind: 'pr' | 'issue'
  group: 'Review requested' | 'Your pull requests' | 'Assigned issues'
  title: string
  repo: string
  number: number
  url: string
}

/** A file attached to an email, as listed on the email's update card. */
export interface EmailAttachment {
  /** The part of the message that holds the file. Unlike Gmail's attachment ids, it never changes. */
  id: string
  messageId: string
  name: string
  mimeType: string
  /** Bytes. */
  size: number
  /** What the file is, when that was worked out as the email was sorted. */
  kind?: FileKind
}

/** What an update is, worked out when it arrives. Automations choose updates by it. */
export const UPDATE_KINDS = [
  'invoice',
  'receipt',
  'promotion',
  'meeting-schedule',
  'meeting-reminder',
  'bug',
  'report',
  'statement'
] as const
export type UpdateKind = (typeof UPDATE_KINDS)[number]

export const UPDATE_KIND_LABELS: Record<UpdateKind, { name: string; means: string }> = {
  invoice: { name: 'Invoice', means: 'Something to pay' },
  receipt: { name: 'Receipt', means: 'A payment that has been made' },
  promotion: { name: 'Promotion', means: 'Sales, offers and other marketing' },
  'meeting-schedule': { name: 'Meeting schedule', means: 'An invitation or a change of time' },
  'meeting-reminder': { name: 'Meeting reminder', means: 'A meeting that is coming up' },
  bug: { name: 'Bug', means: 'A bug report or a system error' },
  report: { name: 'Report', means: 'From a monitoring service: Sentry, Papertrail and the like' },
  statement: { name: 'Statement', means: 'From a bank, or a bill for a period' }
}

/** What an attached file is. */
export const FILE_KINDS = ['receipt', 'invoice', 'report'] as const
export type FileKind = (typeof FILE_KINDS)[number]

/** What an automation can ask an update to have: a file of a kind, or any file at all. */
export const UPDATE_HAS = [...FILE_KINDS, 'attachments'] as const
export type UpdateHas = (typeof UPDATE_HAS)[number]

export const UPDATE_HAS_LABELS: Record<UpdateHas, string> = {
  receipt: 'A receipt',
  invoice: 'An invoice',
  report: 'A report',
  attachments: 'Attachments'
}

/** One thing an automation does to an update it matches. */
export type AutomationAction =
  /**
   * Saves the update's files: into a folder of the Files tab (`local`, the folder's path), a
   * folder on this Mac (`disk`, its full path), a Google Drive folder, or any of them together.
   * When the automation asks for a kind of file, only those.
   */
  | { type: 'save-files'; local?: string; disk?: string; drive?: DriveFolder }
  /** Sets a reminder for the date the update gives, or the next morning when it gives none. */
  | { type: 'reminder' }
  /** Puts the date the update gives on Google Calendar. */
  | { type: 'calendar' }
  /** The assistant looks into the problem and has its findings ready on the card. */
  | { type: 'troubleshoot' }

/**
 * A recipe run on every new update: when the update is one of `is` (any kind, if empty) and
 * has all of `has`, the actions are carried out, each at most once for an update.
 */
export interface Automation {
  id: string
  name: string
  enabled: boolean
  is: UpdateKind[]
  has: UpdateHas[]
  actions: AutomationAction[]
  createdAt: number
}

export type AutomationInput = Omit<Automation, 'id' | 'createdAt'>

/** Something an automation did, or could not do, for the Automation tab's record. */
export interface AutomationRun {
  at: number
  /** The automation's name. */
  automation: string
  /** The update's title. */
  update: string
  /** What happened, as a sentence. */
  summary: string
  failed: boolean
}

export interface DriveFolder {
  id: string
  name: string
}

/** What a button on an update card does. */
export interface FeedAction {
  label: string
  /** open: open `value` (a URL) in the browser. ask: send `value` to the assistant. copy: copy `value`. */
  kind: 'open' | 'ask' | 'copy'
  value: string
  primary?: boolean
}

/** Something new the app noticed, shown as a card in the Updates tab. */
export interface FeedCard {
  id: string
  source: 'gmail' | 'github' | 'calendar' | 'draft' | 'reminder'
  at: number
  title: string
  /** Sender, repository or similar, shown above the title. */
  meta?: string
  /** What the card came from, when more can come from it; lets the user stop them all. */
  origin?: CardOrigin
  body: string
  /** True when `body` was written by the AI rather than taken from the source. */
  aiSummary?: boolean
  actions: FeedAction[]
  /** Set when the assistant is getting, or has got, a head start on what the card is about. */
  prepared?: PreparedWork
  /** Set when the card asks something of the user; the card then offers "Add to To Do list". */
  todo?: { title: string; url?: string }
  /**
   * On an email card: the files attached to the email, each of which can be downloaded, saved to
   * Google Drive or saved to the knowledge base of the card's project. Empty when it has none; missing on a card not yet looked at.
   */
  attachments?: EmailAttachment[]
  /** What the update is, when that could be worked out. */
  kind?: UpdateKind
  /**
   * The date the update is about: when a payment is due or a meeting starts. In the user's own
   * time zone, as YYYY-MM-DD or YYYY-MM-DDTHH:MM; `end` only for a meeting.
   */
  when?: { at: string; end?: string }
  /** What automations did with the update, one line each. */
  automated?: string[]
  /** The project the card is about, worked out by the app or set by the user. */
  projectId?: string
  /** Set once the card has been looked at for a project, so it is not asked about again. */
  projectTried?: boolean
}

/** Work the assistant started by itself for an update card. It lives in a chat of its own. */
export interface PreparedWork {
  state: 'working' | 'ready'
  /** What it is preparing, in a few words. */
  note: string
  /** The chat holding the work. */
  conversationId?: string
}

/** A named list of tasks. Every list belongs to a project, and a project can have several. */
export interface TodoList {
  id: string
  projectId: string
  name: string
  createdAt: number
}

/** One task on a To Do list of a project. */
export interface Todo {
  id: string
  title: string
  /** Where it came from, e.g. "Email · Anna" or "GitHub · org/repo#12". Empty for typed tasks. */
  origin?: string
  /** Link back to the email, pull request or issue the task is about. */
  url?: string
  createdAt: number
  /** When it was checked off. Checked tasks stay visible until the end of that day. */
  doneAt?: number
  /** The list the task is on. */
  listId: string
  /** The project that list belongs to. */
  projectId: string
}

/** A task to add: to the list named, or else to the first list of the project named. */
export type NewTodo = Pick<Todo, 'title' | 'origin' | 'url'> & {
  listId?: string
  projectId?: string
}

/** A saved page, or a folder of them. Folders nest, as in a browser's bookmarks. */
export interface Bookmark {
  id: string
  kind: 'link' | 'folder'
  /** The folder it is in. Absent at the top level. */
  parentId?: string
  title: string
  /** An http or https address. Links only. */
  url?: string
  /** Who published it, for a saved news story. */
  source?: string
  /** Saved from the headlines: opens in the story reader rather than the browser. */
  story?: boolean
  createdAt: number
}

export interface NewBookmark {
  title: string
  url: string
  parentId?: string
  source?: string
  story?: boolean
}

/** A Chrome profile on this computer that has bookmarks. */
export interface ChromeProfile {
  /** The profile's folder inside Chrome's data, e.g. "Default" or "Profile 1". */
  id: string
  /** As Chrome names it, e.g. "Work". */
  name: string
  /** How many pages it has bookmarked. */
  count: number
}

export interface BookmarkImport {
  added: number
  folders: number
  /** Left out: already bookmarked in the same folder, or not a web page. */
  skipped: number
}

/** A way a reminder reaches the user: an email, a system notification, a card in the Updates tab. */
export type ReminderChannel = 'email' | 'desktop' | 'app'

/** Something the user asked to be reminded of at a set time. */
export interface Reminder {
  id: string
  title: string
  /** What the user needs to know when it fires: the event, its date, where to act. */
  details?: string
  /** Link to act on, e.g. the ticket page. */
  url?: string
  /** When it fires. */
  dueAt: number
  channels: ReminderChannel[]
  createdAt: number
}

export type NewReminder = Pick<Reminder, 'title' | 'details' | 'url' | 'dueAt' | 'channels'>

/** One line of a shopping list. */
export interface ShoppingItem {
  id: string
  name: string
  /** How much of it, as written: "2", "500 g", "1 dozen". */
  quantity?: string
  /** Estimated cost of the whole line (the quantity asked for), in the list's currency. */
  price?: number
  /** Where that price was found. */
  store?: string
  /** The page the price came from. */
  url?: string
  /** When it was checked off. */
  doneAt?: number
}

export interface ShoppingList {
  id: string
  name: string
  /** Where it came from, e.g. "Email · Anna" or "Drive · Groceries". Empty for lists made in the app. */
  origin?: string
  /** Link back to the email or file the list was made from. */
  url?: string
  /** ISO code of the currency its prices are in, e.g. "ZAR". Unset until a price search sets it. */
  currency?: string
  /** The project the list belongs to; one with the shopping feature. */
  projectId: string
  createdAt: number
  /** When the list was marked completed. Completed lists are kept in the archive. */
  completedAt?: number
  items: ShoppingItem[]
}

/** What may be done with a file or folder the user has shared with the app. */
export type FilePermission = 'read' | 'edit' | 'create' | 'move' | 'delete'

export const FILE_PERMISSIONS: FilePermission[] = ['read', 'edit', 'create', 'move', 'delete']

/**
 * A file or folder on this Mac that the file manager, its scripts and the assistant may reach,
 * and what they may do there. A folder's grant covers everything inside it, except where a
 * grant on something deeper says otherwise: the deepest grant that covers a path decides.
 */
export interface FileGrant {
  id: string
  /** Full path, links followed. */
  path: string
  permissions: FilePermission[]
  createdAt: number
  /** Whether it is a folder, or missing when nothing is at the path any more. */
  folder?: boolean
}

/** One thing in a folder. */
export interface FileEntry {
  name: string
  path: string
  type: 'file' | 'folder' | 'link'
  bytes?: number
  modifiedAt?: number
  /** What may be done with it. */
  permissions: FilePermission[]
}

/** A file opened in the file manager. */
export interface FileContent {
  path: string
  name: string
  bytes: number
  modifiedAt: number
  permissions: FilePermission[]
  /** text: shown and editable. image: shown. other: only its details are shown. */
  kind: 'text' | 'image' | 'other'
  text?: string
  /** A picture, as a data URL. */
  image?: string
  /** Why a file with no preview has none. */
  note?: string
}

export type FileOpKind = 'move' | 'delete' | 'copy' | 'mkdir'

/**
 * A change to the files on this Mac that is waiting for the user to confirm it. Every move
 * and delete is one of these first, whoever asked for it; so is everything a script does.
 */
export interface FileOp {
  id: string
  kind: FileOpKind
  /** The file or folder concerned; for mkdir, the folder to make. */
  source: string
  /** Where it goes: the full new path, for a move or a copy. */
  dest?: string
  /** Whether the source is a folder. */
  folder: boolean
  bytes?: number
  origin: 'user' | 'assistant' | 'script'
  /** Why: the script's name, or the assistant's reason. */
  note?: string
  /** Changes staged together share this. */
  batch?: string
  createdAt: number
  status: 'pending' | 'failed'
  /** Why it could not be carried out when last tried. */
  error?: string
}

/** A change to stage. `dest` is the full new path of a move or a copy. */
export interface NewFileOp {
  kind: FileOpKind
  source: string
  dest?: string
}

/**
 * What a script step does. `list` changes and stages nothing: it shows what it found, and the
 * user deals with each thing themselves.
 */
export type ScriptAction = FileOpKind | 'list'

/** The outcome of staging: how many changes now wait, and one line for each that was refused. */
export interface StageResult {
  staged: number
  problems: string[]
}

/** The outcome of confirming staged changes. */
export interface ApplyResult {
  done: number
  failed: number
}

/** Which of a folder's contents a script step acts on. Everything given must hold. */
export interface ScriptMatch {
  /** Name patterns with * and ?, separated by commas: "*.pdf, *.docx". Empty: every name. */
  pattern?: string
  /** Files (the default), folders or both. */
  kind?: 'files' | 'folders' | 'any'
  /** Last changed more than this many days ago. */
  olderThanDays?: number
  /** Last changed within this many days. */
  newerThanDays?: number
  largerThanMB?: number
  smallerThanMB?: number
  /** Look in folders inside the folder too. */
  recursive?: boolean
  /** Include names that start with a dot. */
  hidden?: boolean
}

/**
 * One step of a script. move, copy and delete act on what `match` finds in `folder`; mkdir
 * makes `folder`. `to` is the folder things go to and `rename` their new name; both may use
 * {name}, {stem}, {ext}, {year}, {month}, {day} (from when the file last changed) and {n}.
 */
export interface ScriptStep {
  action: ScriptAction
  folder: string
  match?: ScriptMatch
  to?: string
  rename?: string
}

/** Something a script's list step found, shown for the user to deal with one at a time. */
export interface ListedFile {
  path: string
  name: string
  folder: boolean
  bytes: number
  modifiedAt: number
}

/** The outcome of running a script: what it staged, and what its list steps found. */
export interface ScriptRunResult extends StageResult {
  /** Present when the script has a list step: what was found, the largest first. */
  listed?: ListedFile[]
  /** There was more to find than one run lists. */
  listedMore?: boolean
}

export type ScriptSchedule = 'manual' | 'hourly' | 'daily' | 'weekly'

/**
 * A saved set of file operations. Running one never changes anything by itself: it works out
 * the changes and stages them for the user to confirm.
 */
export interface FileScript {
  id: string
  name: string
  description?: string
  steps: ScriptStep[]
  /** How often the app runs it by itself, staging what it finds. */
  schedule: ScriptSchedule
  lastRunAt?: number
  createdAt: number
  updatedAt: number
}

/** What the script form saves. With an id, that script is changed. */
export type FileScriptInput = Pick<FileScript, 'name' | 'description' | 'steps' | 'schedule'> & {
  id?: string
}

/** A panel either has data or a reason it cannot show any. */
export type PanelResult<T> =
  { ok: true; data: T } | { ok: false; reason: 'not-connected' | 'error'; message?: string }

export interface DeviceCode {
  userCode: string
  verificationUri: string
}

/** One year of the record of how the app is used. */
export interface ActivityYear {
  year: number
  entries: number
  /** Whether the year has a file of its own, outside the main database. */
  archived: boolean
}

export interface Api {
  settings: {
    get(): Promise<SettingsView>
    update(patch: Partial<Settings>): Promise<SettingsView>
    setSecret(key: SecretKey, value: string): Promise<SettingsView>
    listModels(provider: ProviderId): Promise<ModelList>
    /** Settings the assistant changed. Returns a function that stops listening. */
    onChanged(listener: (settings: SettingsView) => void): () => void
  }
  wallpapers: {
    /** The user's own pictures, then the library. */
    list(): Promise<Wallpaper[]>
    /** Downloads a library picture. Rejects if it cannot be fetched. */
    install(file: string): Promise<Wallpaper[]>
    /** Lets the user pick a picture from their files. Resolves to its file name, or null if they cancelled. */
    add(): Promise<string | null>
    /** Deletes an installed picture, and stops using it if it was the wallpaper. */
    remove(file: string): Promise<SettingsView>
  }
  accounts: {
    status(): Promise<AccountStatus>
    connectGoogle(): Promise<AccountStatus>
    connectGithub(): Promise<AccountStatus>
    disconnect(account: 'google' | 'github'): Promise<AccountStatus>
    onDeviceCode(cb: (code: DeviceCode) => void): () => void
    /** An account was signed out from outside the app, such as Google ending the sign-in. */
    onChanged(cb: (status: AccountStatus) => void): () => void
  }
  chat: {
    list(): Promise<ConversationSummary[]>
    load(id: string): Promise<Conversation | null>
    /** With a project id, the chat belongs to that project and works with its context. */
    create(projectId?: string): Promise<Conversation>
    remove(id: string): Promise<void>
    /** Deletes every saved chat, stopping any reply still being written. */
    removeAll(): Promise<void>
    /**
     * `files` are paths of files to attach, at most five. Their text is given to the assistant
     * with the message; in a project's chat they are also added to its knowledge base.
     */
    send(id: string, text: string, mentions?: Mention[], files?: string[]): Promise<void>
    /** Asks the user for files to attach to a message. Empty if they cancelled. */
    pickFiles(): Promise<PickedFile[]>
    /** Where a file dropped on the window is on this Mac; empty if it is not on disk. */
    droppedPath(file: unknown): string
    stop(id: string): Promise<void>
    resolveApproval(toolCallId: string, approved: boolean): Promise<void>
    onEvent(cb: (event: ChatEvent) => void): () => void
  }
  panels: {
    calendar(): Promise<PanelResult<CalendarEntry[]>>
    weather(): Promise<PanelResult<WeatherResult[]>>
    /** Headlines for one saved feed, or the "For you" feed when no id is given. */
    news(feedId?: string): Promise<PanelResult<NewsPanel>>
  }
  news: {
    /** Works out the user's places and interests again, for the "For you" feed. */
    detect(): Promise<void>
    /**
     * Finds the news feed at an address: a feed itself, or a site's page that points to one.
     * Rejects with the reason if there is none. The feed is not saved.
     */
    findSource(address: string): Promise<NewsFeed>
    /** Publishers seen in recent headlines, for picking ones to hide. */
    publishers(): Promise<string[]>
    /**
     * Thumbs up (1) or down (-1) on a story, or 0 to take a vote back. The vote counts for the
     * story's publisher. Returns the settings, which hold the votes.
     */
    vote(itemId: string, vote: 1 | -1 | 0): Promise<SettingsView>
    /** Forgets the votes for one publisher (by its key in `newsVotes.publishers`), or all. */
    resetVotes(publisher?: string): Promise<SettingsView>
    /**
     * A picture for a story, as a data URL, or null if it has none: a small square one, or
     * with `large` a wide one for the landing screen's slideshow.
     */
    thumbnail(itemId: string, large?: boolean): Promise<string | null>
    /**
     * The readable content of a story, extracted from its page. A story opened before is read
     * from the copy kept on this computer; a new one is fetched and then kept.
     */
    article(itemId: string, about?: ArticleAbout): Promise<PanelResult<Article>>
    /**
     * The story in a few short points, written by the selected AI model. Written once and
     * then kept with the story's saved copy.
     */
    tldr(itemId: string): Promise<PanelResult<string[]>>
    /** Notes that a story was opened, so the headlines leave it out from now on. */
    opened(itemId: string): Promise<void>
    /** Every story kept from the reader, the most recently opened first. */
    history(): Promise<ReadArticle[]>
    /** Deletes one kept story, by its address. */
    removeFromHistory(url: string): Promise<void>
    /** Deletes every kept story. */
    clearHistory(): Promise<void>
  }
  weather: {
    /** Places matching a typed name, for adding a location. */
    search(query: string): Promise<WeatherLocation[]>
  }
  feed: {
    /** Cards that have not been acted on or dismissed, oldest first. */
    list(): Promise<FeedCard[]>
    dismiss(id: string): Promise<void>
    /** Clears every pending card. */
    dismissAll(): Promise<void>
    /**
     * Clears every card from the same origin as this one and stops new ones being fetched.
     * Returns the settings, which now list the origin as muted.
     */
    /** Mutes the card's origin, or with `subject` only its emails whose subject starts so. */
    mute(id: string, subject?: string): Promise<SettingsView>
    /**
     * Renames the sender shown on this email card. The name is kept, so every pending card from
     * the same sender changes with it and so do the ones that arrive later.
     */
    rename(id: string, name: string): Promise<SettingsView>
    /** The text of the email this card is about, as it was sent rather than as summarised. */
    original(id: string): Promise<string>
    /** Files a card under a project, or under none. */
    setProject(id: string, projectId: string | null): Promise<void>
    checkNow(): Promise<void>
    onChanged(cb: () => void): () => void
    /** A notification about update cards was clicked: the Updates tab should come up. */
    onShow(cb: () => void): () => void
  }
  attachments: {
    /**
     * Saves an attachment listed on an email card to the Downloads folder, never over an
     * existing file, and returns where it was put.
     */
    download(cardId: string, attachmentId: string): Promise<string>
    /** Shows a file saved by `download` in the system's file manager. */
    reveal(path: string): Promise<void>
    /** Copies an attachment listed on an email card into a Google Drive folder. */
    saveToDrive(
      cardId: string,
      attachmentId: string,
      folderId: string
    ): Promise<{ name: string; url: string }>
    /**
     * Copies an attachment listed on an email card into the knowledge base of the project the
     * card is filed under. `projectId` is the project the button named; it fails if the card
     * is no longer filed there. A file already in the knowledge base is not added twice.
     */
    saveToKnowledge(
      cardId: string,
      attachmentId: string,
      projectId: string
    ): Promise<{ name: string; projectId: string }>
    /**
     * Copies an attachment listed on an email card into one of the user's folders in the Files
     * tab, remembering the email it came from. `folderPath` is the folder's `path`.
     */
    saveToFiles(
      cardId: string,
      attachmentId: string,
      folderPath: string
    ): Promise<{ name: string; folder: string }>
  }
  /** The Automation tab: recipes run on new updates. */
  automations: {
    list(): Promise<Automation[]>
    /** Makes a recipe, or with an id changes one. Refuses one that repeats another. */
    save(id: string | null, input: AutomationInput): Promise<Automation>
    remove(id: string): Promise<void>
    /** What the recipes did lately, newest first. */
    runs(): Promise<AutomationRun[]>
  }
  /** The Files tab: every file the app keeps itself. Changes arrive through `projects.onChanged`. */
  library: {
    /** What is in a folder; the empty path is the top level. */
    list(path: string): Promise<LibraryListing>
    addFolder(name: string): Promise<LibraryFolder>
    renameFolder(path: string, name: string): Promise<void>
    /** Deletes one of the user's folders with the files in it. */
    removeFolder(path: string): Promise<void>
    /** Copies files into one of the user's folders: those at `paths`, or picked in a dialog. */
    addFiles(folderPath: string, paths?: string[]): Promise<KnowledgeAdded>
    open(kind: LibraryFile['kind'], id: string): Promise<void>
    /** Deletes the app's copy of a file, wherever it is kept. */
    remove(kind: LibraryFile['kind'], id: string): Promise<void>
  }
  drive: {
    /** The folders directly inside a Drive folder, by name. Without an id: the top of My Drive. */
    folders(parentId?: string): Promise<DriveFolder[]>
    /** Makes a folder inside a Drive folder, or at the top of My Drive. */
    createFolder(name: string, parentId?: string): Promise<DriveFolder>
  }
  todos: {
    /** Open tasks, then tasks checked off today. */
    list(): Promise<Todo[]>
    /** Every project's To Do lists, oldest first. */
    lists(): Promise<TodoList[]>
    /** Adds a named list to a project. */
    createList(projectId: string, name: string): Promise<TodoList>
    renameList(id: string, name: string): Promise<void>
    /** Deletes a list and the tasks in it. */
    removeList(id: string): Promise<void>
    add(todo: NewTodo): Promise<void>
    setDone(id: string, done: boolean): Promise<void>
    remove(id: string): Promise<void>
    onChanged(cb: () => void): () => void
  }
  bookmarks: {
    /** Every bookmark and folder, in the order they are shown within their folder. */
    list(): Promise<Bookmark[]>
    /** Saves a page. A page already in that folder is returned as it is. */
    add(bookmark: NewBookmark): Promise<Bookmark>
    addFolder(name: string, parentId?: string): Promise<Bookmark>
    /** Renames, re-addresses or moves one. `parentId: null` moves it to the top level. */
    update(
      id: string,
      change: { title?: string; url?: string; parentId?: string | null }
    ): Promise<void>
    /** Removes a bookmark, or a folder with everything in it. */
    remove(id: string): Promise<void>
    /** Removes every bookmark of one page, wherever it is filed. */
    removeUrl(url: string): Promise<void>
    /** The Chrome profiles on this computer that have bookmarks. */
    chromeProfiles(): Promise<ChromeProfile[]>
    /** Copies a Chrome profile's bookmarks in, folders and all. Safe to repeat. */
    importChrome(profileId: string): Promise<BookmarkImport>
    onChanged(cb: () => void): () => void
  }
  /** Saving pages from the Chrome extension. */
  extension: {
    status(): Promise<ExtensionStatus>
    /** Turns it on with a fresh pairing code. An extension using an older code stops working. */
    newCode(): Promise<ExtensionStatus>
    /** Forgets the code and stops listening. */
    turnOff(): Promise<ExtensionStatus>
  }
  reminders: {
    /** Reminders still to fire, soonest first. */
    list(): Promise<Reminder[]>
    remove(id: string): Promise<void>
    /** Moves a reminder to a new time, which must be in the future. */
    reschedule(id: string, dueAt: number): Promise<Reminder>
    onChanged(cb: () => void): () => void
  }
  shopping: {
    /** Every list with its items, newest list first. Completed lists are included. */
    list(): Promise<ShoppingList[]>
    /** Makes a list in a project that has the shopping feature. */
    createList(name: string, projectId: string): Promise<ShoppingList>
    removeList(id: string): Promise<void>
    /** Moves a list to another project that has the shopping feature. */
    setProject(id: string, projectId: string): Promise<void>
    /** Marks a list completed, which moves it to the archive, or brings it back. */
    setCompleted(id: string, completed: boolean): Promise<void>
    addItem(listId: string, name: string): Promise<void>
    /**
     * Renames an item, sets its quantity (empty or null clears it), checks it off or back on,
     * or sets its price estimate (null clears it).
     */
    updateItem(
      id: string,
      patch: { name?: string; quantity?: string | null; done?: boolean; price?: number | null }
    ): Promise<void>
    removeItem(id: string): Promise<void>
    onChanged(cb: () => void): () => void
  }
  projects: {
    list(): Promise<ProjectView[]>
    create(input: ProjectInput): Promise<ProjectView>
    update(id: string, input: ProjectInput): Promise<ProjectView>
    /** Deletes the project with its board, To Do lists and shopping lists. Its chats and update cards are kept, unfiled. */
    remove(id: string): Promise<void>
    /**
     * The project's board (Project management): its lists in order, each with its tickets in
     * order. Everything below works on the app's own data, with or without a connection.
     */
    board(id: string): Promise<BoardList[]>
    addList(projectId: string, name: string): Promise<void>
    renameList(listId: string, name: string): Promise<void>
    /** Deletes a list and the tickets in it. A board keeps at least one list. */
    removeList(listId: string): Promise<void>
    /** Puts a list at `index` among the board's other lists. */
    moveList(listId: string, index: number): Promise<void>
    addTicket(listId: string, title: string): Promise<void>
    /** Empty or null description clears it. */
    updateTicket(
      ticketId: string,
      patch: { title?: string; description?: string | null }
    ): Promise<void>
    /** Puts a ticket at `index` among the other tickets of a list of the same project. */
    moveTicket(ticketId: string, listId: string, index: number): Promise<void>
    removeTicket(ticketId: string): Promise<void>
    /**
     * Copies files onto a ticket: the ones at `paths`, or without them the ones the user picks
     * in a dialog.
     */
    attachFiles(ticketId: string, paths?: string[]): Promise<AttachmentsAdded>
    /** Attaches something with no path on this Mac, such as a picture pasted from the clipboard. */
    attachData(ticketId: string, name: string, data: ArrayBuffer): Promise<AttachmentsAdded>
    /** Takes a file off its ticket and deletes the app's copy. */
    removeAttachment(fileId: string): Promise<void>
    /** Opens an attached file in the app that macOS uses for it. */
    openAttachment(fileId: string): Promise<void>
    /** Open pull requests, open issues and the latest commits of the project's repository. */
    repo(id: string): Promise<PanelResult<RepoOverview>>
    /** Signs in to one of the project's servers as saved, to see whether it works. */
    testServer(id: string, env: ProjectEnv): Promise<ServerTest>
    /** The files in the project's knowledge base. */
    files(id: string): Promise<KnowledgeFile[]>
    /**
     * Copies files into the project's knowledge base: the ones at `paths`, or without them the
     * ones the user picks in a dialog.
     */
    addFiles(id: string, paths?: string[]): Promise<KnowledgeAdded>
    /** Takes a file out of the knowledge base and deletes the app's copy. */
    removeFile(fileId: string): Promise<void>
    /** Opens the app's copy of a file in the program for its kind. */
    openFile(fileId: string): Promise<void>
    /** Asks the user for the folder of a project's repository. Null if they cancelled. */
    chooseFolder(): Promise<string | null>
    onChanged(cb: () => void): () => void
  }
  /** The file manager: folders on this Mac the user shared, staged changes and scripts. */
  files: {
    grants(): Promise<FileGrant[]>
    /**
     * Shares files or folders the user picks in a dialog, to be read only until they allow
     * more. Returns every grant.
     */
    addGrant(): Promise<FileGrant[]>
    /** Sets what may be done at a path, adding a grant of its own for it if it has none. */
    setAccess(path: string, permissions: FilePermission[]): Promise<FileGrant[]>
    removeGrant(id: string): Promise<FileGrant[]>
    /** What is in a folder, folders first. */
    list(path: string): Promise<FileEntry[]>
    read(path: string): Promise<FileContent>
    /**
     * Replaces a text file's content. With `modifiedAt`, refuses if the file has changed on
     * disk since it was read.
     */
    write(path: string, text: string, modifiedAt?: number): Promise<FileContent>
    /** Makes an empty file or a folder in a folder. Returns its path. */
    create(folder: string, name: string, kind: 'file' | 'folder'): Promise<string>
    /** Asks the user for a folder, to move something to. Null if they cancelled. */
    chooseFolder(start?: string): Promise<string | null>
    /** Stages changes for confirmation. Nothing is moved or deleted until `apply`. */
    stage(ops: NewFileOp[]): Promise<StageResult>
    /** Changes waiting to be confirmed, and those that failed when tried, oldest first. */
    staged(): Promise<FileOp[]>
    /** Carries out staged changes, in the order they were staged. Deleting moves to the Trash. */
    apply(ids: string[]): Promise<ApplyResult>
    discard(ids: string[]): Promise<void>
    scripts(): Promise<FileScript[]>
    saveScript(input: FileScriptInput): Promise<FileScript>
    removeScript(id: string): Promise<void>
    /** Works out what a script would do now and stages it; its list steps report what they found. */
    runScript(id: string): Promise<ScriptRunResult>
    /**
     * Moves one file or folder to the Trash now, with the same checks as a staged deletion.
     * For a deletion the user asked for and confirmed in the window. Rejects with the reason.
     */
    trash(path: string): Promise<void>
    /** Opens a file in the app picked for its kind in the settings, or else in the system's. */
    open(path: string): Promise<void>
    /** Asks the user for an app. Null if they cancelled. */
    chooseApp(): Promise<string | null>
    /**
     * Sets the app that opens files with these endings (`pdf`, `jpg`), or with null leaves
     * them to the system again. Returns the settings, which hold the choices.
     */
    setOpener(types: string[], app: string | null): Promise<SettingsView>
    /** Shows a file or folder in the Finder. */
    reveal(path: string): Promise<void>
    /** Grants, staged changes, scripts or the files themselves changed. */
    onChanged(cb: () => void): () => void
  }
  radio: {
    state(): Promise<RadioState>
    /** Stations matching the query, most listened to first. Rejects if the directory cannot be reached. */
    search(query: RadioQuery): Promise<RadioStation[]>
    /** Every country with stations. */
    countries(): Promise<RadioCountry[]>
    /** Tunes to a station and plays it. With `queue`, that list becomes what Next and Previous step through. */
    play(station: RadioStation, queue?: RadioStation[]): Promise<void>
    setPlaying(playing: boolean): Promise<void>
    /** Adds the station to the favourites, or takes it out. */
    toggleFavourite(station: RadioStation): Promise<void>
    /** Keeps one of the user's own stations among the favourites. Rejects if the details are wrong. */
    addStation(details: RadioStationDetails): Promise<RadioStation>
    /** Changes a remembered station: its name, the address of its stream, its website or logo. */
    editStation(id: string, details: RadioStationDetails): Promise<RadioStation>
    removeStation(id: string): Promise<boolean>
    /** Adds a library of stations by its address and reads it. Rejects if no stations are found there. */
    addLibrary(details: RadioLibraryDetails): Promise<RadioLibrary>
    /** Renames a library, switches it on or off, or sets its country. */
    editLibrary(id: string, details: RadioLibraryDetails): Promise<RadioLibrary>
    /** Reads a library's address again. A failure is kept in the library's `error`. */
    refreshLibrary(id: string): Promise<RadioLibrary>
    /** Reads every library that is switched on again. */
    refreshLibraries(): Promise<RadioLibrary[]>
    removeLibrary(id: string): Promise<boolean>
    /** Asks a stream address whether it answers with sound. */
    checkStream(url: string): Promise<RadioStreamCheck>
    update(
      patch: Partial<Pick<RadioState, 'skin' | 'volume' | 'country' | 'onTop' | 'speed'>>
    ): Promise<void>
    /** Stops the station after this many minutes; 0 cancels the timer. */
    sleep(minutes: number): Promise<void>
    clearRecent(): Promise<void>
    /** Moves the player. `window` opens its own window; anything else closes that window. */
    setMode(mode: RadioMode): Promise<void>
    /** The state after any change, sent to every window. */
    onChanged(cb: (state: RadioState) => void): () => void
  }
  podcasts: {
    state(): Promise<PodcastState>
    /** Shows matching the words, from Apple's podcast directory. Rejects if it cannot be reached. */
    search(term: string): Promise<PodcastResult[]>
    /** Follows a show by its feed address and reads it. Rejects if no episodes are found there. */
    follow(show: {
      feed: string
      name?: string
      author?: string
      image?: string
    }): Promise<PodcastShow>
    unfollow(id: string): Promise<boolean>
    /**
     * A followed show's episodes, newest first, as last read. A list that has grown old is read
     * again in the background, and `PodcastShow.updatedAt` changes when that is done.
     */
    episodes(id: string): Promise<RadioStation[]>
    /** Reads a followed show's feed again now. A failure is kept in the show's `error`. */
    refresh(id: string): Promise<PodcastShow>
    /** Notes how far into an episode the user is. Near the end counts as played. */
    progress(episodeId: string, position: number, duration: number): Promise<void>
    /** Marks episodes as played, or as not begun. */
    setPlayed(episodeIds: string[], played: boolean): Promise<void>
    /** Marks every episode of a show as played. */
    playedAll(showId: string): Promise<void>
    /** Starts keeping an episode on this computer. How it is going shows in `downloads`. */
    download(episodeId: string): Promise<void>
    /** Stops a download under way, or deletes one that is done. */
    removeDownload(episodeId: string): Promise<void>
    /** The state after any change, sent to every window. */
    onChanged(cb: (state: PodcastState) => void): () => void
  }
  activity: {
    /**
     * Says what is in front of the user: the screen's name (empty when the window is hidden)
     * and the story open in the reader. Kept on this computer as the record of how the app is used.
     */
    viewing(view: {
      screen: string
      article?: { url: string; title: string; source?: string }
    }): Promise<void>
    /** Every year with activity recorded, newest first. */
    years(): Promise<ActivityYear[]>
  }
  openExternal(url: string): Promise<void>
  /** The assistant asked for a screen to be shown. Returns a function that stops listening. */
  onNavigate(listener: (to: AppPlace) => void): () => void
}

// Radio: internet radio stations from the Radio Browser directory (radio-browser.info).

export interface RadioStation {
  /** The station's id in the directory. */
  id: string
  name: string
  country: string
  /** Two-letter country code, upper case, or empty. */
  countryCode: string
  state?: string
  tags: string[]
  codec?: string
  /** Kilobits a second, when the directory knows. */
  bitrate?: number
  /** Where the stream is. The main process fetches it; the window plays `radio://stream/<id>`. */
  url: string
  homepage?: string
  /** Where the station's logo is. The window shows `radio://icon/<id>`. */
  favicon?: string
  /**
   * Set when this is a podcast episode and not a station: `name` is the episode's title, `url`
   * its sound and `favicon` its show's picture. An episode has a length and can be wound.
   */
  podcast?: RadioEpisodeFacts
}

/** What makes a `RadioStation` a podcast episode. */
export interface RadioEpisodeFacts {
  /** Id of its show (`PodcastShow.id`). */
  showId: string
  /** The show's name. */
  show: string
  /** When it came out, in milliseconds since 1970, if the feed says. */
  published?: number
  /** How long it is, in seconds, if the feed says. */
  duration?: number
}

// Podcasts: shows the user follows, each read from its feed. An episode plays in the radio's
// player as a `RadioStation` with `podcast` set.

export interface PodcastShow {
  id: string
  name: string
  author: string
  /** The address of the show's feed. */
  feed: string
  /** Where the show's picture is. The window shows `radio://icon/<id>`. */
  image?: string
  description: string
  /** How many episodes the feed gave when last read. */
  count: number
  /** When the newest episode came out, in milliseconds since 1970, if known. */
  latest: number | null
  /** Ids of episodes that came out since the show was followed and have not been started. */
  fresh: string[]
  /** When the feed was last read, or tried, in milliseconds since 1970; null if never. */
  updatedAt: number | null
  /** Why the last reading failed. The earlier episodes stay in use. */
  error?: string
}

/** How far the user is through an episode. */
export interface PodcastProgress {
  /** Seconds in. */
  position: number
  /** The episode's length in seconds; 0 if not known. */
  duration: number
  /** Whether it was heard to the end, or marked so. */
  played: boolean
  /** When this was last noted, in milliseconds since 1970. */
  at: number
}

/** An episode kept on this computer, or on its way there, to be played without the internet. */
export interface PodcastDownload {
  /** The episode itself, so it can be listed and played with no feed to hand. */
  episode: RadioStation
  /** How much has arrived, in bytes. */
  bytes: number
  /** The episode's size in bytes; 0 while not known. */
  total: number
  /** Whether all of it is here. Until then it plays from its host. */
  done: boolean
  /** The kind of sound it is, as its host named it. */
  type?: string
  /** Why the download stopped short. It can be asked for again. */
  error?: string
}

/** Everything about podcasts that is remembered, apart from each show's list of episodes. */
export interface PodcastState {
  shows: PodcastShow[]
  /** Episodes begun and not finished, the latest listened to first. */
  resume: RadioStation[]
  /** Where each episode that was started stands, by the episode's id. */
  progress: Record<string, PodcastProgress>
  /** Episodes downloaded, being downloaded, or whose download failed, by the episode's id. */
  downloads: Record<string, PodcastDownload>
}

/** A show found by a search, or named by its feed address, that can be followed. */
export interface PodcastResult {
  /** The id the show has once followed. */
  id: string
  name: string
  author: string
  feed: string
  image?: string
  /** How many episodes the directory says it has. */
  count?: number
}

/**
 * A library of stations: an address the user added that lists stations (a page of a station
 * list, a playlist or JSON). Its stations join the directory's wherever stations are searched.
 */
export interface RadioLibrary {
  id: string
  name: string
  /** The address that lists the stations. */
  url: string
  /** Two-letter code of the country its stations are in, or empty for anywhere. */
  country: string
  /** Switched off, its stations are left out but it is kept. */
  enabled: boolean
  /** How many stations it gave when last read. */
  count: number
  /** When it was last read, or tried, in milliseconds since 1970; null if never. */
  updatedAt: number | null
  /** Why the last reading failed. Its earlier stations stay in use. */
  error?: string
}

/** What can be said about a library when it is added or changed. */
export interface RadioLibraryDetails {
  url?: string
  name?: string
  country?: string
  enabled?: boolean
}

/** What can be typed in about a station: one of the user's own, or a change to a kept one. */
export interface RadioStationDetails {
  name?: string
  /** Where the stream is. */
  url?: string
  /** Empty takes the website away. */
  homepage?: string
  /** Where the logo is; empty takes it away. */
  favicon?: string
}

/** Whether an address answers with sound the radio can play, and if not, why. */
export type RadioStreamCheck = { ok: true; type: string } | { ok: false; reason: string }

export interface RadioCountry {
  /** Two-letter country code, upper case. */
  code: string
  stations: number
}

export interface RadioQuery {
  /** Part of a station's name. */
  name?: string
  /** Two-letter country code; empty for every country. */
  country?: string
  /** A genre the station is tagged with, such as "jazz". */
  tag?: string
}

/**
 * Where the player is: put away, taking the right column, a bar along the bottom of the
 * window, docked in the bottom left corner under the cards, or in a window of its own.
 */
export type RadioMode = 'closed' | 'full' | 'mini' | 'side' | 'window'

/** Everything about the radio that is remembered. Both windows show the same one. */
export interface RadioState {
  /** The station tuned in, playing or not. */
  station: RadioStation | null
  /** The list the station was picked from, which Next and Previous step through. */
  queue: RadioStation[]
  favourites: RadioStation[]
  /** Stations played lately, most recent first. */
  recent: RadioStation[]
  /** Id of the skin the player wears (renderer/src/radio/skins). */
  skin: string
  /** 0 to 1. */
  volume: number
  mode: RadioMode
  /**
   * Where the player goes when it is put away small: the bottom left corner, unless the user
   * last chose the bar along the bottom.
   */
  dock: 'side' | 'mini'
  /** Whether the station should be sounding. Never true when the app opens. */
  playing: boolean
  /** The country the station list was last narrowed to; empty for every country. */
  country: string
  /** When the sleep timer stops the station, in milliseconds since 1970, or null. */
  sleepAt: number | null
  /** Whether the player's own window stays above other windows. */
  onTop: boolean
  /** How fast podcast episodes play; 1 is as recorded. Stations always play at 1. */
  speed: number
  /** The libraries of stations the user added, searched along with the directory. */
  libraries: RadioLibrary[]
}
