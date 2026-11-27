import { z } from 'zod'
import type { DeviceCode, GithubEntry, RepoItem, RepoOverview } from '../../../shared/types'
import { clip, defineTool, type ToolRecord } from '../../ai/tooldef'
import { getSecret, setSecret } from '../../store/secrets'
import { getSettings } from '../../store/settings'

const API = 'https://api.github.com'
const TOKEN = 'github.token'
const LOGIN = 'github.login'

export class GithubNotConnectedError extends Error {}

/** A refusal from GitHub, with the HTTP status so callers can tell "not found" from the rest. */
export class GithubError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

/** Turns GitHub's error reply into one sentence that says what to do about it. */
function explain(
  status: number,
  body: { message?: string; errors?: unknown[] },
  fallback: string
): string {
  // The useful part is often in `errors`, e.g. "Validation Failed" alone says nothing.
  const details = (body.errors ?? [])
    .map((e) => (typeof e === 'string' ? e : (e as { message?: string; code?: string }).message))
    .filter(Boolean)
  const text = [body.message ?? fallback, ...details].join(' ')
  let hint = ''
  if (status === 404 || /do not exist or you do not have permission/i.test(text)) {
    hint =
      ' The repository name may be wrong (check it with github_list_repos), or this GitHub connection has no access to it: an organisation can require its owners to approve the app or token first.'
  } else if (status === 403 && /OAuth App access restrictions/i.test(text)) {
    hint = ' An owner of the organisation has to approve this app before it can be used there.'
  } else if (status === 403 && /not accessible by|must have (admin|push|write)/i.test(text)) {
    hint = ' The connected token does not have permission for this action.'
  } else if (status === 401) {
    hint = ' The GitHub connection has expired or was revoked; reconnect it in Settings.'
  }
  return `GitHub API error ${status}: ${text}${hint}`
}

/** The longest a request waits for a rate limit to lift before giving up, in seconds. */
const MAX_RATE_WAIT = 65

/**
 * How many seconds until GitHub takes requests again, when a reply is a rate limit refusal;
 * null when it is any other reply. Searches have small limits of their own (code search allows
 * ten a minute) that lift within the minute; the hourly limit can take much longer.
 */
function rateLimitWait(res: Response): number | null {
  if (res.status !== 403 && res.status !== 429) return null
  const retryAfter = Number(res.headers.get('retry-after'))
  if (retryAfter > 0) return retryAfter
  if (res.headers.get('x-ratelimit-remaining') !== '0') return res.status === 429 ? 60 : null
  const reset = Number(res.headers.get('x-ratelimit-reset'))
  return reset > 0 ? Math.max(1, Math.ceil(reset - Date.now() / 1000) + 1) : 60
}

async function gh<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSecret(TOKEN)
  if (!token) throw new GithubNotConnectedError('GitHub is not connected. Connect it in Settings.')
  const send = (): Promise<Response> =>
    fetch(path.startsWith('http') ? path : `${API}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        Authorization: `Bearer ${token}`,
        ...init.headers
      }
    })
  let res = await send()
  let wait = rateLimitWait(res)
  // A short limit is waited out once, so a run of searches slows down instead of failing.
  if (wait !== null && wait <= MAX_RATE_WAIT) {
    await new Promise((resolve) => setTimeout(resolve, wait! * 1000))
    res = await send()
    wait = rateLimitWait(res)
  }
  if (wait !== null) {
    const minutes = Math.ceil(wait / 60)
    throw new GithubError(
      res.status,
      `GitHub is limiting requests from this account. Try again in ${minutes <= 1 ? 'a minute' : `${minutes} minutes`}.`
    )
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string; errors?: unknown[] }
    throw new GithubError(res.status, explain(res.status, body, res.statusText))
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

/** Like `gh`, but a missing thing is `null` instead of an error. */
async function ghMaybe<T>(path: string): Promise<T | null> {
  try {
    return await gh<T>(path)
  } catch (err) {
    if (err instanceof GithubError && err.status === 404) return null
    throw err
  }
}

const post = (body: unknown, method = 'POST'): RequestInit => ({
  method,
  body: JSON.stringify(body)
})

/** A file path as it goes in a URL: each part escaped, slashes kept. */
const urlPath = (path: string): string =>
  path
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .map(encodeURIComponent)
    .join('/')

/** Confirms the stored token works and remembers the account name for display. */
export async function verifyGithub(): Promise<void> {
  const me = await gh<{ login: string }>('/user')
  setSecret(LOGIN, me.login)
}

/**
 * GitHub device flow: the user types a short code at github.com/login/device.
 * No client secret or redirect is involved, which suits a desktop app.
 */
export async function connectGithubDevice(onCode: (code: DeviceCode) => void): Promise<void> {
  const clientId = getSettings().githubClientId
  if (!clientId)
    throw new Error(
      'Add a GitHub OAuth app client ID in Settings, or paste a personal access token.'
    )
  const form = (params: Record<string, string>): RequestInit => ({
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params)
  })

  const start = await fetch(
    'https://github.com/login/device/code',
    form({ client_id: clientId, scope: 'repo read:user' })
  )
  const device = (await start.json()) as {
    device_code: string
    user_code: string
    verification_uri: string
    expires_in: number
    interval: number
    error_description?: string
  }
  if (!start.ok || !device.device_code) {
    throw new Error(
      `GitHub sign-in could not start: ${device.error_description ?? start.status}. Check that device flow is enabled for the OAuth app.`
    )
  }
  onCode({ userCode: device.user_code, verificationUri: device.verification_uri })

  let interval = device.interval
  const deadline = Date.now() + device.expires_in * 1000
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval * 1000))
    const poll = await fetch(
      'https://github.com/login/oauth/access_token',
      form({
        client_id: clientId,
        device_code: device.device_code,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      })
    )
    const json = (await poll.json()) as {
      access_token?: string
      error?: string
      error_description?: string
    }
    if (json.access_token) {
      setSecret(TOKEN, json.access_token)
      await verifyGithub()
      return
    }
    if (json.error === 'slow_down') interval += 5
    else if (json.error !== 'authorization_pending') {
      throw new Error(`GitHub sign-in failed: ${json.error_description ?? json.error}`)
    }
  }
  throw new Error('The GitHub code expired before it was entered. Try connecting again.')
}

export function disconnectGithub(): void {
  setSecret(TOKEN, undefined)
  setSecret(LOGIN, undefined)
}

export function githubStatus(): { connected: boolean; login?: string } {
  return { connected: Boolean(getSecret(TOKEN)), login: getSecret(LOGIN) }
}

interface SearchItem {
  id: number
  number: number
  title: string
  html_url: string
  state: string
  repository_url: string
  pull_request?: unknown
  user?: { login: string }
  updated_at: string
}

const repoOf = (i: SearchItem): string => i.repository_url.split('/repos/')[1]

async function searchOnce(q: string, max: number): Promise<SearchItem[]> {
  const res = await gh<{ items: SearchItem[] }>(
    `/search/issues?per_page=${max}&sort=updated&q=${encodeURIComponent(q)}`
  )
  return res.items
}

/**
 * GitHub refuses a search that does not say whether it wants issues or pull requests.
 * When the query leaves that out, both are searched and merged, newest first.
 */
async function search(q: string, max = 10): Promise<SearchItem[]> {
  if (/\b(is|type):(issue|pr|pull-request)\b/i.test(q)) return searchOnce(q, max)
  const both = await Promise.all([
    searchOnce(`${q} is:issue`, max),
    searchOnce(`${q} is:pull-request`, max)
  ])
  return both
    .flat()
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, max)
}

export async function githubPanel(): Promise<GithubEntry[]> {
  const groups: [GithubEntry['group'], string][] = [
    ['Review requested', 'is:open is:pr review-requested:@me archived:false'],
    ['Your pull requests', 'is:open is:pr author:@me archived:false'],
    ['Assigned issues', 'is:open is:issue assignee:@me archived:false']
  ]
  const results = await Promise.all(groups.map(([, q]) => search(q, 8)))
  return results.flatMap((items, n) =>
    items.map((i) => ({
      id: i.id,
      kind: i.pull_request ? ('pr' as const) : ('issue' as const),
      group: groups[n][0],
      title: i.title,
      repo: repoOf(i),
      number: i.number,
      url: i.html_url
    }))
  )
}

/** A repository named as owner/name, or undefined if the text is not one. */
export function repoName(text: string): string | undefined {
  // Also takes the repository's page address, which is what people have to hand.
  const name = text
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
  return /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/.test(name) ? name : undefined
}

interface RepoRow {
  number: number
  title: string
  html_url: string
  updated_at: string
  draft?: boolean
  user?: { login: string }
  labels?: ({ name?: string } | string)[]
  pull_request?: unknown
}

const repoItem = (r: RepoRow): RepoItem => ({
  number: r.number,
  title: r.title,
  url: r.html_url,
  author: r.user?.login,
  updatedAt: r.updated_at,
  ...(r.draft ? { draft: true } : {}),
  labels: (r.labels ?? []).flatMap((l) => (typeof l === 'string' ? [l] : l.name ? [l.name] : []))
})

/** What is open in one repository, and its latest commits, for a project's GitHub tab. */
export async function repoOverview(fullName: string): Promise<RepoOverview> {
  const repo = repoName(fullName)
  if (!repo) throw new Error('The repository should be written as owner/name.')
  const [info, pulls, issues, commits] = await Promise.all([
    gh<{ html_url: string; description: string | null; default_branch: string }>(`/repos/${repo}`),
    gh<RepoRow[]>(`/repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=20`),
    // This list includes pull requests, which are left out below.
    gh<RepoRow[]>(`/repos/${repo}/issues?state=open&sort=updated&direction=desc&per_page=50`),
    gh<CommitRow[]>(`/repos/${repo}/commits?per_page=12`).catch((err) => {
      // A repository with no commits yet answers 409.
      if (err instanceof GithubError && err.status === 409) return []
      throw err
    })
  ])
  return {
    repo,
    url: info.html_url,
    description: info.description ?? undefined,
    defaultBranch: info.default_branch,
    pulls: pulls.map(repoItem),
    issues: issues
      .filter((i) => !i.pull_request)
      .slice(0, 20)
      .map(repoItem),
    commits: commits.map((c) => ({
      sha: c.sha,
      message: c.commit.message.split('\n')[0],
      author: c.author?.login ?? c.commit.author?.name,
      date: c.commit.committer?.date ?? c.commit.author?.date,
      url: c.html_url
    }))
  }
}

const repoInput = {
  owner: z.string().describe('Account or organisation that owns the repository'),
  repo: z.string().describe('Repository name, without the owner')
}

const target = z.object({
  ...repoInput,
  number: z.number().int().describe('Issue or pull request number')
})

interface RepoInfo {
  default_branch: string
}
interface Ref {
  object: { sha: string }
}
interface FileEntry {
  type: 'file' | 'dir' | 'symlink' | 'submodule'
  name: string
  path: string
  sha: string
  size: number
  content?: string
  html_url: string
}

interface CommitRow {
  sha: string
  html_url: string
  commit: {
    message: string
    author: { name: string; date: string } | null
    committer: { date: string } | null
  }
  author: { login: string } | null
}
interface ChangedFile {
  filename: string
  previous_filename?: string
  status: string
  additions: number
  deletions: number
  patch?: string
}

const commitSummary = (c: CommitRow): Record<string, unknown> => ({
  sha: c.sha,
  message: c.commit.message.split('\n')[0],
  author: c.author?.login,
  authorName: c.commit.author?.name,
  date: c.commit.committer?.date ?? c.commit.author?.date,
  url: c.html_url
})

/** Most characters of diff one result may carry, shared between its files. */
const DIFF_BUDGET = 60_000
const FILE_DIFF = 8_000

/** Changed files with their diffs, trimmed so a big change cannot flood the model's context. */
function changedFiles(files: ChangedFile[] = []): Record<string, unknown>[] {
  let left = DIFF_BUDGET
  return files.map((f) => {
    let diff: string | undefined
    if (f.patch && left > 0) {
      diff = clip(f.patch, Math.min(FILE_DIFF, left))
      left -= Math.min(f.patch.length, FILE_DIFF)
    }
    return {
      file: f.filename,
      renamedFrom: f.previous_filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      diff,
      note: diff
        ? undefined
        : f.patch
          ? 'Diff left out: this result is already large. Read the file if you need it.'
          : 'No text diff (binary, very large or unchanged content).'
    }
  })
}

/** An ISO 8601 date as GitHub wants it; says so plainly when the model sent something else. */
function isoDate(value: string, name: string): string {
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) {
    throw new Error(`"${name}" must be an ISO 8601 date such as 2026-11-16T00:00:00+02:00.`)
  }
  return at.toISOString()
}

interface BranchInfo {
  name: string
  sha: string
  date?: string
  message?: string
  author?: string
}

/** Branches with their latest commit, most recently committed first, in one request. */
async function branchesByDate(owner: string, repo: string, max: number): Promise<BranchInfo[]> {
  const res = await gh<{
    data?: {
      repository: {
        refs: {
          nodes: {
            name: string
            target: {
              oid: string
              committedDate?: string
              messageHeadline?: string
              author?: { name: string | null; user: { login: string } | null }
            }
          }[]
        }
      } | null
    }
    errors?: { message: string }[]
  }>(
    '/graphql',
    post({
      query: `query ($owner: String!, $repo: String!, $max: Int!) {
        repository(owner: $owner, name: $repo) {
          refs(refPrefix: "refs/heads/", first: $max, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) {
            nodes {
              name
              target { oid ... on Commit { committedDate messageHeadline author { name user { login } } } }
            }
          }
        }
      }`,
      variables: { owner, repo, max }
    })
  )
  if (!res.data?.repository) {
    throw new Error(res.errors?.map((e) => e.message).join(' ') || 'No such repository.')
  }
  return res.data.repository.refs.nodes.map((n) => ({
    name: n.name,
    sha: n.target.oid,
    date: n.target.committedDate,
    message: n.target.messageHeadline,
    author: n.target.author?.user?.login ?? n.target.author?.name ?? undefined
  }))
}

/** The same through the REST API: one request per branch for its date, and in GitHub's own order. */
async function branchesByName(owner: string, repo: string, max: number): Promise<BranchInfo[]> {
  const base = `/repos/${owner}/${repo}`
  const rows = await gh<{ name: string; commit: { sha: string } }[]>(
    `${base}/branches?per_page=${max}`
  )
  const branches = await Promise.all(
    rows.map(async (b): Promise<BranchInfo> => {
      const c = await ghMaybe<{
        message: string
        committer: { date: string }
        author: { name: string }
      }>(`${base}/git/commits/${b.commit.sha}`).catch(() => null)
      return {
        name: b.name,
        sha: b.commit.sha,
        date: c?.committer.date,
        message: c?.message.split('\n')[0],
        author: c?.author.name
      }
    })
  )
  return branches.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
}

export const githubTools: ToolRecord = {
  github_list_repos: defineTool({
    description: "List the user's GitHub repositories, most recently pushed first.",
    input: z.object({ max: z.number().int().min(1).max(50).default(20) }),
    label: () => 'Listing repositories',
    run: async (i) => {
      const repos = await gh<
        {
          full_name: string
          description: string | null
          private: boolean
          open_issues_count: number
          pushed_at: string
          html_url: string
        }[]
      >(`/user/repos?sort=pushed&per_page=${i.max}`)
      return repos.map((r) => ({
        name: r.full_name,
        description: r.description,
        private: r.private,
        openIssuesAndPrs: r.open_issues_count,
        pushedAt: r.pushed_at,
        url: r.html_url
      }))
    },
    summary: (out: unknown[]) => `${out.length} repositories`
  }),

  github_list_issues: defineTool({
    description:
      'List the issues or pull requests of one repository, most recently updated first. Prefer this over github_search when you know the repository.',
    input: z.object({
      ...repoInput,
      kind: z.enum(['issues', 'pull_requests']).default('issues'),
      state: z.enum(['open', 'closed', 'all']).default('open'),
      max: z.number().int().min(1).max(50).default(20)
    }),
    label: (i) =>
      `Listing ${i.state === 'all' ? '' : `${i.state} `}${i.kind === 'issues' ? 'issues' : 'pull requests'} in ${i.owner}/${i.repo}`,
    run: async (i) => {
      const base = `/repos/${i.owner}/${i.repo}`
      const query = `state=${i.state}&sort=updated&direction=desc`
      type Row = {
        number: number
        title: string
        state: string
        html_url: string
        updated_at: string
        user?: { login: string }
        labels?: { name: string }[]
        draft?: boolean
        pull_request?: unknown
      }
      // The issues list also returns pull requests, so ask for more and drop them.
      const rows =
        i.kind === 'pull_requests'
          ? await gh<Row[]>(`${base}/pulls?${query}&per_page=${i.max}`)
          : (await gh<Row[]>(`${base}/issues?${query}&per_page=100`))
              .filter((r) => !r.pull_request)
              .slice(0, i.max)
      return rows.map((r) => ({
        number: r.number,
        title: r.title,
        state: r.state,
        draft: r.draft,
        author: r.user?.login,
        labels: r.labels?.map((l) => l.name),
        updatedAt: r.updated_at,
        url: r.html_url
      }))
    },
    summary: (out: unknown[]) => `${out.length} found`
  }),

  github_search: defineTool({
    description:
      'Search issues and pull requests across GitHub with GitHub search syntax, e.g. "is:open is:pr review-requested:@me" or "repo:owner/name is:issue label:bug crash". Only use repo: with a repository name you have seen (from the user or github_list_repos); do not guess one.',
    input: z.object({ query: z.string(), max: z.number().int().min(1).max(30).default(10) }),
    label: (i) => `Searching GitHub: ${i.query}`,
    run: async (i) =>
      (await search(i.query, i.max)).map((x) => ({
        repo: repoOf(x),
        number: x.number,
        type: x.pull_request ? 'pull request' : 'issue',
        title: x.title,
        state: x.state,
        author: x.user?.login,
        updatedAt: x.updated_at,
        url: x.html_url
      })),
    summary: (out: unknown[]) => `${out.length} result${out.length === 1 ? '' : 's'}`
  }),

  github_read: defineTool({
    description:
      'Read one issue or pull request: description, comments and, for pull requests, the changed files with their diffs.',
    input: target,
    label: (i) => `Reading ${i.owner}/${i.repo}#${i.number}`,
    run: async (i) => {
      const base = `/repos/${i.owner}/${i.repo}`
      const issue = await gh<{
        title: string
        body: string | null
        state: string
        html_url: string
        user: { login: string }
        labels: { name: string }[]
        pull_request?: unknown
      }>(`${base}/issues/${i.number}`)
      const comments = await gh<{ user: { login: string }; body: string; created_at: string }[]>(
        `${base}/issues/${i.number}/comments?per_page=50`
      )
      const files = issue.pull_request
        ? await gh<
            {
              filename: string
              status: string
              additions: number
              deletions: number
              patch?: string
            }[]
          >(`${base}/pulls/${i.number}/files?per_page=50`)
        : undefined
      return {
        type: issue.pull_request ? 'pull request' : 'issue',
        title: issue.title,
        state: issue.state,
        author: issue.user.login,
        labels: issue.labels.map((l) => l.name),
        url: issue.html_url,
        body: clip(issue.body ?? '', 10_000),
        comments: comments.map((c) => ({
          author: c.user.login,
          at: c.created_at,
          body: clip(c.body, 4_000)
        })),
        files: files?.map((f) => ({
          file: f.filename,
          status: f.status,
          additions: f.additions,
          deletions: f.deletions,
          patch: f.patch ? clip(f.patch, 6_000) : undefined
        }))
      }
    }
  }),

  github_list_commits: defineTool({
    description:
      "List the commits on one branch of a repository, newest first. Filter by author and by date to see what someone did in a period. Only one branch is listed at a time: use github_list_branches to find other branches with recent work. For the user's own commits, pass their GitHub username as author.",
    input: z.object({
      ...repoInput,
      author: z.string().optional().describe('GitHub username or email; only their commits'),
      since: z
        .string()
        .optional()
        .describe('Only commits after this ISO 8601 date, e.g. 2026-11-16T00:00:00+02:00'),
      until: z.string().optional().describe('Only commits before this ISO 8601 date'),
      branch: z
        .string()
        .optional()
        .describe('Branch, tag or commit SHA to start from; defaults to the default branch'),
      max: z.number().int().min(1).max(100).default(30)
    }),
    label: (i) =>
      `Listing ${i.author ? `${i.author}'s ` : ''}commits in ${i.owner}/${i.repo}${i.branch ? ` (${i.branch})` : ''}`,
    run: async (i) => {
      const params = new URLSearchParams({ per_page: String(i.max) })
      if (i.author) params.set('author', i.author)
      if (i.since) params.set('since', isoDate(i.since, 'since'))
      if (i.until) params.set('until', isoDate(i.until, 'until'))
      if (i.branch) params.set('sha', i.branch)
      const commits = await gh<CommitRow[]>(`/repos/${i.owner}/${i.repo}/commits?${params}`)
      return commits.map(commitSummary)
    },
    summary: (out: unknown[]) => `${out.length} commit${out.length === 1 ? '' : 's'}`
  }),

  github_read_commit: defineTool({
    description:
      'Read one commit: the full message, author, date, parents, lines added and removed, and the changed files with their diffs. Large diffs are cut short.',
    input: z.object({ ...repoInput, sha: z.string().describe('Commit SHA, full or shortened') }),
    label: (i) => `Reading commit ${i.sha.slice(0, 7)} in ${i.owner}/${i.repo}`,
    run: async (i) => {
      const c = await gh<
        CommitRow & {
          parents: { sha: string }[]
          stats?: { additions: number; deletions: number }
          files?: ChangedFile[]
        }
      >(`/repos/${i.owner}/${i.repo}/commits/${encodeURIComponent(i.sha)}`)
      return {
        ...commitSummary(c),
        message: clip(c.commit.message, 10_000),
        parents: c.parents.map((p) => p.sha),
        additions: c.stats?.additions,
        deletions: c.stats?.deletions,
        files: changedFiles(c.files)
      }
    },
    summary: (out: { files: unknown[] }) =>
      `${out.files.length} file${out.files.length === 1 ? '' : 's'} changed`
  }),

  github_list_branches: defineTool({
    description:
      "List a repository's branches with each one's latest commit (SHA, date, first line of the message, author), most recently committed first. Use it to find feature branches with recent work before listing commits, since github_list_commits looks at one branch at a time.",
    input: z.object({ ...repoInput, max: z.number().int().min(1).max(100).default(30) }),
    label: (i) => `Listing branches in ${i.owner}/${i.repo}`,
    run: async (i) => {
      try {
        return await branchesByDate(i.owner, i.repo, i.max)
      } catch (err) {
        // Not being connected, or having no access, fails the same way either route.
        if (err instanceof GithubNotConnectedError) throw err
        return branchesByName(i.owner, i.repo, i.max)
      }
    },
    summary: (out: unknown[]) => `${out.length} branch${out.length === 1 ? '' : 'es'}`
  }),

  github_compare: defineTool({
    description:
      'Compare two branches, tags or commits of a repository: the commits that head has and base does not, and the combined file changes with diffs. Use it for "what changed on this branch" or "what changed between these two points" without reading every commit.',
    input: z.object({
      ...repoInput,
      base: z.string().describe('Branch, tag or commit to compare from, e.g. "main"'),
      head: z.string().describe('Branch, tag or commit to compare to')
    }),
    label: (i) => `Comparing ${i.base}...${i.head} in ${i.owner}/${i.repo}`,
    run: async (i) => {
      const res = await gh<{
        html_url: string
        status: string
        ahead_by: number
        behind_by: number
        total_commits: number
        commits: CommitRow[]
        files?: ChangedFile[]
      }>(
        `/repos/${i.owner}/${i.repo}/compare/${encodeURIComponent(i.base)}...${encodeURIComponent(i.head)}?per_page=100`
      )
      return {
        url: res.html_url,
        status: res.status,
        aheadBy: res.ahead_by,
        behindBy: res.behind_by,
        totalCommits: res.total_commits,
        // GitHub lists them oldest first; the newest are the ones worth keeping if there are many.
        commits: res.commits.slice(-100).reverse().map(commitSummary),
        additions: res.files?.reduce((n, f) => n + f.additions, 0),
        deletions: res.files?.reduce((n, f) => n + f.deletions, 0),
        files: changedFiles(res.files)
      }
    },
    summary: (out: { totalCommits: number; files: unknown[] }) =>
      `${out.totalCommits} commit${out.totalCommits === 1 ? '' : 's'}, ${out.files.length} file${out.files.length === 1 ? '' : 's'}`
  }),

  github_create_issue: defineTool({
    description: 'Open a new issue in a GitHub repository.',
    input: z.object({ owner: z.string(), repo: z.string(), title: z.string(), body: z.string() }),
    label: (i) => `Opening issue in ${i.owner}/${i.repo}`,
    approval: (i) => ({
      title: 'Open this GitHub issue?',
      confirmLabel: 'Open issue',
      fields: [
        { label: 'Repository', value: `${i.owner}/${i.repo}` },
        { label: 'Title', value: i.title }
      ],
      body: i.body
    }),
    run: async (i) => {
      const issue = await gh<{ number: number; html_url: string }>(
        `/repos/${i.owner}/${i.repo}/issues`,
        {
          method: 'POST',
          body: JSON.stringify({ title: i.title, body: i.body })
        }
      )
      return { number: issue.number, url: issue.html_url, status: 'Issue opened' }
    },
    summary: () => 'Issue opened'
  }),

  github_comment: defineTool({
    description: 'Post a comment on an issue or pull request.',
    input: target.extend({ body: z.string() }),
    label: (i) => `Commenting on ${i.owner}/${i.repo}#${i.number}`,
    approval: (i) => ({
      title: 'Post this comment?',
      confirmLabel: 'Post comment',
      fields: [{ label: 'On', value: `${i.owner}/${i.repo}#${i.number}` }],
      body: i.body
    }),
    run: async (i) => {
      const c = await gh<{ html_url: string }>(
        `/repos/${i.owner}/${i.repo}/issues/${i.number}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ body: i.body })
        }
      )
      return { url: c.html_url, status: 'Comment posted' }
    },
    summary: () => 'Comment posted'
  }),

  github_update_issue: defineTool({
    description:
      'Close or reopen an issue or pull request, or add labels or assignees to it. Give only the parts to change.',
    input: target.extend({
      state: z.enum(['open', 'closed']).optional(),
      closeReason: z
        .enum(['completed', 'not_planned'])
        .optional()
        .describe('For closing an issue: why'),
      addLabels: z.array(z.string()).optional(),
      addAssignees: z.array(z.string()).optional().describe('GitHub usernames')
    }),
    label: (i) => `Updating ${i.owner}/${i.repo}#${i.number}`,
    approval: (i) => ({
      title: 'Make this change on GitHub?',
      confirmLabel: 'Update',
      fields: [
        { label: 'On', value: `${i.owner}/${i.repo}#${i.number}` },
        ...(i.state
          ? [
              {
                label: 'State',
                value:
                  i.state === 'closed'
                    ? `Close${i.closeReason === 'not_planned' ? ' as not planned' : ''}`
                    : 'Reopen'
              }
            ]
          : []),
        ...(i.addLabels?.length ? [{ label: 'Add labels', value: i.addLabels.join(', ') }] : []),
        ...(i.addAssignees?.length ? [{ label: 'Assign', value: i.addAssignees.join(', ') }] : [])
      ]
    }),
    run: async (i) => {
      const base = `/repos/${i.owner}/${i.repo}/issues/${i.number}`
      if (!i.state && !i.addLabels?.length && !i.addAssignees?.length) {
        throw new Error('Nothing to change was given.')
      }
      if (i.addLabels?.length) await gh(`${base}/labels`, post({ labels: i.addLabels }))
      if (i.addAssignees?.length) await gh(`${base}/assignees`, post({ assignees: i.addAssignees }))
      if (i.state) {
        await gh(
          base,
          post(
            {
              state: i.state,
              ...(i.state === 'closed' && i.closeReason ? { state_reason: i.closeReason } : {})
            },
            'PATCH'
          )
        )
      }
      return { status: 'Updated' }
    },
    summary: () => 'Updated'
  }),

  github_read_file: defineTool({
    description:
      'Read a file from a repository, or list a folder (use an empty path for the top level). Reads the default branch unless a branch, tag or commit is given.',
    input: z.object({
      ...repoInput,
      path: z.string().default('').describe('File or folder path inside the repository'),
      ref: z.string().optional().describe('Branch, tag or commit; defaults to the default branch')
    }),
    label: (i) => `Reading ${i.owner}/${i.repo}${i.path ? `: ${i.path}` : ''}`,
    run: async (i) => {
      const ref = i.ref ? `?ref=${encodeURIComponent(i.ref)}` : ''
      const found = await gh<FileEntry | FileEntry[]>(
        `/repos/${i.owner}/${i.repo}/contents/${urlPath(i.path)}${ref}`
      )
      if (Array.isArray(found)) {
        return {
          type: 'folder',
          entries: found.map((e) => ({
            name: e.name,
            path: e.path,
            type: e.type === 'dir' ? 'folder' : e.type,
            size: e.type === 'file' ? e.size : undefined
          }))
        }
      }
      if (found.type !== 'file') return { type: found.type, path: found.path, url: found.html_url }
      if (!found.content) {
        return {
          type: 'file',
          path: found.path,
          url: found.html_url,
          note: `This file is too large to read here (${found.size} bytes).`
        }
      }
      const bytes = Buffer.from(found.content, 'base64')
      if (bytes.subarray(0, 8000).includes(0)) {
        return {
          type: 'file',
          path: found.path,
          url: found.html_url,
          note: 'This is a binary file.'
        }
      }
      return {
        type: 'file',
        path: found.path,
        url: found.html_url,
        content: clip(bytes.toString('utf8'))
      }
    },
    summary: (out: { type: string; entries?: unknown[] }) =>
      out.entries ? `${out.entries.length} entries` : 'Read'
  }),

  github_search_code: defineTool({
    description:
      'Search the code of a repository for words or symbols, to find which files something is in. Only the default branch is searched. Follow with github_read_file to read a match.',
    input: z.object({
      ...repoInput,
      query: z.string().describe('Words or symbols to look for, e.g. "hopscotch dashboard"'),
      max: z.number().int().min(1).max(30).default(10)
    }),
    label: (i) => `Searching code in ${i.owner}/${i.repo} for "${i.query}"`,
    run: async (i) => {
      const res = await gh<{
        items: {
          path: string
          html_url: string
          text_matches?: { fragment: string }[]
        }[]
      }>(
        `/search/code?per_page=${i.max}&q=${encodeURIComponent(`${i.query} repo:${i.owner}/${i.repo}`)}`,
        { headers: { Accept: 'application/vnd.github.text-match+json' } }
      )
      return res.items.map((f) => ({
        path: f.path,
        url: f.html_url,
        matches: f.text_matches?.slice(0, 3).map((m) => clip(m.fragment, 400))
      }))
    },
    summary: (out: unknown[]) => `${out.length} file${out.length === 1 ? '' : 's'}`
  }),

  github_commit_file: defineTool({
    description:
      'Create or replace one file on a branch, as a commit. The branch is created from the default branch if it does not exist yet. Read the file first and give its complete new content, not a fragment. Work on a new branch and then open a pull request with github_create_pull_request; do not commit to the default branch unless the user asked for that.',
    input: z.object({
      ...repoInput,
      branch: z.string().describe('Branch to commit to, e.g. "fix/missing-jquery"'),
      path: z.string().describe('File path inside the repository'),
      content: z.string().describe('The complete new content of the file'),
      message: z.string().describe('Commit message')
    }),
    label: (i) => `Committing ${i.path} to ${i.owner}/${i.repo}`,
    approval: (i) => ({
      title: 'Commit this file to GitHub?',
      confirmLabel: 'Commit',
      fields: [
        { label: 'Repository', value: `${i.owner}/${i.repo}` },
        { label: 'Branch', value: i.branch },
        { label: 'File', value: i.path },
        { label: 'Message', value: i.message }
      ],
      body: i.content
    }),
    run: async (i) => {
      const base = `/repos/${i.owner}/${i.repo}`
      const branchRef = `${base}/git/ref/heads/${urlPath(i.branch)}`
      let created = false
      if (!(await ghMaybe<Ref>(branchRef))) {
        const repo = await gh<RepoInfo>(base)
        const from = await gh<Ref>(`${base}/git/ref/heads/${urlPath(repo.default_branch)}`)
        await gh(`${base}/git/refs`, post({ ref: `refs/heads/${i.branch}`, sha: from.object.sha }))
        created = true
      }
      const file = `${base}/contents/${urlPath(i.path)}`
      const existing = await ghMaybe<FileEntry | FileEntry[]>(
        `${file}?ref=${encodeURIComponent(i.branch)}`
      )
      if (Array.isArray(existing)) throw new Error(`${i.path} is a folder, not a file.`)
      const res = await gh<{ commit: { sha: string; html_url: string } }>(
        file,
        post(
          {
            message: i.message,
            branch: i.branch,
            content: Buffer.from(i.content, 'utf8').toString('base64'),
            ...(existing ? { sha: existing.sha } : {})
          },
          'PUT'
        )
      )
      return {
        status: `${existing ? 'Updated' : 'Created'} ${i.path} on ${i.branch}${created ? ' (new branch)' : ''}`,
        commit: res.commit.sha,
        url: res.commit.html_url
      }
    },
    summary: () => 'Committed'
  }),

  github_create_pull_request: defineTool({
    description:
      'Open a pull request from a branch that already has commits (for example ones made with github_commit_file).',
    input: z.object({
      ...repoInput,
      head: z.string().describe('Branch with the changes'),
      base: z.string().optional().describe('Branch to merge into; defaults to the default branch'),
      title: z.string(),
      body: z.string().describe('What changed and why, in Markdown'),
      draft: z.boolean().default(false)
    }),
    label: (i) => `Opening pull request in ${i.owner}/${i.repo}`,
    approval: (i) => ({
      title: `Open this ${i.draft ? 'draft ' : ''}pull request?`,
      confirmLabel: 'Open pull request',
      fields: [
        { label: 'Repository', value: `${i.owner}/${i.repo}` },
        { label: 'From', value: i.head },
        { label: 'Into', value: i.base ?? 'the default branch' },
        { label: 'Title', value: i.title }
      ],
      body: i.body
    }),
    run: async (i) => {
      const repoPath = `/repos/${i.owner}/${i.repo}`
      const base = i.base ?? (await gh<RepoInfo>(repoPath)).default_branch
      const pr = await gh<{ number: number; html_url: string }>(
        `${repoPath}/pulls`,
        post({ title: i.title, body: i.body, head: i.head, base, draft: i.draft })
      )
      return { number: pr.number, url: pr.html_url, status: 'Pull request opened' }
    },
    summary: () => 'Pull request opened'
  }),

  github_review_pull_request: defineTool({
    description:
      'Submit a review on a pull request: approve it, request changes, or leave a review comment. Read the pull request with github_read first.',
    input: target.extend({
      decision: z.enum(['approve', 'request_changes', 'comment']),
      body: z.string().describe('The review text. Required unless approving.').default('')
    }),
    label: (i) => `Reviewing ${i.owner}/${i.repo}#${i.number}`,
    approval: (i) => ({
      title: 'Submit this review?',
      confirmLabel: { approve: 'Approve', request_changes: 'Request changes', comment: 'Submit' }[
        i.decision
      ],
      fields: [
        { label: 'Pull request', value: `${i.owner}/${i.repo}#${i.number}` },
        {
          label: 'Decision',
          value: {
            approve: 'Approve',
            request_changes: 'Request changes',
            comment: 'Comment only'
          }[i.decision]
        }
      ],
      body: i.body || undefined
    }),
    run: async (i) => {
      if (i.decision !== 'approve' && !i.body.trim()) {
        throw new Error('This kind of review needs text saying what should change.')
      }
      const review = await gh<{ html_url: string }>(
        `/repos/${i.owner}/${i.repo}/pulls/${i.number}/reviews`,
        post({
          event: { approve: 'APPROVE', request_changes: 'REQUEST_CHANGES', comment: 'COMMENT' }[
            i.decision
          ],
          ...(i.body.trim() ? { body: i.body } : {})
        })
      )
      return { url: review.html_url, status: 'Review submitted' }
    },
    summary: () => 'Review submitted'
  }),

  github_merge_pull_request: defineTool({
    description:
      'Merge a pull request. Only when the user asked for it to be merged. GitHub refuses if checks or required reviews are not satisfied.',
    input: target.extend({ method: z.enum(['merge', 'squash', 'rebase']).default('merge') }),
    label: (i) => `Merging ${i.owner}/${i.repo}#${i.number}`,
    approval: (i) => ({
      title: 'Merge this pull request?',
      confirmLabel: 'Merge',
      fields: [
        { label: 'Pull request', value: `${i.owner}/${i.repo}#${i.number}` },
        {
          label: 'Method',
          value: { merge: 'Merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' }[
            i.method
          ]
        }
      ]
    }),
    run: async (i) => {
      const res = await gh<{ merged: boolean; sha: string; message: string }>(
        `/repos/${i.owner}/${i.repo}/pulls/${i.number}/merge`,
        post({ merge_method: i.method }, 'PUT')
      )
      return { merged: res.merged, commit: res.sha, status: res.message }
    },
    summary: () => 'Merged'
  })
}
