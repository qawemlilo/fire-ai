#!/usr/bin/env node
// Updates the FireAI installed on this Mac from the code in this folder: builds the app, quits
// the installed one if it is open, swaps it for the new build and opens it again. No version
// bump, no installer, nothing published. Settings, chats and sign-ins are kept; they live in
// ~/Library/Application Support, not in the app.
//
//   npm run update:app                  build, then replace /Applications/FireAI.app
//   npm run update:app -- --no-build    install the app already built in dist/
//   npm run update:app -- --skip-checks build without the typecheck
//   npm run update:app -- --to <folder> install into another folder instead of /Applications

import { execFileSync, execSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const has = (flag) => args.includes(flag)

const fail = (message) => {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}
const step = (message) => console.log(`\n▸ ${message}`)
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit' })

if (process.platform !== 'darwin') fail('This updates the macOS app, so it only runs on a Mac.')

const toAt = args.indexOf('--to')
if (toAt !== -1 && !args[toAt + 1]) fail('Say which folder after --to.')
const folder = toAt === -1 ? '/Applications' : resolve(args[toAt + 1])
if (!existsSync(folder)) fail(`There is no folder ${folder}.`)

const name =
  readFileSync(join(root, 'electron-builder.yml'), 'utf8').match(/^productName:\s*(.+)$/m)?.[1] ??
  fail('electron-builder.yml has no productName.')
const built = join(root, 'dist', process.arch === 'arm64' ? 'mac-arm64' : 'mac', `${name}.app`)
const installed = join(folder, `${name}.app`)

/** Whether the installed copy is open. A copy run from elsewhere (npm run dev) does not count. */
function isOpen() {
  try {
    execFileSync('pgrep', ['-f', `${installed}/Contents/MacOS/`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function quit() {
  // Asked the way the Dock asks, so the app closes down properly. It is never killed.
  execFileSync('osascript', ['-e', `tell application "${installed}" to quit`], { stdio: 'ignore' })
  for (let waited = 0; waited < 20_000; waited += 250) {
    if (!isOpen()) return
    await sleep(250)
  }
  fail(`${name} did not quit. Quit it yourself, then run this again with --no-build.`)
}

async function main() {
  if (!has('--no-build')) {
    step(`Building ${name}`)
    if (!has('--skip-checks')) run('npm run typecheck')
    run('npx electron-vite build')
    // Only the app itself: no .dmg or .zip, and never published.
    run('npx electron-builder --mac dir --publish never')
  }
  if (!existsSync(built)) fail(`There is no built app at ${built}. Run this without --no-build.`)

  const wasOpen = isOpen()
  if (wasOpen) {
    step(`Quitting ${name}`)
    await quit()
  }

  step(`Installing into ${folder}`)
  const incoming = `${installed}.new`
  const outgoing = `${installed}.old`
  rmSync(incoming, { recursive: true, force: true })
  rmSync(outgoing, { recursive: true, force: true })
  // Copied in full beside the old app first, so a failed copy leaves the old app untouched.
  // ditto keeps the code signature, links and permissions of the bundle intact.
  execFileSync('ditto', [built, incoming], { stdio: 'inherit' })
  if (existsSync(installed)) renameSync(installed, outgoing)
  try {
    renameSync(incoming, installed)
  } catch (error) {
    if (existsSync(outgoing)) renameSync(outgoing, installed)
    throw error
  }
  rmSync(outgoing, { recursive: true, force: true })

  if (wasOpen) execFileSync('open', [installed])
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
  console.log(`\n✔ ${installed} is now ${version}${wasOpen ? ' and open again' : ''}.`)
}

main().catch((error) => fail(error.message))
