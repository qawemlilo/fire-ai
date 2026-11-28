# FireAI

FireAI is a personal AI assistant for the desktop. It chats with the AI provider of your choice and works across
your own accounts: Gmail, Google Calendar, Drive, GitHub, the web, and draft posts for X and Instagram.
Projects gather a piece of work in one place: its tasks, chats, a kanban board of tickets, servers, the code on your Mac and
a knowledge base of files the assistant can search. Files can also be attached to any chat message.

Built with Electron, React, Tailwind CSS and the Vercel AI SDK.

## Run it

```bash
npm install
npm run dev        # development, with hot reload
npm run build      # typecheck and build into out/
npm run build:mac  # package a macOS app into dist/
npm run update:app # build this code and replace the FireAI in /Applications with it
npm run icons      # regenerate the logo and icon files from brand/flame.svg
npm run build:extensions # build the Chrome extension into extensions/dist/fire-ai-bookmarker/
```

Requires Node 22 or newer. The first time a file is added to a project's knowledge base the app
downloads a small embedding model (about 35 MB) that it then runs locally. Then open **Settings** in the app (bottom left) and add an AI provider key.
Account setup is described in [docs/setup.md](docs/setup.md).

## Documentation

| Doc                                          | What it covers                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| [docs/setup.md](docs/setup.md)               | Getting keys and connecting each account                                |
| [docs/architecture.md](docs/architecture.md) | How the code is organised, and how to add a provider, tool or connector |
| [docs/knowledge-base.md](docs/knowledge-base.md) | How a project's files are indexed and searched, and how the AI uses them |
| [docs/status.md](docs/status.md)             | What is built, what has been tested, what is next                       |

These docs are updated in the same change as the code they describe.
