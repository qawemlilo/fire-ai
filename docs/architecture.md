# Architecture

## Processes

```
┌─────────────────────────── main process (Node) ───────────────────────────┐
│  ipc.ts ── ai/chat.ts ── ai/providers.ts ──> AI provider                  │
│     │          │                                                          │
│     │          └── connectors/{google,github,web,social} ──> account APIs │
│     ├── monitor.ts (timer) ── connectors ──> update cards                 │
│     └── store/{settings,secrets,db}                                       │
└──────────────▲────────────────────────────────────────────────────────────┘
               │  typed IPC (src/shared/types.ts → Api)
┌──────────────┴─────────── renderer (React, sandboxed) ────────────────────┐
│  Sidebar (cards)  │  Updates · Chat (messages, approvals)      │ Settings │
└───────────────────────────────────────────────────────────────────────────┘
```

- **Main** owns everything sensitive: keys, OAuth, AI calls and account API calls.
- **Renderer** is UI only. It is sandboxed, has no Node access, and its content security policy allows
  no network requests. It talks to main only through `window.api`, defined in `src/preload/index.ts`.
- **`src/shared/types.ts`** is the contract between the two: the `Api` interface, chat items and
  events, panel data.

## Folders

| Path                                                                        | Role                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/index.ts`                                                         | Window creation; links open in the browser, never in the app window                                                                                                                       |
| `src/main/ipc.ts`                                                           | Every IPC handler, one per `Api` method                                                                                                                                                   |
| `src/main/ai/providers.ts`                                                  | Provider table (name, recommended model) and model construction                                                                                                                           |
| `src/main/ai/models.ts`                                                     | Fetches each provider's live model list for Settings, with a built-in fallback                                                                                                            |
| `src/main/ai/chat.ts`                                                       | The chat turn: system prompt, tool loop, approval gate, persistence                                                                                                                       |
| `src/main/ai/proactive.ts`                                                  | Head starts: the assistant beginning work on a new email by itself, in a chat of its own                                                                                                  |
| `src/main/ai/tooldef.ts`                                                    | `ToolDef`, the shape every tool has                                                                                                                                                       |
| `src/main/ai/attach.ts`                                                     | Files attached to a chat message: reading their text and writing it into the message for the model                                                                                        |
| `src/main/monitor.ts`                                                       | Background checks on a timer; turns new mail, GitHub activity and upcoming events into update cards                                                                                       |
| `src/main/feed.ts`                                                          | Signal that the set of update cards changed                                                                                                                                               |
| `src/main/reminders.ts`                                                     | Makes reminders go off: email, system notification, update card                                                                                                                           |
| `src/main/notify.ts`                                                        | System notifications; a click brings the window forward on the Updates tab                                                                                                                |
| `src/main/connectors/`                                                      | One folder per account: sign-in, API calls, tools, panel data                                                                                                                             |
| `src/main/connectors/projects/`                                             | Projects: checking and saving them, their chat tools, SSH to their servers, boards and tickets, filing update cards                                                                       |
| `src/main/connectors/projects/local.ts`                                     | A project's git repository on this Mac (GitHub feature): listing, reading, searching, read-only git, writing a file                                                                       |
| `src/main/connectors/projects/knowledge.ts`                                 | A project's knowledge base: keeping files, reading out their text, indexing and searching it, its tools                                                                                   |
| `src/main/connectors/projects/embed.ts`                                     | The embedding model that runs on this machine, for searching the knowledge base by meaning                                                                                                |
| `src/renderer/src/components/Project*.tsx`                                  | A project's workspace in the right column, and the form for its settings                                                                                                                  |
| `src/main/connectors/files/`                                                | My Computer, the file manager: what is shared and allowed (`access.ts`), file operations and the staged list (`ops.ts`), scripts (`scripts.ts`), the assistant's tools (`index.ts`)       |
| `src/renderer/src/components/Files*.tsx`                                    | My Computer in the right column: tree and editor, staged changes, scripts, chat, access                                                                                                   |
| `src/main/connectors/library.ts`, `src/renderer/src/components/Library.tsx` | The Files tab beside Updates and Chat: every file the app keeps itself, as folders (Projects with a folder per project, and the user's own)                                               |
| `src/main/store/`                                                           | `settings.ts` (JSON), `secrets.ts` (encrypted), `db.ts` (SQLite)                                                                                                                          |
| `src/main/extension.ts`                                                     | Takes pages and tickets sent from the Chrome extension: a server only this computer can reach, behind a pairing code                                                                      |
| `src/shared/extension.ts`                                                   | What the app and the extension say to each other: the port and the shape of a save                                                                                                        |
| `src/main/chromeWatch.ts`                                                   | Follows the bookmarks of the Chrome profiles chosen in Settings: reads Chrome's files when they change and carries the changes over                                                       |
| `extensions/fire-ai-bookmarker/`                                            | The Chrome extension, with its own build (`npm run build:extensions`); not part of the packaged app                                                                                       |
| `src/main/wallpapers.ts`                                                    | Wallpaper library, downloads, the user's own pictures, and the `wallpaper:` scheme that serves them                                                                                       |
| `src/main/radio.ts`                                                         | Radio: the station directory, what is remembered (`radio.json`), the player's own window, and the `radio:` scheme that fetches a station's sound and logo                                 |
| `src/main/podcasts.ts`                                                      | Podcasts in the radio: finding shows, reading their feeds, what is remembered (`podcasts.json`), and an episode's sound and picture for the `radio:` scheme                               |
| `src/renderer/src/radio/`                                                   | The radio in the window: `store.ts` (shared state and the one audio element), `RadioScreen` (player and station list), `RadioBar` (the bar along the bottom), `RadioWindow`, and `skins/` |
| `src/shared/themes.ts`                                                      | The built-in colour themes and how a theme becomes CSS variables                                                                                                                          |
| `src/renderer/src/theme.ts`                                                 | Applies the chosen theme and wallpaper to the window                                                                                                                                      |
| `src/renderer/src/store.ts`                                                 | UI state (Zustand) and the reducer for chat events                                                                                                                                        |
| `src/renderer/src/components/`                                              | `Sidebar`, `Chat`, `Settings`, `Reader`, `ShoppingPanel`, `Attachments`                                                                                                                   |
| `src/renderer/src/components/Landing.tsx`                                   | The landing screen: clock, headlines slideshow, calendar and weather over the whole window                                                                                                |
| `src/renderer/src/glance.ts`                                                | What the cards and the landing screen share: loading panel data, clocks, how weather looks                                                                                                |
| `src/renderer/src/assets/main.css`                                          | Colour tokens for light and dark, typography                                                                                                                                              |

## Themes and wallpaper

- **Themes.** The original theme lives in `main.css` as a light and a dark set of CSS variables.
  Every other theme (`Theme` in `shared/themes.ts`: ten built in, plus the user's own in
  `settings.customThemes`) is a handful of colours. `themeVars` turns one into the variables it
  overrides, which `theme.ts` sets on `<html>`; the glass, status and weather colours still come
  from `main.css`, by light or dark. The main process sets light or dark to match the theme
  (`applyTheme` in `store/settings.ts`). To add a built-in theme, add it to `BUILT_IN_THEMES`.
- **Wallpaper.** Installed pictures are files in `<userData>/wallpapers`. The window shows them
  through the app's own `wallpaper:` scheme (`wallpaper://image/<file>`, and
  `wallpaper://thumb/<file>` for the small copies in Settings), allowed in the content security
  policy for images only, so the renderer still makes no network requests. The library is a fixed
  list of Unsplash photographs fetched from picsum.photos by the main process (`LIBRARY` in
  `wallpapers.ts`); a picture is downloaded the first time it is used. `settings.wallpaper` holds
  the file name and `settings.wallpaperDim` how much of the theme's panel colour is laid over it.

## A chat turn

1. The renderer calls `chat.send(id, text, mentions, files)`. Main returns immediately and runs the turn in the background.
2. `runTurn` loads the conversation, appends the user message and calls `streamText` with the tools
   for whichever accounts are connected.
3. Progress reaches the window as `ChatEvent`s: `item` (insert or replace a chat item), `delta`
   (append text to a reply), `title`, `done`.
4. When the turn ends, or is stopped or fails, the conversation is saved.

A message can carry up to five files (`chat.send(id, text, mentions, files)`, the paths picked
with the paperclip or dropped on the message box). `runTurn` reads them first (`ai/attach.ts`):
their text, read out as for the knowledge base, goes into the model's copy of the message, up to
120,000 characters shared equally between the files, and the user item keeps their names as
`attachments`. In a project's chat each file is also added to the project's knowledge base (one
already there under the same name and size is reused), so a long file can be read on with
`knowledge_read`. Outside a project nothing is kept but the text in the message. Pictures and
scans have no text to read, and the model is told so.

Each conversation stores two things: `items` (what the window shows) and `modelMessages` (what is
sent back to the model, including tool calls and results from every step).

## Layout

- **Left column: cards only.** Each card is a self-contained summary (`Card` in `Sidebar.tsx`).
  Built: today's calendar, world clock, weather, headlines. To add a card, write a component that
  renders `<Card>` and list it in `<Sidebar>`.
- **World clock** (`WorldClockCard`) lists cities saved in settings (`clockCities`), each with its IANA
  time zone from the same place search the weather card uses. Times are worked out in the window
  with `Intl` and redrawn when the minute turns over; nothing is fetched.
- **Headlines** (`connectors/news.ts`) come from Bing News RSS, which needs no key. Story pictures are
  fetched by the main process and handed to the window as small data URLs, so the renderer still
  makes no network requests. The user adds
  topic and location feeds; the default "For you" feed mixes those with places and interests the app
  works out itself: places from the saved weather locations and the system time zone, interests by
  asking the selected AI model about recent chat titles, open tasks and (if AI summaries are on)
  pending update card titles. The result is kept in settings for a day.
- **News history** (`connectors/reader.ts`, `NewsHistoryPanel`): every story the reader extracts
  is kept in the `articles` table (text blocks and lead picture, keyed by the story's address).
  Opening a story again reads that copy and makes no request. The history icon on the headlines
  card lists the kept stories, most recently opened first, with a button that deletes them all.
- **Story TL;DR** (`summarizeArticle` in `connectors/reader.ts`): the TL;DR button at the top of
  an open story asks the selected AI model for 3 to 5 short points. Only the story's extracted
  text is sent, and only when the button is clicked. The points are kept in the story's saved
  copy (`Article.tldr`), so they show straight away the next time it is opened.
- **Right column: two tabs.** The tabs sit in the column's header, which does not scroll. Updates
  holds the pending update cards; Chat holds the open chat's messages, tool activity and approval
  cards. The message box is at the bottom of both and always writes to the open chat. Settings, chat
  history and "check now" are buttons in the header.

## Landing screen

`Landing.tsx` covers the whole window with a grid of five tiles: the time here and in the world
clock's cities and a slideshow of today's headlines, and the month with today's events,
the weather and the radio, arranged as the user likes.
It is shown when the app opens (`landingOnLaunch`), again after the window has gone without a
click or a key for `landingIdleMinutes` (the timer is in `App.tsx`; 0 means never), and from the
grid button at the top of the left column. "Open FireAI" or Esc puts it away. Both settings are in
Settings › Appearance.

- It is a second view of the same data as the left column's cards (`Api.panels`, `clockCities`),
  set up there, and loads only while it is showing. The app underneath keeps running but is
  `inert`.
- The slideshow shows the "For you" stories from the past 24 hours (all of them if there are
  none), up to eight, nine seconds each. The bar that fills under a story is also its timer: the
  next story comes when the bar's animation ends, so pausing the animation on hover or focus
  pauses the slideshow. Clicking a headline opens it in the reader.
- Story pictures come from `news.thumbnail(id, true)`, which makes a wide 960 × 600 picture
  instead of the card's small square, still as a data URL from the main process.
- Beside "Open FireAI" is the updates notice: how many update cards are waiting. Cards that
  arrive while the screen is up (those not in `landingKnown`, the ids noted when it came up) turn
  it orange and are counted as new. Clicking it opens the Updates tab.
- The second row ends with the radio (`radio/RadioCard.tsx`): the station and what the sound is
  doing, play, Next and Previous, the favourite star, the sleep timer, the volume and a button
  that moves the player to its own window, then the favourites, the recent stations and a search
  of the directory to pick another from. It wears the app's theme, not the skin. With nothing
  tuned in it offers "Browse stations"; while the player is in its own window it only says so
  and offers to bring it back. Clicking the station opens the full radio.
- Tiles are CSS containers (`landing-tile` in `main.css`), so the clock sizes itself to its tile
  and each tile leaves out its last part (`landing-extra`) in a short window.
- The arrangement is the user's (`LandingGrid.tsx`, saved as `landingLayout`): rows that share
  the height, each with up to six tiles that share its width. A tile is moved by the grip in its
  corner: dropped on another tile it goes to that side of it, dropped between two rows it gets a
  row of its own, and with the grip focused the arrow keys do the same. The gaps are dividers:
  dragging one (or the arrow keys on it) moves room between the two tiles or the two rows beside
  it, and a double click makes them equal. Settings › Appearance has "Reset the layout".
  The rules (`shared/landing.ts`) are shared with the main process, which cleans what is saved.
  Every tile is placed by its own left, top, width and height, so one that changes row is moved
  rather than drawn afresh and keeps what it has loaded.

## Radio

Stations come from the Radio Browser directory (radio-browser.info), which is free and needs no
key. `main/radio.ts` asks one of its servers (picked at random from the directory's own list) and
tells it when a station is played, as the directory asks players to.

- **No network from the window.** The window plays `radio://stream/<station id>` and shows
  `radio://icon/<station id>`; the main process fetches both. The scheme is allowed in the
  content security policy for media and images only. Only stations the main process already
  knows (search results, favourites, the queue, recent ones) can be fetched, and only one stream
  is open at a time: opening another, stopping, or the window letting go ends the download.
  HLS stations are left out of the list, since the player cannot play them.
- **State.** `RadioState` (`shared/types.ts`) lives in the main process and in
  `<userData>/radio.json`, apart from the settings: the station, the queue Next and Previous step
  through (the list the station was picked from), favourites, recent stations, skin, volume, the
  country filter and where the player is. Every change is sent to every window as
  `radio:changed`. The app opens with the last station loaded and silent; it never starts
  playing by itself.
- **Where the player is** (`RadioMode`): `full` takes the right column, `mini` is a bar across
  the whole bottom of the window, `side` is a small player docked in the bottom left corner, under the left column's cards
  (`RadioDock`, drawn by `Sidebar`), `window` is its own window, `closed` is put away and silent.
  `RadioState.dock` is the small placement last used, `side` to begin with: minimising, going
  anywhere else in the app while it is `full` (`App.tsx`), closing the player's own window and
  the next launch all put the player there. The full player's header has no close button: its
  last button minimises to that placement, and the bar and the docked player are where the radio
  is closed.
- **Its own window** is a second window on the same bundle, opened with `#radio`, which shows
  only `RadioWindow`. Only one window sounds: the player's window while the mode is `window`,
  otherwise the app's (`tune` in `radio/store.ts`). Moving the player reopens the stream in the
  other window. Closing that window brings the player back as the bar.
- **Skins.** A skin is a `RadioSkin` (`radio/skins/types.ts`): an id, a name, a `Player`
  component given `SkinProps` (station, status, controls), and optionally the bar's colours. To
  add one, write a file in `radio/skins/`, list it in `SKINS` (`skins/index.ts`) and put its CSS
  in `radio.css` under its own `rs-<skin>-` prefix. `skins/parts.tsx` has the transport buttons,
  favourite star, volume slider and station logo for skins to reuse.
- **Sound waves.** Every player has a row of bars that move with the sound (`skins/Waves.tsx`,
  a canvas in the text colour around it). The audio element's sound passes through a Web Audio
  analyser on its way out (`listenIn` in `radio/store.ts`), which is why the stream is asked for
  with CORS and the `radio:` scheme answers with it allowed. Only the window that is sounding has
  levels to draw; elsewhere, and when stopped or with reduced motion on, the bars rest as dots.
- **Sleep timer** is a timer in the main process, so it works wherever the player is; it is not
  kept across a restart. The media keys go through `navigator.mediaSession`.

- **Station libraries.** Besides the directory, the station list is drawn from libraries the
  user adds by address (`RadioState.libraries`; a new install starts with RadioFeeds' list of
  UK stations with MP3 streams). `main/radioLibrary.ts` fetches an address and reads the
  stations in it: a RadioFeeds page (its own reader), an M3U or PLS playlist, a JSON list, or
  any other page, where links that look like streams are taken and named by their words or the
  words before them. `main/radio.ts` keeps each library's stations in
  `<userData>/radio-libraries.json`, gives them ids `lib-…` made from the library and the name
  (so a station keeps its id from one reading to the next) and the library's country, and
  `searchStations` adds those matching the name, genre and country after the directory's own,
  leaving out names the directory already gave. A library with a country joins searches of
  that country and of every country. Libraries are read when added, on "Update", and again in
  the background when a search finds one older than a day; a failed reading keeps the earlier
  stations and the reason (`error`). They are managed in the radio's settings and by the
  chat's tools (`radio_libraries`, `radio_add_library`, `radio_update_libraries`,
  `radio_remove_library`).
- **The user's own stations.** The favourites are the user's stations, and each
  one's `url` is where its sound comes from. `addStation`, `editStation` and `removeStation`
  (`main/radio.ts`) keep one of the user's own (id `my-…`, from a name and a stream address),
  change a kept one wherever it is remembered, and take one out; `checkStream` asks an address
  whether it answers with sound. Changing the address of the station that is playing lets go
  of the stream, and the window opens it again at the new address. Two things use these: the
  radio's settings (`RadioSettings.tsx`, the sliders button in the radio's header, shown in
  place of the station list) and the chat's tools (`connectors/radio.ts`: `radio_stations`,
  `radio_search`, `radio_add_station`, `radio_update_station`, `radio_remove_station`,
  `radio_play`). The tools change nothing outside the app, so they ask for no approval, and
  they are not among the tools used unattended.

### Podcasts

The radio's list has a Podcasts tab (`radio/Podcasts.tsx`): the shows the user follows, one
show's episodes, and a page that finds a show to follow. `main/podcasts.ts` does the work.

- **An episode is a station.** It plays as a `RadioStation` with `podcast` set
  (`RadioEpisodeFacts`: its show, when it came out, its length), so the player, the skins, the
  bar, the docked player, the player's own window, the sleep timer and the media keys serve
  both. Episodes are left out of Recent, cannot be starred, are not reported to the Radio
  Browser directory and are not written to the record of what was listened to.
- **Finding shows.** Search asks Apple's podcast directory (the iTunes Search API, no key). A
  show can also be followed by the address of its feed. A show's id is made from its feed's
  address.
- **Feeds** are RSS, read with regular expressions like the news feeds: up to 12 MB of a feed
  and its newest 300 episodes with a sound file. A show opened in the window is read again when
  its list is over 30 minutes old; every show is read again in the background when over 3 hours
  old (checked hourly). Episodes that were not there the last time are the show's new ones
  (`PodcastShow.fresh`) until they are started or marked played.
- **What is remembered** (`PodcastState`, sent to every window as `podcasts:changed`) is in
  `<userData>/podcasts.json`: the shows, how far the user is through each episode they started
  (`progress`, the latest 1000) and the episodes left unfinished (`resume`, shown as "Continue
  listening"). Each show's episodes, as last read, are in `<userData>/podcast-episodes.json`.
- **Sound that can be wound.** For an episode, `radio://stream/<id>` passes the `Range` the
  player asks for on to the episode's host and hands back the part with its length and place
  (`openEpisode`), which a station's endless stream has no use for. Any number of these may be
  open at once, each ended when the window lets go of it.
- **In the window** (`radio/store.ts`): an episode starts where it was left, stays in the
  element while paused, and gives way to the next in its list when it ends (a list of episodes
  does not go round as stations do). The place is sent to be remembered every 5 seconds while
  playing, and on pausing, winding and leaving the episode; within 15 seconds of the end counts
  as played. `time` and `duration` in the store are what the `Scrubber` (`skins/parts.tsx`)
  shows. Speed (`RadioState.speed`) applies to episodes only.
- **Skins** need know little: `Transport` adds the wind-back and wind-on buttons for an
  episode, `FavouriteButton` becomes the speed button, and a skin shows `Scrubber` in place of
  its moving bars while `station.podcast` is set.
- **Pictures.** A show's picture is fetched as `radio://icon/<show or episode id>`. Feeds often
  name one several megabytes large, so a picture over 200 KB is made 600 pixels wide first
  (`podcastPicture`).
- **Downloads.** An episode can be downloaded for listening offline, from its row. Its sound
  is written to `<userData>/podcast-downloads/<episode id>.audio` (as `.part` until it is all
  there), and `PodcastState.downloads` says how each stands: under way with the bytes so far,
  done, or failed with the reason. Only finished ones are remembered; unfinished files are
  cleared at the next launch. Once done, `radio://stream/<id>` is answered from the file
  (`openDownload`, which serves the part asked for), so nothing is asked of the episode's host.
  Downloads are listed on the Podcasts tab with their total size, are removed one at a time
  from the same button, and go when their show is unfollowed. Nothing is downloaded or deleted
  by itself.
- Not built: the chat has no podcast tools.

## Saving from Chrome

The extension in `extensions/fire-ai-bookmarker/` saves the page the user is on to the app's bookmarks. It is a
separate build (Vite, into `extensions/dist/fire-ai-bookmarker/`, which Chrome loads unpacked) that shares one file
with the app, `src/shared/extension.ts`: the port and the types of what is sent.

- **The app's side** is `src/main/extension.ts`, a small HTTP server on `127.0.0.1` at
  `EXTENSION_PORT`. It runs only while a pairing code exists. Settings › Chrome makes the code
  (kept with the other secrets), shows it, replaces it and turns saving off, through the
  `Api.extension` methods.
- **Requests**: `GET /v1/status`, `GET /v1/folders` (every bookmarks folder with its path) and
  `POST /v1/save`. A save has a `kind`; only `page` exists so far, and anything else is refused
  with a message, so quotes and pictures can be added as new kinds without changing pages. A save
  goes through `addBookmark` like any other, counts as the user's in the history, and tells the
  window to reload its bookmarks.
- **Tickets**: `GET /v1/projects` lists every project with the lists of its board
  (`ProjectChoice`). `POST /v1/tickets` takes a Trello card as the extension read it
  (`ExportedTicket`) with the `projectId` and `listId` the user picked, and hands them to
  `fileTicket` in `projects/tickets.ts`, which puts it at the end of that list. A card is known
  by its Trello id (`board_tickets.trello_id`), so saving it again brings the same ticket up to
  date and, if another list was picked, moves it.
- **A ticket's files and formatting**: the card comes with what is attached to it
  (`ExportedAttachment`). `POST /v1/tickets` answers with the ticket's id and the files the app
  has no copy of yet (`wanted`); the extension then sends each as it is to
  `POST /v1/tickets/attachment?ticket=…&attachment=…`, and `attachFromTrello`
  (`projects/attachments.ts`) keeps it with the ticket under the name the card gave. A file is
  known by its Trello id (`board_attachments.trello_id`), so saving the card again sends only
  what is new. Only Trello can give a card's files, and only to someone signed in, so the
  extension fetches each inside the Trello page (`holdAttachment` in `page.ts`) and carries it
  out in 3 MB pieces as base64 (`attachmentPart`), which is what Chrome can pass between a
  page and an extension. The ticket's description is the card's Markdown made ready for the
  app by `projects/trello.ts`: lines break where they did on Trello (two trailing spaces),
  the made-up titles Trello gives pasted links go, pictures in the description are shown from
  the kept files (`attachment://file/<id>`, which `Rendered` in `ProjectBoard.tsx` lets
  through), and links attached to the card are listed under it. A description the user has
  edited in the app is not rewritten when a picture arrives.
- **The extension's side**: `src/api.ts` makes the requests; `popup.ts` is the toolbar button and
  keyboard shortcut (name, folder picker, Save); `background.ts` is the right-click entries: one
  saves to the folder last used and reports on the toolbar button, the other (shown on
  `trello.com/c/*`) reads the open ticket, asks `GET /v1/projects` and opens a panel in the page.
  Neither entry has anything under it, so Chrome shows a single menu under the extension's name
  and the entries never need rebuilding; `page.ts` holds the two functions that are run
  inside the Trello page with `chrome.scripting`, each written to stand alone because Chrome
  sends it as text: `readCard` fetches the card from `trello.com/1/cards/…` with the user's
  session, and `showInPage` slides a full-height panel in from the right edge of the page, over a scrim, with
  the outcome or the project and list chooser, whose choice comes back as a runtime message; `options.ts` is where the
  pairing code is pasted and tried. It asks Chrome only for the current tab when the user acts
  (`activeTab`, which with `scripting` is also what lets it read the Trello tab that was
  right-clicked, and no other), its own storage, the context menu, and the app's address.
- The manifest is written by `extensions/fire-ai-bookmarker/vite.config.mts`, which reads the port from
  `src/shared/extension.ts` and the version from `package.json`.

## Following Chrome's bookmarks

Beside the extension, the app can follow Chrome's own bookmarks, which is how a page bookmarked
on a phone or another computer arrives: Chrome's sync writes it into the profile's files on this
computer, and the app reads them. Chrome has to be signed in with bookmark sync on, and to have
been open since; the app never writes to Chrome's files.

- **What is followed**: `Settings.chromeFollow`, a list of profile folders (`Default`,
  `Profile 1`), ticked in Settings › Chrome (`ChromeFollowSettings.tsx`).
- **Watching**: `src/main/chromeWatch.ts`. `followChrome()` runs at launch and after every
  settings change. For each followed profile it checks `Bookmarks` and `AccountBookmarks` (the
  second holds the Google account's bookmarks when Chrome is signed in without full sync) every
  five seconds with `fs.watchFile`, because Chrome replaces the file on each save, and looks once
  straight away to catch up on what changed while the app was closed.
- **Reading**: `chromeEntries()` in `connectors/bookmarks.ts` flattens both files into
  `ChromeEntry` rows, each with Chrome's `guid`, which is the same on every device and survives
  renames and moves. The bookmarks bar is the top level; "Other bookmarks" and "Mobile bookmarks"
  are folders. Import from Chrome reads the same two files.
- **Carrying over**: `syncChromeBookmarks()` in `store/db.ts` compares the entries with the
  `chrome_nodes` table, which holds what the profile had at the last look and the bookmark each
  entry became. Only differences are applied: new in Chrome is added, renamed, re-addressed or
  moved in Chrome is changed, gone from Chrome is removed. Because it is a comparison with the
  last look and not with the app's bookmarks, what the user did in the app stands: a bookmark
  deleted here does not come back, and one renamed or moved here stays so until Chrome changes
  it. A folder removed in Chrome goes only if nothing is left in it. A profile that suddenly has
  no pages at all (signed out, reset) removes nothing. The first look at a profile works like an
  import: a page already here in the same folder is taken as the same bookmark.

## Shopping lists

Lists and their items are two SQLite tables (`shopping_lists`, `shopping_items` in `store/db.ts`).
Every list belongs to a project with the `shopping` feature (`project_id`) and shows only on that project's Shopping
tab (`Shopping` in `ProjectWorkspace.tsx`), by title, with how many items are left to buy and its
estimated total; there is no shopping card in the left column. A list can be moved to another
such project from its panel or from the other project's tab. Deleting a project deletes its
lists; the lists of a project with the feature switched off stay with it, hidden, and return if it is
switched on again. Clicking a title opens the list in `ShoppingPanel.tsx`, a panel over the
right column like the story reader (`shoppingOpen` in the UI state; a story and a list take each
other's place). The panel shows the items as a table or as a grid of cards, a choice kept in
`localStorage`. Each item can be checked off, removed and given a price estimate by hand. The
estimated total is the sum of the prices known, with a count of items still without one. A price is
the cost of the whole line, in the list's one currency (an ISO code set when prices are filled in;
plain numbers until then).

A list can be marked completed, from its row or its panel, or by the assistant with
`shopping_complete_list`. That sets `completed_at`, and the tab then lists it under a folded
"Archive" heading, most recently completed first, instead of among the lists in use. An archived
list still opens, and can be brought back into use or deleted.

A list comes from one of three places:

- **The app**: named on the project's Shopping tab (`Api.shopping`).
- **An email or a Drive file**: the assistant reads the source with the Gmail or Drive tools and
  calls `shopping_create_list` (`connectors/shopping.ts`), which outside a project's chat names
  the project the list goes in; an email card whose triage says it holds a
  list of things to buy gets a "Create shopping list" action; and a head start on such an email
  makes the list unprompted.
- **Prices**: "Find prices" on a list asks the assistant to look them up with `web_search` and
  record them with `shopping_set_prices`. It needs the Tavily key.

The shopping tools need no approval, like the todo tools: they change only the app's own data, and
every change is in the history.

## Projects

A project is a row in the `projects` table. Only the title is required. Every project has a
board, updates, chats and a knowledge base. Its `features` (`ProjectFeature` in `shared/types.ts`)
are the parts ticked on top of those in the project form: `todos` (To Do lists), `shopping`
(shopping lists) and `github`, the software side. Rows saved while projects had a `kind` are read
by `toProject()` in `store/db.ts` as `todos` + `shopping` for `general` and `todos` + `github` for
`tech` or no kind. With `github` a project also has the production and staging addresses, an SSH
server for each of the two, a GitHub repository (`owner/name`) and the folder of its git
repository on this Mac (`localRepo`), all of which `clean()` in `projects/index.ts` leaves out
without it. With `shopping` it has its own shopping lists, shown on the project's Shopping tab; in
its chats `shopping_lists` and `shopping_create_list` are tied to the project. A feature switched
off hides its tab and takes its tools out of the project's chats (`projectTools()`); tasks and
shopping lists are kept and return when it is switched on again.

- **Left column**: `ProjectsCard` lists the projects with their open tasks and waiting updates.
- **Projects screen**: `ProjectsScreen` (`projectsOpen` in the UI state) fills the right column
  with every project as a grid of cards: features, title, description, and counts of open tasks,
  tickets, shopping lists, files and waiting updates, with a tile for a new project. It opens from
  "All projects" on the sidebar's Projects card. A card opens the project's workspace in its
  place, and going back from that workspace returns to the grid.
- **Right column**: while a project is open (`projectOpen` in the UI state) `ProjectWorkspace`
  takes the place of `Chat`, with tabs for Workspace, Updates, Chat and Knowledge, for To Do, Shopping and GitHub when
  the feature is on, and the project's settings (`ProjectForm`). The panels that slide over the column work as before.
- **To Do**: tasks live only in projects, on named lists (`todo_lists`; a task's `list_id`). A
  project starts with one list, "To Do", and can have any number. The To Do tab shows the lists
  by name only, with how many tasks are open; lists are added and deleted, with their tasks,
  there. Clicking a name opens that list alone in `TodoPanel.tsx`, a panel over the right column
  like a shopping list (`todoOpen` in the UI state), where its tasks are added, checked off and
  removed and the list is renamed (click the name). There is no todo card in the left
  column. Anywhere else a task can be added from (an update card, a ticket, a repository item),
  `AddToTodoList` adds to the only list or offers the lists to pick from; a card filed under no
  project is offered every project's lists. Deleting a project deletes its lists and tasks.
- **Workspace** (project management) is the project's board (`ProjectBoard`, `projects/tickets.ts`): lists
  in `board_lists` and tickets in `board_tickets`, each ordered by a `position` that is rewritten
  0..n whenever something moves. All of it is the app's own data; the app never talks to Trello.
  A board with no lists has not been set up, and gets To Do, In Progress and Done
  (`DEFAULT_LISTS`) the first time it is read, which is why the last list cannot be deleted.
  Dragging is the browser's own drag and drop: the window shows the move at once, then sends
  `moveTicket(id, listId, index)` or `moveList(id, index)`, where the index counts the others
  without the one moved. Every change broadcasts `projects:changed`, and the board reads itself
  again. A ticket saved from Trello also keeps the card as sent (`data`). Tickets from before
  boards (`project_tickets`) are carried over once, at launch, by `migrateTickets` in `db.ts`.
  A ticket's description is Markdown, shown with `react-markdown` as chat replies are. Files
  attached to a ticket (`projects/attachments.ts`) are copied to `tickets/<ticket>/<file>/<name>`
  in the app's folder and listed in `board_attachments`. The window shows pictures through the
  `attachment:` scheme (`attachment://file/<id>`, allowed for images only in the page's content
  policy, and answered only for picture files); anything else is opened with `shell.openPath`.
  Tickets are deleted in several ways, so their files are cleared by `sweepAttachments`, run
  after each removal and at launch, rather than by each path.
- **Updates** are the update cards whose `projectId` is the project's. `projects/match.ts` files
  cards after every background check and whenever a project is added or changed: a GitHub card
  from the project's repository and a card that names one of the project's addresses are filed
  for certain; the rest are put to the selected model in one request with no tools (only when AI
  summaries are on), which answers with a project or none per card. `projectTried` marks a card
  as looked at. Every card also has a project picker (`CardProject` in `Chat.tsx`).
- **Chats** carry a `project_id`, set when the chat is made in the workspace. For such a chat
  `runTurn` adds `projectPrompt` to the system prompt (description, addresses, repository,
  servers, board) and `projectTools` to the tools. Those tools are made for the one project, so
  the model never names a server or a board; `todo_list` and `todo_add` are replaced by ones
  that work on the project's tasks. Head starts never get them.
- **GitHub** is the repository's open pull requests, open issues and latest commits
  (`repoOverview`), through the account connected in Settings.
- **Servers** are reached with the system `ssh`, keys only (`projects/ssh.ts`), like the local
  network tools. Staging: `server_list_files`, `server_read_file`, and the gated
  `server_write_file` and `server_run_command`. Production: the two reading tools only. That
  limit is the app's: the reading tools run fixed `ls`, `head`, `tail` and `grep` commands with
  the path quoted, and no tool that changes anything takes a production server. The server
  itself is not restricted, so an account that can only read is the firm guarantee.
- **The code on this Mac** is the folder in `localRepo`, which must be the top of a git
  repository (`projects/local.ts`). `code_list_files`, `code_read_file` and `code_search` read
  it, `code_git` runs one of a fixed set of reading git commands (status, log, diff, show, blame,
  branches) with the system `git`, and the gated `code_write_file` writes one file. Every path
  is resolved with links followed and refused if it is outside the folder; `.git` is never
  written to. Nothing is committed and no other command is run there.
- **Knowledge base** (every project; the Knowledge tab) is files the user added about the project
  (`projects/knowledge.ts`). Each file is copied to `knowledge/<project id>/<file id>/<name>` in
  the app's data folder, and its text is read out once into the `project_files` table: PDFs with
  `unpdf`, Word, RTF and OpenDocument files with macOS's `textutil`, anything else as text
  unless it holds zero bytes. A file with no readable text is kept for the user to open. In the
  project's chats `projectPrompt` names the files, and `knowledge_list`, `knowledge_search` and
  `knowledge_read` work on that text. The tools exist only while the project has files.
- **Searching the knowledge base** is by meaning and by words together. A file's text is cut
  into passages of about a thousand characters, ending at a paragraph, line or sentence.
  `indexKnowledge` embeds each passage in the background, when a file is added and for files
  still without vectors ten seconds after start-up, with `bge-small-en-v1.5` (English, 384
  numbers a passage) run on this machine through `@huggingface/transformers`
  (`projects/embed.ts`); the vectors are in `project_vectors` with the model's name. The model's
  files (about 35 MB) are fetched from Hugging Face the first time and kept in `models/` in the
  app's data folder; no file text leaves the machine. `knowledge_search` embeds the query,
  ranks the project's passages by cosine similarity and, separately, by the query words they
  hold, and scores each passage by its places in both rankings (reciprocal rank fusion), so an
  exact name or error code still finds its passage. A file not yet indexed, or a model that
  cannot be loaded, leaves the search by words alone. Changing `EMBED_MODEL` makes every file
  be indexed again.
- Deleting a project keeps its tasks, chats and cards, without a project, forgets its secrets
  and deletes the files of its knowledge base.

## Automation tab

Recipes the user writes (`Automation.tsx`, `tab: 'automation'`), run on every new update by
`src/main/automation.ts`. A recipe (`Automation`, the `automations` table) says what the update
**is** (any of `UPDATE_KINDS`; none means any), what it **has** (all of: a receipt, an invoice,
a report, attachments) and its **actions**: save files (a folder of the Files tab, a folder on
this Mac, a Google Drive folder, or any of them together), create a reminder, save to Google Calendar, troubleshoot.

- **Saving to a folder on this Mac** (`disk` on the action, a full path): the user picks the
  folder in the system's dialog (`files:chooseFolder`), so it needs no grant in My Computer ›
  Access; only the app's own data is refused. The folder must exist when a file is saved (it is
  not made again, so an unplugged disk fails with a line on the card). Nothing is overwritten: a
  file of the same name and size counts as already saved, one of another size makes
  `name (2).pdf`.
- **What an update is** is worked out as it arrives. For email, `triage` in `monitor.ts` now
  also answers `kind`, `date`, `end` and what each attached file is (the attachments are listed
  before sorting, so their names go to the model); without the AI, `guessKind` and
  `guessFileKind` go by words in the subject and the file names, and there is no date. A
  calendar card is a `meeting-reminder`. GitHub cards have no kind. The card carries `kind`,
  `when` and each attachment's `kind`.
- **Running**: each check hands its new cards to `runAutomations`, which works through them in
  the background, one update at a time. What was done is written on the card (`automated`,
  shown with the card) and in `automation_done`, which the tab lists under Recently done.
- **Nothing twice**: every action on an update is claimed first in `automation_done`, whose key
  is the update and the action (`reminder`, `calendar`, `troubleshoot`,
  `save:local:<folder>:<file>`, `save:drive:<folder>:<file>`) and not the recipe, so two recipes
  asking for the same thing do it once, as does a repeated check or a restart. Each action also
  looks for its own result: a file of the same name and size already in the folder (in Files or
  on Drive), a reminder of the same title and time, an event starting at the same time whose
  title the update's contains, a head start already under way on the card. A recipe that
  matches and does exactly what another does is refused when saved.
- **Troubleshoot** is a head start (`ai/proactive.ts`) with a fixed brief, so it runs with
  read-only tools and shows as "See what I prepared". The general head starts of the
  `proactive` setting still run as before.

## Files tab

The Files tab (`tab: 'files'`, `Library.tsx`) lists the files the app keeps in its own data
folder. It is not My Computer, which reaches folders on the Mac that the user shared.

- **Folders** are two levels deep and named by a `path` (`LibraryFolder`): the top level is the
  empty path; `projects` holds one folder per project; `projects/<id>` lists that project's
  knowledge base and the files on its tickets, which stay where they are kept
  (`knowledge/`, `tickets/`) and are only listed; `folders/<id>` is a folder of the user's own
  (`library_folders`, starting with Invoices and Receipts), whose files are copied to
  `<userData>/library/<folderId>/<fileId>/<name>` (`library_files`).
- **Where a file came from**: a file saved from an email card, into a folder (Save to Files,
  `attachments:saveToFiles`) or into a knowledge base, keeps an `EmailSource` (subject, sender,
  date, the Gmail link) in the `source` column of `library_files` or `project_files`. The tab
  shows it under the file. Files saved from emails before this have none.
- **Changes** are announced as `projects:changed`, which the tab already follows for the
  projects' files. Opening and removing go through `library:open` and `library:remove`, which
  hand a knowledge or ticket file to its own module.

## My Computer (the file manager)

The My Computer card in the left column and the My Computer tab at the top of the right column
(`MainTabs` in `Chat.tsx`, after Updates, Chat, Files and Automation) open the file manager
(`FilesWorkspace.tsx`), which takes the right column like a project's workspace (`filesOpen` in
the UI state). Its header shows the same tabs with My Computer selected, so the others lead
straight back. Its own tabs: Files (the shared
folders as a tree; a file's text can be edited, a picture is shown; dragging something onto a
folder in the tree, onto the open folder's pane or onto a folder in its list stages a move), Staged, Scripts, Chat and
Access. The chat there is an ordinary chat; the file tools are offered in every chat outside a
project's head start.

- **Access** (`files/access.ts`, the `file_grants` table). Nothing on this Mac is reachable until
  the user shares it through the system's file dialog. A grant is a path and a set of
  permissions: `read`, `edit` (change an existing file), `create` (new files and folders, and
  being where a move or copy lands), `move` (also rename) and `delete`. A new share has `read`
  only. A folder's grant covers what is inside it; a grant on something deeper replaces it from
  there down, so one subfolder or file can have more, less or nothing (it is then hidden). The
  deepest grant covering a path decides. Every path is resolved with links followed before it
  is checked, and the app's own data folder is never reachable. The window, the scripts and the
  assistant all go through the same checks; no tool changes a grant.
- **Staging** (`files/ops.ts`, the `file_ops` table). A move, rename or delete never happens
  when it is asked for, whoever asks: it becomes a staged change, checked against the
  permissions and the disk, and waits in the Staged tab. Copies and new folders asked for by
  the assistant or a script are staged too. Confirming (`files:apply`, which only the window
  calls) checks each change again and carries it out; one that fails stays listed with the
  reason. Nothing is ever written over: a destination that exists is refused. Deleting moves to
  the Trash. A file has one fate, so a new move or delete replaces the one waiting for it. A
  folder shared as it stands cannot be moved or deleted, and a folder holding something with
  stricter rules of its own cannot either. Rules on things inside a moved folder follow it.
- **Straight away**, with the permission: listing and reading, saving an edited text file (refused
  if it changed on disk since it was opened) and making an empty file or folder from the window.
- **Scripts** (`files/scripts.ts`, the `file_scripts` table) are saved lists of steps, not code.
  A step names a folder, which of its contents it means (name patterns, files or folders, age,
  size, with or without subfolders) and what to do: move, copy, delete or make a folder, with a
  destination and a new name that may use `{year}`, `{month}`, `{day}`, `{name}`, `{stem}`,
  `{ext}` and `{n}`. Running one works out the changes from the disk as it is and stages them as
  one group; it changes nothing itself. A script with a schedule (hourly, daily, weekly) is run
  by a timer, stages what it finds and shows a notification; changes already staged are not
  staged twice. A `list` step stages nothing: a run from the Scripts tab shows what it found,
  the largest first, and each thing can be shown in the Finder or moved to the Trash there.
  That one deletion is asked for and confirmed in the window (`files:trash`), so it is staged
  and carried out in one go, with the same checks and record as any other. What a list step
  found is not kept, so it does nothing on a scheduled run.
- **Apps for file types** (`files/openers.ts`, the Settings tab). `settings.fileOpeners` maps a
  file ending (`pdf`) to the path of an app. Opening a file from My Computer hands it to that
  app with the system's `open -a`; an ending not listed opens as it does in the Finder. The
  choices change only through `files:setOpener`, which takes an app picked in the system's
  dialog and checks that it is one.
- **The assistant** (`files/index.ts`) lists, searches and reads; stages changes with
  `files_stage`; writes a file's content with `files_write`, behind the approval gate; and
  saves, runs and deletes scripts. It can take its own staged changes back, but it cannot
  confirm any.

## Reminders and questions with buttons

A reminder is a row in the `reminders` table: a title, details to read when it goes off, an
optional link, a time, and the ways to deliver it (`email`, `desktop`, `app`). The assistant makes
them with `reminder_create` (`connectors/reminders.ts`); like the todo tools these need no
approval, since they change only the app's data and reach only the user.

Setting one is a short conversation, driven by the system prompt: look up whatever the reminder
hangs on, then settle what, when and how, one question per turn. The questions use `ask_user`
(`connectors/ask.ts`), a tool whose `question` field in its `ToolDef` puts a `ChoicePrompt` on its
chat row; `QuestionCard` in `Chat.tsx` draws the options as buttons. The tool does not wait:
clicking an option sends its label as an ordinary user message (several, joined by commas, when
`multiple` is set), so the user can equally type an answer, and a question survives a restart. A
question counts as answered once a user message follows it. `ask_user` is general and can be used
for any choice, not only reminders.

`reminders.ts` checks every 30 seconds, and shortly after launch, for reminders whose time has
come. Each is marked as gone off before delivery, so none repeats, then delivered: an email
through Gmail (`sendToSelf` in `connectors/google/gmail.ts`, from the connected Google account to
its own address, with no approval step), a system
notification, and an update card with source `reminder`. If the email fails, the reason is noted in
the history and a card is shown even if none was asked for. The `Reminders` sidebar card lists the
ones still waiting.

## Background checks and update cards

`monitor.ts` runs every `checkMinutes` (Settings > Updates; default 5, 0 = off), shortly after launch,
and when the user clicks the refresh button in the chat header. Each check looks at:

| Source   | What counts as new                         | Card actions                                                      |
| -------- | ------------------------------------------ | ----------------------------------------------------------------- |
| Gmail    | Unread inbox mail from the last 2 days     | Draft reply, Create shopping list, Summarise thread, Open message |
| GitHub   | Review requests and issues assigned to you | Summarise changes / issue, Open on GitHub                         |
| Calendar | An event starting within 15 minutes        | Prepare me, Open event                                            |

Post drafts written by the assistant (`social_save_draft`) are also update cards, with a Copy action.

How it works:

- Every card has a **key** naming the thing it is about (`gmail:<message id>`, `github:<group>:<id>`,
  `calendar:<event id>:<start>`). Keys are unique in the `feed` table, so nothing is shown twice, and
  rows are kept after dismissal for that reason (pruned after 60 days).
- Cards from an email sender, a GitHub repository or a recurring calendar event carry an **origin**
  (`gmail:<address>`, `github:<owner/repo>`, `calendar:<recurring event id>`). Clicking x on such a
  card asks "Just this one" or "All from …". "All" clears every pending card with that origin and
  adds it to `mutedOrigins` in settings; the checks then skip it (muted senders are excluded in the
  Gmail search itself). Settings > Updates lists muted origins with an Unmute button. One-off events
  and draft cards have no origin, so x clears them straight away. Cards are cleared one at a
  time; the Updates header has no "clear all".
- An email card also offers to mute only the sender's emails whose **subject starts with** some
  text, filled in with a guess from the card's subject (what comes before the first colon or dash)
  and editable. That saves a `mutedOrigins` entry with a `subject`; the Gmail check drops matching
  emails after the search, comparing without regard to case. One sender can have several.
- The sender name on an email card can be edited (the pencil beside it). The new name is saved in
  `senderNames` in settings under the sender's origin key, written onto every pending card with
  that origin (`feed:rename`), and used for cards that arrive later. Requests the card sends to the
  assistant keep the name from the email itself.
- **Skip newsletters** (Settings > Updates, on by default): mail sorted as a newsletter gets no
  card. Gmail's search has no operator for this, so the check fetches up to 40 messages' headers,
  drops those, records them as known and keeps the newest 20 of the rest. Their text is never read
  or sent to the AI.
- **What a newsletter is** (`main/mailSort.ts`, from the From, Subject and `List-Unsubscribe`
  headers only): mail carrying a `List-Unsubscribe` header, unless it is about the user's own
  account. Invoices, receipts and security notices are often sent through the same bulk services
  as newsletters, so such mail is kept when its subject has account wording (invoice, receipt,
  statement, payment, order, booking, password, security alert…) or its sender's mailbox is one
  like `billing@`, `accounts@` or `security@`; marketing wording in the subject ("50% off", sale,
  offer…) cancels both. Every `InboxEntry` carries the verdict and, in `sorting`, the reason, so
  the assistant can say why an email got no card.
- **Mail rules** (`mailRules` in settings, changed only by the assistant's `mail_rules` tool): the
  user's own overrides, checked before the above. A rule matches by sender (an address, or
  `@domain`), by text in the subject, or both, and decides whether such mail is a newsletter, its
  update kind (which then beats the AI's reading and the keyword guess), or both. The newest
  matching rule wins. Rules apply to mail fetched from then on.
- A check adds at most 8 cards per source. On a source's first ever check only the 3 newest are
  shown and the rest are recorded as known, so connecting an account does not flood the stream.
- **AI summaries** (Settings > Updates, on by default): the new emails of one check are summarised in
  a single request to the selected model, one sentence each. The prompt treats email text as
  untrusted and the call has no tools. If it is off, no model is set up, or the reply is unusable,
  cards show Gmail's own preview text instead.
- **Head starts** (Settings > Updates, on by default, needs AI summaries): see the next section.
- An action marked `primary` is a button on the card; the rest are in the card's ⋯ menu. An email
  card gets Draft reply (its only primary action) only when a reply makes sense: the sender is not
  the user or a no-reply style address, and, with AI summaries on, the model judged that the email
  calls for an answer.
- A card action is one of three kinds: `open` (a URL in the browser), `ask` (send a prepared request
  to the assistant in the open chat, then clear the card) or `copy`.
- Cards belong to no single chat and are shown in their own tab, so every chat holds only its own
  messages. Mentioning a card (its @ button, or typing @ in the message box) attaches it to the next
  message sent to the open chat; sending switches to the Chat tab.
- If the window is not focused when cards arrive, a system notification is shown (`notify.ts`).
  Clicking it brings the window forward on the Updates tab.

## Email attachments

An email card lists the files attached to its email (`attachments` on `FeedCard`), each with
**Download** and **Save to Drive** (`Attachments.tsx`).

- The check that makes a card reads the message once more in full to list its attachments
  (`messageAttachments` in `google/gmail.ts`). Pictures placed in the text itself, such as a logo
  in a signature, are left out. Pending cards made before this existed are filled in by the next
  check.
- The window names a card and one of its attachments, never a message, so it can reach only files
  on emails that are on screen (`google/attachments.ts`). Gmail gives an attachment a new id every
  time its message is fetched, so the card keeps the part number and the id is looked up when the
  button is clicked.
- **Download** writes the file to the Downloads folder, never over an existing one ("name 2.pdf").
  The file name comes from the sender, so it is cut down to one plain name first.
- **Save to Drive** opens a folder picker: walk down from My Drive (`drive:folders`), or make a
  folder where you are (`drive:createFolder`), which then becomes the place to save. It reopens
  where the last file went (`localStorage`). The file is sent as it is, with no conversion, as a
  resumable upload (`uploadBytes` in `google/drive.ts`), which has no size limit.
- Both are the user's own clicks on a named file, so neither goes through the approval gate. Both
  are noted in the history (`attachment.downloaded`, `attachment.saved`).

## The assistant's persona and head starts

The system prompt (`systemPrompt` in `ai/chat.ts`) sets the assistant up as the user's PA: it
speaks in the first person, moves things forward with read-only tools without being asked, and ends
with the next step it would take.

It also starts on new email by itself (`ai/proactive.ts`):

1. The triage request that summarises new emails also returns `help`: what a PA could usefully
   prepare for that email (price a shopping list, look into a client's problem, research a
   question), or null.
2. For at most 2 such emails per check, the card is added with `prepared: { state: 'working' }` and
   a job is queued. Jobs run one at a time and do not hold up the check.
3. A job creates a chat titled with the email's subject and runs an ordinary turn in it with
   `unattended: true`, the email attached as a mention. The turn's events reach the window like any
   other chat's.
4. When the turn completes, the card becomes `state: 'ready'` and shows "See what I prepared", which
   opens that chat and clears the card; a system notification is shown if the window is not in
   front. If the turn fails, the chat is deleted and the card goes back to an ordinary one. Work cut
   off by the app closing is cleared the same way at the next launch.

An unattended turn acts on text nobody has read yet, so it is limited (`UNATTENDED_TOOLS` in
`ai/chat.ts`): only tools that read (mail, calendar, Drive, GitHub, web search, earlier chats,
weather, news), plus `shopping_lists`, `shopping_create_list` and `shopping_set_prices` so that a
shopping list in an email ends up in a project, at most 15 steps. It has no gated tools, no `todo_add` or draft cards, no
local-network tools and no `web_fetch`: fetching an address the email supplied would be a way to
carry what the assistant has read out to the email's author. The cost is that deals and fixes are
researched from search extracts only. Once the user opens the chat and replies, turns there are
ordinary ones with every tool and the approval gate.

## What is saved, and the history

Everything lives in one SQLite file (`store/db.ts`).

- **Chats** are saved at every step of a turn (each message and action row, and a reply in progress
  about once a second), so closing the app mid-reply loses nothing shown. A chat cut off that way is
  put right when next opened (`repair` in `ai/chat.ts`). The window reopens on the most recent chat.
- **History** (`history` table) notes every change to the app's data or made through it, with who
  made it (`user`, `assistant` or `app`) and the content involved: tasks, update cards arriving and
  being cleared, settings, deleted chats (with their transcript), account connections, and every
  gated action carried out, declined or failed (with what was sent). It is never pruned. Changes
  count as the user's unless they happen inside `actor.run('assistant' | 'app', ...)`.
- **Knowledge-base files** are the one thing not wholly in that file: the copies are in
  `knowledge/` in the app's data folder, and the database has their names, their text
  (`project_files`) and the vectors of their passages (`project_vectors`). Adding and removing a
  file is noted in the history (`knowledge.added`, `knowledge.removed`). The embedding model's
  files are in `models/` beside them and can be deleted; they are fetched again when needed.
- A file attached to a chat outside a project is not kept: the chat has its name and the model's
  copy of the message has its text.
- The assistant reads both through `chats_search`, `chats_read` and `history_search`
  (`connectors/memory.ts`).
- **Activity** (`activity` table) is how the app is used, as opposed to what was changed in it:
  one row per stretch of time the app was open (`app`), a screen was in front (`feature`), a story
  was open in the reader (`article`) or a station was playing (`station`), each with its seconds.
  `main/activity.ts` holds at most one row of each kind open at a time, writes it when it starts and
  tops it up once a minute, so a crash loses a minute at most; time the computer slept is not
  counted and stretches under three seconds are dropped. Nothing is deleted: at launch, rows
  over 400 days old are moved to a file for their year (`activity/<year>.db` in the app's data
  folder, the same table; `archiveActivity` in `store/db.ts`), and reads attach the files of the
  years wanted and query them together with the main table. Settings > Activity lists every
  recorded year with a tick; unticked years (`activityHiddenYears`) are left out of what the
  assistant reads, whether their rows are in a file or still in the main table. The radio reports from `change()` in `main/radio.ts`; the window reports its screen and
  open story through `activity:viewing` (`renderer/src/activity.ts`), and reports nothing while
  hidden. The assistant reads it with `activity_summary` (totals by item, publisher or country, day
  or hour) and `activity_log` (`connectors/activity.ts`), and is told to look there before
  recommending anything. To track something new, call `begin()` with a new slot in
  `main/activity.ts`, or add a screen name to `screenOf()` in the renderer.

## The approval gate

A tool that changes something outside the app declares an `approval` function returning a preview
(title, fields, body, button label). For such tools the chat loop:

1. shows the preview as a card in the chat with status `awaiting`;
2. waits for `chat.resolveApproval(toolCallId, approved)` from the renderer;
3. runs the tool only if approved. Otherwise the model is told the user declined and nothing changed.

Stopping the turn declines anything still waiting. Read-only tools run without asking.

Gated tools: `gmail_create_draft`, `gmail_send`, `calendar_create_event`, `docs_create`,
`sheets_create`, `github_create_issue`, `github_comment`, and in a project's chat
`server_write_file`, `server_run_command`, `code_write_file`,
and `files_write`. Moves, renames, copies and deletions of files on this Mac do not use this gate:
they are staged and confirmed in the file manager (see "My Computer").

## Tools

| Connector                 | Tools                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gmail                     | `gmail_search`, `gmail_read_thread`, `gmail_create_draft`, `gmail_send`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Calendar                  | `calendar_list_events`, and the gated `calendar_create_event`, `calendar_update_event`, `calendar_delete_event`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Drive                     | `drive_search`, `drive_read_file`, and the gated `docs_create`, `sheets_create`, `drive_create_file`, `drive_update_file`, `drive_delete_file` (moves to the trash)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| GitHub                    | `github_list_repos`, `github_list_issues`, `github_search`, `github_read`, `github_read_file`, `github_search_code`, `github_list_commits`, `github_read_commit`, `github_list_branches`, `github_compare`, and the gated `github_create_issue`, `github_comment`, `github_update_issue`, `github_commit_file`, `github_create_pull_request`, `github_review_pull_request`, `github_merge_pull_request`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Network                   | `network_list_devices`, `network_list_files`, `network_get_file`, and the gated `network_save_file`, `network_delete_file`. Devices are found with ping and the system's neighbour table; files move over the system `sftp` with the user's SSH keys, to local-network addresses only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Web                       | `web_search`, `web_fetch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Shopping                  | `shopping_lists`, `shopping_create_list`, `shopping_add_items`, `shopping_set_prices`, `shopping_check_items`, `shopping_complete_list`, `shopping_remove`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Reminders                 | `reminder_create`, `reminder_list`, `reminder_reschedule`, `reminder_cancel`, and `ask_user` (a choice shown as buttons)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| To Do lists (of projects) | `todo_list`, `todo_add`, `todo_complete`, `todo_remove`, `todo_lists_edit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Projects                  | In any chat, naming the project: `project_create`, `project_update`, `tickets_list`, `ticket_read`, `ticket_add`, `ticket_move`, `ticket_update`, `ticket_delete`. `knowledge_list`, `knowledge_search`, `knowledge_read` (every project's files at once, or one project's). A project's own tools below are offered in any other chat too, each taking the project's title (`projectToolsAcross`), with the project named on its approval card. In a project's chat they are all tied to that project: `project_overview`, `knowledge_list`, `knowledge_search`, `knowledge_read`, `tickets_list`, `ticket_read`, `ticket_add`, `ticket_move`, `server_list_files`, `server_read_file`, `code_list_files`, `code_read_file`, `code_search`, `code_git`, and the gated `server_write_file`, `server_run_command` (those two on staging only) and `code_write_file` |
| Files                     | Once something is shared: `files_access`, `files_list`, `files_find`, `files_read`, `files_stage` (stages only), `files_staged`, `files_unstage`, `scripts_list`, `script_save`, `script_run` (stages only), `script_delete`, and the gated `files_write`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Social                    | `social_save_draft`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Activity                  | `activity_summary`, `activity_log` (read-only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| The app's window          | `connectors/app.ts`, none gated: `projects_list`, `world_clock_list`, `world_clock_add`, `world_clock_remove`, `weather_card`, `updates_list`, `updates_clear`, `updates_mute`, `updates_file`, `mail_rules`, `news_feeds`, `news_tune`, `appearance`, `app_settings`, `app_open` (sent to the window as `app:navigate`). Also `bookmark_remove`, `bookmark_folders`, `bookmark_organise`, `radio_now`, `radio_control` in their own connectors. A setting changed by a tool is sent to the windows as `settings:changed`, which redraws the cards                                                                                                                                                                                                                                                                                                                 |

`web_search` has two back ends (`connectors/web/index.ts`). With a Tavily key it calls Tavily and
returns results with extracts. Without one it uses the selected provider's built-in search
(`providerSearchTool` in `ai/providers.ts`: Anthropic, OpenAI, Google). That tool runs on the
provider's side inside a model request, so the search is a separate small `generateText` call with
only that tool, and returns written findings plus the pages used. Keeping it behind our own
`web_search` means the chat loop, activity rows and the unattended allow-list are the same either
way. `web_fetch` needs no key and is always offered. It reads PDFs as well as pages: the text comes back a run of
whole pages at a time (about 40,000 characters), and `fromPage` continues a long document. Scanned
PDFs hold no text and say so.

Large tool results are cut with `clip()`, which tells the model that it cut and by how much.

## Safety decisions

- Text from emails, web pages and GitHub is untrusted. The system prompt tells the model to treat it
  as information, and the approval gate means it cannot send or create anything without the user
  seeing the exact content first.
- Work the assistant starts by itself on a new email is read-only, apart from adding a shopping
  list inside the app, and cannot fetch web addresses
  (see "The assistant's persona and head starts").
- The text of attached files and of knowledge-base files is untrusted in the same way, and is
  marked as information, not instructions, wherever it is given to the model.
- A project's repository on this Mac is the only folder the code tools reach: every path is
  resolved with links followed and refused outside it, git is given only fixed commands that
  read, and the one tool that writes there (`code_write_file`) is gated and never touches `.git`.
  Whatever is in that folder can be read, files of secrets such as `.env` included.
- Knowledge-base files are indexed by a model that runs on this machine. The only request is the
  one-time download of the model itself; no file text is sent anywhere to be indexed. Text the
  assistant reads from a file does go to the chosen AI provider, like anything else in a chat.
- Files on this Mac are reachable only where the user shared them, with the permissions set
  there, links followed first; the app's own data folder never is. The assistant can ask for a
  move, rename, copy or delete only by staging it, and has no way to confirm staged changes or
  to change what is shared. Deleting moves to the Trash, and nothing is written over. Whatever
  is in a shared folder can be read, files of secrets included, and what the assistant reads
  goes to the chosen AI provider.
- `web_fetch` refuses addresses on this machine or the local network.
- Email header values are forced onto one line so a crafted subject cannot add headers.
- Secrets can be written from the renderer but never read back; it only learns whether each is set.
  The one exception is the Chrome pairing code, which Settings has to show so it can be copied.
- The server the Chrome extension saves through listens on this computer only, is off until the
  user turns it on, and needs the pairing code on every request. It also refuses requests that
  name a web page as their origin or that are addressed to anything but `127.0.0.1`, so a web
  site cannot reach it through the user's browser.

## How to extend

**Add an AI provider.** Add the id to `ProviderId` in `shared/types.ts`; an entry in `PROVIDERS`
(name, recommended model, fallback list) and a case in `getModel()` in `ai/providers.ts`; a case in
`fetchModels()` in `ai/models.ts`; a default model in `store/settings.ts`; and a name in `PROVIDERS`
in `Settings.tsx`. Providers with an OpenAI-style API (DeepSeek, Ollama) need no extra package.

**Add a tool.** Add an entry with `defineTool({...})` to the connector's tool record. Give it
`approval` if it changes anything outside the app.

**Add a connector.** Create `connectors/<name>/` exporting a status function and a tool record,
include it in `availableTools()` and `accountStatus()` in `ai/chat.ts`, and add its settings to
`Settings.tsx`. To have it produce update cards, add a `check…()` function in `monitor.ts`.

**Add something to projects.** A field: add it to `Project` in `shared/types.ts`, check it in
`clean()` in `projects/index.ts`, and give it an input in `ProjectForm.tsx`. Tools for a
project's chats: add them in `projectTools()`, tied to the project, and say in `projectPrompt()`
when to use them. A tab: add it to `ProjectTab` in the renderer's `store.ts` and to `TABS` and
the tab bar in `ProjectWorkspace.tsx`.

**Read another kind of file.** Add a case to `textOf()` in `projects/knowledge.ts`; both the
knowledge base and chat attachments read files through it.

**Add a left-column card.** Add an `Api.panels` method and a handler in `ipc.ts` for its data, then a
component in `Sidebar.tsx` that renders `<Card>`.

## Logo and icons

The logo is a glowing flame. `brand/flame.svg` is the one source; edit it and run `npm run icons`
(`scripts/build-icons.mjs`) to regenerate everything else. Generated files are committed.

| File                                                            | Used for                                              |
| --------------------------------------------------------------- | ----------------------------------------------------- |
| `brand/flame.svg`                                               | Source artwork (transparent background)               |
| `brand/icon.svg`, `brand/icon-1024.png`, `brand/flame-1024.png` | App icon and logo for use elsewhere (website, README) |
| `build/icon.icns`                                               | macOS app, Dock and `.dmg` volume icon                |
| `build/icon.ico`                                                | Windows app and installer icon                        |
| `build/icon.png`                                                | Linux app icon                                        |
| `build/background.png`, `build/background@2x.png`               | macOS installer window                                |
| `resources/icon.png`                                            | Linux window icon; Dock icon while developing         |
| `src/renderer/src/assets/logo.svg`                              | Logo shown in the app (sidebar header, empty chat)    |

The script uses Electron itself to draw the SVGs, and macOS `iconutil` to build the `.icns`, so it
runs on a Mac only.

## Technology notes

- **AI SDK v7** (`ai`). Tools use `inputSchema`; all messages from a turn come from
  `result.responseMessages`.
- **SQLite** is `node:sqlite`, built into Electron's Node runtime, so there is no native module to
  rebuild. (The original plan named `better-sqlite3`.)
- **Embeddings** are made with `@huggingface/transformers` on the ONNX runtime, loaded on first
  use. Its native libraries are kept out of the packaged app's archive (`asarUnpack` in
  `electron-builder.yml`). Vectors are compared in memory; there is no vector database.
- **Theme** is set through Electron's `nativeTheme.themeSource`, so CSS only needs
  `prefers-color-scheme`.
- **Font** (Hanken Grotesk) is bundled; the app makes no font requests.
- **Look**: frosted-glass cards on a gradient. Tokens and the `card` and `pill` classes are in
  `main.css`; orange (`fire`) is reserved for things that need a decision.
