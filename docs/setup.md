# Setup

Everything is configured in the app under **Settings** (bottom of the left column). Keys and tokens are
encrypted with the macOS keychain and never leave the main process, except to the service they belong to.

## 1. AI provider (required)

Pick a provider, paste an API key and choose a model.

| Provider           | Default model     | Key from                                             |
| ------------------ | ----------------- | ---------------------------------------------------- |
| Anthropic (Claude) | `claude-opus-5-5` | console.anthropic.com                                |
| OpenAI             | `gpt-5`           | platform.openai.com                                  |
| Google (Gemini)    | `gemini-2.5-pro`  | aistudio.google.com                                  |
| DeepSeek           | `deepseek-chat`   | platform.deepseek.com                                |
| Ollama (local)     | `llama3.3`        | No key. Ollama must be running at the address shown. |

The **Model** list shows the models available for the selected provider, with the recommended one
marked and listed first:

- With an API key saved, the list is fetched from the provider, so it shows what your account can use.
  For Ollama it shows the models installed on your machine.
- Without a key, or if the provider cannot be reached, a short built-in list is shown with a note
  saying why.
- You can also type any other model name under the list.

The recommended models for OpenAI, Google and DeepSeek are starting points set in
`src/main/ai/providers.ts`; if a provider retires one, it simply stops being marked. The model must
support tool calling for account features to work.

## 2. Google: Gmail, Calendar, Drive, Docs, Sheets

Google requires you to sign in through an OAuth client that you own.

1. Go to console.cloud.google.com and create a project.
2. Under **APIs & Services > Library**, enable: Gmail API, Google Calendar API, Google Drive API.
3. Under **OAuth consent screen**, choose **External**, fill in the app name and your email, and add
   yourself as a test user.
4. Under **Credentials > Create credentials > OAuth client ID**, choose application type **Desktop app**.
5. Copy the client ID and client secret into Settings, then click **Connect Google**. Your browser
   opens for sign-in and returns to the app when done.

Notes:

- While the consent screen is in **Testing** mode, Google expires the sign-in every 7 days and you
  must reconnect. To avoid this, click **Publish app** on the consent screen. For personal use you do
  not need verification; you will see an "unverified app" warning once when signing in.
- Permissions requested: read, draft and send mail (`gmail.modify`); read and create calendar events
  (`calendar.events`); read, create, edit and delete Drive files (`drive`). If you
  connected before the app could edit and delete Drive files, disconnect and connect again.

## 3. GitHub

Either of these works:

- **Personal access token (quickest).** Create one at github.com/settings/tokens with access to the
  repositories you want, including issues and pull requests (classic scope: `repo`). Paste it in
  Settings. It is checked immediately. Reading commits, branches and diffs needs a fine-grained
  token's **Contents** and **Metadata** set to read-only, or the classic `repo` scope. Organisation
  repositories may also need the organisation to approve the token.
- **OAuth app with device flow.** Register an OAuth app at github.com/settings/developers, tick
  **Enable Device Flow**, and paste its client ID. Click **Connect GitHub** and enter the code shown.

## 4. Web search

With Anthropic, OpenAI or Google as the AI provider, web search works as soon as that provider's
API key is set: the assistant uses the provider's own search. Each search is an extra request to
the model, and the provider may charge per search.

To use Tavily instead, create an API key at tavily.com and paste it in Settings > Web search.
DeepSeek and Ollama have no search of their own, so they need the Tavily key. Reading a web page
whose address is known needs no key.

## 5. X and Instagram

No setup. The assistant writes posts as draft cards in the chat, checks them against each platform's
length limit, and you copy them out. Posting directly is not built yet; see [status.md](status.md).

## 6. Updates

Once Google or GitHub is connected, the app checks them in the background and shows anything new as a
card in the Updates tab: unread email, review requests, issues assigned to you, and events about to
start. Each card has a button for the action that fits it, such as **Draft reply** on an email that
calls for one, a ⋯ menu with the rest (such as **Open message**), and an × to dismiss it.

Under **Settings > Updates** you can:

- choose how often it checks (every 1, 5, 15 or 30 minutes, or never). The refresh button at the top
  of the chat checks immediately;
- turn **Summarise new emails with AI** on or off. When on, the text of each new email is sent to your
  selected AI model to write a one-sentence summary, which uses some of its quota. When off, cards
  show Gmail's own preview.

The app must be open for checks to run.

## 7. Reminders

Ask in the chat: "Remind me to buy tickets for the South Africa v Australia match". The assistant
looks up what it needs (here, the upcoming matches), asks you to pick with buttons where there is a
choice, asks how long before and how you want to be told, then sets the reminder. Waiting reminders
are listed on the **Reminders** card in the left column, where × cancels one.

A reminder can reach you three ways, in any combination:

- **Desktop notification**: needs notifications allowed for FireAI in macOS System Settings.
- **In-app update**: a card in the Updates tab.
- **Email**: sent through your own mail server. Fill in **Settings > Email reminders**:

  | Field             | What to enter                                                                |
  | ----------------- | ---------------------------------------------------------------------------- |
  | Server, Port      | Your provider's SMTP server, e.g. `smtp.gmail.com`, port 587 or 465          |
  | Username          | Usually your email address                                                   |
  | Password          | Your mail password. Gmail and iCloud need an app password, not the usual one |
  | Send from         | Optional; defaults to the username                                           |
  | Send reminders to | Optional; defaults to the address they are sent from                         |

  Port 465 uses TLS from the start. On any other port the app refuses to send unless the server
  upgrades the connection with STARTTLS. **Send a test email** checks the details straight away.

The app must be running for a reminder to go off (a closed window is fine; a quit app is not). One
that comes due while it is quit goes off at the next launch and says when it was due. If the email
cannot be sent, the reminder appears as a card in the Updates tab with the reason.

## 8. Saving pages and Trello tickets from Chrome

The Chrome extension adds a toolbar button, a keyboard shortcut and a right-click entry that save
the page you are on to the app's bookmarks, and a right-click entry on Trello that saves the
open ticket to a list of one of your projects.

1. Build it: `npm run build:extensions`. The extension is written to `extensions/dist/fire-ai-bookmarker/`.
2. In Chrome open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and
   choose the `extensions/dist/fire-ai-bookmarker` folder. Pin the FireAI button to the toolbar if you like.
3. In FireAI open **Settings › Chrome**, click **Turn on and show the pairing code**, and copy the
   code.
4. The extension's options open by themselves the first time (otherwise right-click its button
   and choose **Options**). Paste the code and click **Save and test**.

To save a page, click the button or press Alt+Shift+S (Option+Shift+S on a Mac), pick a folder and
press Enter. Or right-click the page and choose **Save page to FireAI**, which saves straight to
the folder you used last. The shortcut can be changed at `chrome://extensions/shortcuts`.

To save a ticket, open it on Trello (the address then starts with `trello.com/c/`), right-click
anywhere on it and choose **Save ticket to FireAI**. A panel slides in from the right edge of the
page: pick a project there, then one of its lists (To Do, In Progress, Done, or your own). Escape,
the close button or a click on the dimmed page puts it away. The ticket lands at the end of that list on the project's
**Workspace** tab, with its title, description, labels, due date, members, checklists and
latest comments as they are at that moment. Save it again to bring it up to date; choosing another
list or project moves it there. The projects and lists in the panel are asked of the app at the
moment you choose the entry, so they are always current. Nothing needs a Trello API
key: the extension reads the ticket from the page you are signed in to, and only when you choose
the entry.

FireAI has to be open for a save to arrive. After changing the extension's code, build it again and
click the reload arrow on its card in `chrome://extensions`. **Make a new code** in Settings cuts
off an extension holding the old one; **Turn off** stops the app listening altogether.

## 9. Projects

Click **+** on the Projects card in the left column and give the project a title, the only thing
a project must have. Every project has a Workspace (its board), Updates, Chat and Knowledge. Tick
the features it needs on top of those:

- **To Do** gives it named lists of tasks (the To Do tab).
- **GitHub** is for a software project. It adds the GitHub tab and whichever of the things below
  the project has.
- **Shopping** gives it its own shopping lists (the Shopping tab).

Everything but the title can be added later, from the sliders tab of the project's workspace. The
features can be changed there too: saving with GitHub off removes the project's addresses, servers
and repositories, while the tasks and shopping lists of a project with To Do or Shopping off are
kept, hidden until the feature is ticked again.

- **Servers.** For staging and for production: the host, the account, and the folder the project
  lives in. Sign-in is with an SSH key, never a password: leave **Key file** empty to use your own
  SSH settings and agent, or name a private key such as `~/.ssh/id_ed25519`. **Test sign-in**
  saves the project and tries it. On staging the assistant can read, and write files and run
  commands once you confirm each one. On production it can only list folders and read files. The
  app keeps that limit, not the server, so for a firm guarantee use an account there that can
  only read.
- **Code on this Mac.** The folder of the project's git repository on this Mac, typed as a full
  path or picked with **Choose…**. In the project's chats the assistant can then read and search
  the code and look at its git state and history, for troubleshooting and questions about the
  code, and write a file once you confirm it. It never commits, and it cannot read outside that
  folder. Files there that hold secrets, such as `.env`, can be read like any other.
- **GitHub.** The repository as `owner/name`. It is read with the account from step 3.
- **Project management.** Every project has a board on its **Workspace** tab:
  lists side by side, starting with To Do, In Progress and Done, and tickets in
  them. It is kept in the app and works with no connection. Add a ticket at the foot of a list;
  click one to edit its title and description, change its list, hand it to the assistant, make it
  a task or delete it. The description is Markdown (headings, bold, lists, checklists, tables,
  links, code): write it with the toolbar or by hand, and **Preview** shows it as it reads. Pictures
  and other files can be attached to a ticket with **Attach files**, by dropping them on the open
  ticket, or by pasting a copied picture; the app keeps its own copy (up to 40 MB each, 50 a
  ticket), pictures show as thumbnails and the first one as the ticket's cover on the board, and
  any file opens in its own app when clicked. Attachments on Trello are not brought over. Drag a ticket up and down its list or onto another, and drag a list by its
  heading to reorder the board. Click a list's name to rename it; a board keeps at least one
  list, and deleting a list deletes its tickets. Tickets can also come from Trello (step 8). In
  the project's chats the assistant can read the board, add tickets and move them between lists;
  it cannot change anything on Trello.

Files can be attached to a chat message with the paperclip, or by dropping them on the message
box, five at most. The assistant reads their text with the message. In a project's chat an
attached file is also added to the project's knowledge base.

Every project also has a **Knowledge** tab: add files about the project there (briefs,
specifications, contracts, notes), with **Add files** or by dropping them on the tab. The app
keeps its own copy of each, up to 40 MB a file, and the assistant searches and reads them in the
project's chats. It can read PDFs that hold text, Word, RTF and OpenDocument files, and any
plain-text file; pictures and scanned PDFs are kept but cannot be read by it. The files are searched by meaning as
well as by their words: the first time a file is added the app downloads a small model for that
(about 35 MB, from Hugging Face) and from then on runs it on this Mac, so the files' text is not
sent anywhere to be indexed. Until the download has worked, search is by words only.

New mail, GitHub activity and events are filed under the project they are about. Matching by
repository or by the project's addresses needs nothing; matching by subject uses the AI model
and is on only while **AI summaries** is (Settings > Updates). A good description makes it
better. Any card can be filed by hand with the project picker on the card.

## Where data is stored

`~/Library/Application Support/FireAI/`

| File            | Contents                                 |
| --------------- | ---------------------------------------- |
| `assistant.db`  | Chat history and update cards (SQLite)   |
| `settings.json` | Theme, provider, model names, client IDs |
| `secrets.bin`   | API keys and account tokens, encrypted   |

Deleting this folder resets the app.
