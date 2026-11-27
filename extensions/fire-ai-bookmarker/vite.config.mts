import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Builds the Chrome extension into extensions/dist/fire-ai-bookmarker, the folder Chrome loads.
// Run with: npm run build:extension:fire-ai-bookmarker (or build:extensions for every extension)

const root = import.meta.dirname
const { version } = JSON.parse(readFileSync(resolve(root, '../../package.json'), 'utf8')) as {
  version: string
}

// The port the app listens on, read from where the app defines it. A config file cannot import
// the app's TypeScript, so it is read as text.
const port = /EXTENSION_PORT = (\d+)/.exec(
  readFileSync(resolve(root, '../../src/shared/extension.ts'), 'utf8')
)?.[1]
if (!port) throw new Error('EXTENSION_PORT was not found in src/shared/extension.ts.')

// Written here rather than kept as a file so the port and version are never out of step.
const manifest = {
  manifest_version: 3,
  name: 'FireAI Bookmarker',
  description:
    'Save the page you are on to your bookmarks in FireAI, and save Trello tickets to the boards of your projects there.',
  version,
  icons: {
    16: 'icons/icon-16.png',
    32: 'icons/icon-32.png',
    48: 'icons/icon-48.png',
    128: 'icons/icon-128.png'
  },
  action: { default_title: 'Save to FireAI', default_popup: 'popup.html' },
  options_ui: { page: 'options.html', open_in_tab: true },
  background: { service_worker: 'background.js', type: 'module' },
  // activeTab: the address and title of a page, only when the user asks for it to be saved.
  // scripting: reading a Trello ticket from its page and showing the outcome there, which
  // activeTab allows only in the tab the user right-clicked, and only then.
  permissions: ['activeTab', 'contextMenus', 'scripting', 'storage'],
  // The app on this computer, and nothing else.
  host_permissions: [`http://127.0.0.1:${port}/*`],
  commands: {
    _execute_action: {
      suggested_key: { default: 'Alt+Shift+S' },
      description: 'Save the page to FireAI'
    }
  }
}

export default defineConfig({
  root,
  base: './',
  build: {
    // Every extension builds into a folder of its own in extensions/dist.
    outDir: '../dist/fire-ai-bookmarker',
    emptyOutDir: true,
    target: 'chrome120',
    modulePreload: false,
    rollupOptions: {
      input: {
        popup: resolve(root, 'popup.html'),
        options: resolve(root, 'options.html'),
        background: resolve(root, 'src/background.ts')
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name].js',
        assetFileNames: 'assets/[name][extname]'
      }
    }
  },
  plugins: [
    {
      name: 'fireai-manifest',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'manifest.json',
          source: JSON.stringify(manifest, null, 2)
        })
      }
    }
  ]
})
