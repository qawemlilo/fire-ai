#!/usr/bin/env node
// Cuts a release: bumps the version, builds the installers, tags and pushes, then publishes a
// GitHub release with the installers attached.
//
//   npm run release -- patch            1.0.0 -> 1.0.1
//   npm run release -- minor            1.0.0 -> 1.1.0
//   npm run release -- major            1.0.0 -> 2.0.0
//   npm run release -- 1.4.0            an exact version
//   npm run release -- patch --draft    leave the release as a draft to review on GitHub
//   npm run release -- patch --dry-run  run the checks and show the plan, change nothing
//   npm run release -- --upload-only    re-create the release for the current version and upload
//                                       what is in dist/ (to recover from a failed upload)
//
// Needs a GitHub token with write access to the repository in GH_TOKEN or GITHUB_TOKEN
// (or a signed-in `gh` CLI).

import { execSync } from 'node:child_process'
import { openAsBlob, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const RELEASE_BRANCH = 'main'
const INSTALLER = /\.(dmg|zip|exe|msi|AppImage|deb|snap|rpm|blockmap)$/
const UPDATE_FEED = /^latest.*\.yml$/

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--')))
const bump = args.find((a) => !a.startsWith('--'))
const dryRun = flags.has('--dry-run')
const draft = flags.has('--draft')
const uploadOnly = flags.has('--upload-only')

const fail = (message) => {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}
const step = (message) => console.log(`\n▸ ${message}`)
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit' })
const read = (command) =>
  execSync(command, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim()
const tryRead = (command) => {
  try {
    return read(command)
  } catch {
    return ''
  }
}
const currentVersion = () => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version

function nextVersion(current, change) {
  if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(change)) return change
  const [major, minor, patch] = current.split('-')[0].split('.').map(Number)
  if (change === 'major') return `${major + 1}.0.0`
  if (change === 'minor') return `${major}.${minor + 1}.0`
  if (change === 'patch') return `${major}.${minor}.${patch + 1}`
  fail('Say what to release: patch, minor, major, or an exact version such as 1.4.0.')
}

function repository() {
  const url = read('git remote get-url origin')
  const match = url.match(/github\.com[:/]([^/]+)\/(.+?)(\.git)?$/)
  if (!match) fail(`The origin remote is not a GitHub repository: ${url}`)
  return { owner: match[1], repo: match[2] }
}

const { owner, repo } = repository()
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || tryRead('gh auth token')

async function github(path, { method = 'GET', body, upload } = {}) {
  const host = upload ? 'https://uploads.github.com' : 'https://api.github.com'
  const response = await fetch(`${host}/repos/${owner}/${repo}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(upload ? { 'Content-Type': 'application/octet-stream' } : {})
    },
    body: upload ?? (body ? JSON.stringify(body) : undefined),
    ...(upload ? { duplex: 'half' } : {})
  })
  if (response.status === 204) return null
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(`GitHub ${method} ${path}: ${response.status} ${data.message ?? ''}`)
    error.status = response.status
    throw error
  }
  return data
}

function artifacts(version) {
  const dist = join(root, 'dist')
  return readdirSync(dist)
    .filter((name) => statSync(join(dist, name)).isFile())
    .filter((name) => UPDATE_FEED.test(name) || (INSTALLER.test(name) && name.includes(version)))
    .map((name) => ({ name, path: join(dist, name), size: statSync(join(dist, name)).size }))
}

function build() {
  const target = { darwin: '--mac', win32: '--win', linux: '--linux' }[process.platform]
  if (!target) fail(`Cannot build installers on ${process.platform}.`)
  run('npm run typecheck')
  run('npx electron-vite build')
  // The script uploads the files itself, so the builder must never publish on its own.
  run(`npx electron-builder ${target} --publish never`)
}

async function publish(version) {
  const tag = `v${version}`
  const files = artifacts(version)
  if (!files.some((file) => INSTALLER.test(file.name))) {
    fail(`No installers for ${version} in dist/. Build them first.`)
  }

  step(`Creating the GitHub release ${tag}`)
  let release
  try {
    release = await github(`/releases/tags/${tag}`)
    console.log('  The release already exists; adding the missing files to it.')
  } catch (error) {
    if (error.status !== 404) throw error
    // Start as a draft so nobody sees the release before every file is attached.
    release = await github('/releases', {
      method: 'POST',
      body: { tag_name: tag, name: tag, draft: true, generate_release_notes: true }
    })
  }

  const existing = new Set((release.assets ?? []).map((asset) => asset.name))
  for (const file of files) {
    if (existing.has(file.name)) {
      console.log(`  = ${file.name} (already uploaded)`)
      continue
    }
    console.log(`  ↑ ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`)
    await github(`/releases/${release.id}/assets?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      upload: await openAsBlob(file.path)
    })
  }

  if (!draft && release.draft) {
    release = await github(`/releases/${release.id}`, { method: 'PATCH', body: { draft: false } })
  }
  console.log(`\n✔ ${draft ? 'Draft release' : 'Released'} ${tag}: ${release.html_url}`)
}

async function main() {
  if (uploadOnly) {
    if (!token) fail('Set GH_TOKEN to a GitHub token that can write to the repository.')
    return publish(currentVersion())
  }

  const current = currentVersion()
  const version = nextVersion(current, bump ?? '')
  const tag = `v${version}`

  step('Checking the repository')
  if (read('git status --porcelain')) fail('Commit or stash your changes first.')
  const branch = read('git rev-parse --abbrev-ref HEAD')
  if (branch !== RELEASE_BRANCH)
    fail(`Releases are cut from ${RELEASE_BRANCH}; you are on ${branch}.`)
  run('git fetch --quiet --tags origin')
  if (tryRead(`git rev-parse -q --verify refs/tags/${tag}`)) fail(`The tag ${tag} already exists.`)
  if (Number(tryRead(`git rev-list --count HEAD..origin/${RELEASE_BRANCH}`)) > 0) {
    fail(`${RELEASE_BRANCH} is behind origin. Pull first.`)
  }
  if (!token) {
    if (!dryRun) fail('Set GH_TOKEN to a GitHub token that can write to the repository.')
    console.log('  ! No GitHub token found (GH_TOKEN). A real release needs one.')
  } else {
    const info = await github('')
    if (!info.permissions?.push) fail(`The GitHub token cannot write to ${owner}/${repo}.`)
  }

  console.log(`  ${owner}/${repo}: ${current} -> ${version}${draft ? ' (draft)' : ''}`)
  if (dryRun) {
    console.log('\nDry run: would build, commit, tag, push and publish. Nothing was changed.')
    return
  }

  step(`Building ${version}`)
  run(`npm version ${version} --no-git-tag-version`)
  try {
    build()
  } catch {
    // Nothing has been committed yet, so put the version back and leave the tree clean.
    run('git checkout -- package.json package-lock.json')
    fail('The build failed. The version bump was undone.')
  }
  if (artifacts(version).length === 0) {
    run('git checkout -- package.json package-lock.json')
    fail('The build produced no installers. The version bump was undone.')
  }

  step(`Committing and tagging ${tag}`)
  run('git add package.json package-lock.json')
  run(`git commit -m "release ${tag}"`)
  run(`git tag -a ${tag} -m "${tag}"`)
  run(`git push origin ${RELEASE_BRANCH} ${tag}`)

  try {
    await publish(version)
  } catch (error) {
    console.error(`\n✖ ${error.message}`)
    fail(
      `${tag} is tagged and pushed, but the upload failed. Finish it with: npm run release -- --upload-only`
    )
  }
}

main().catch((error) => fail(error.message))
