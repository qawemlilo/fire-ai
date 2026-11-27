import { shell } from 'electron'
import { createHash, randomBytes } from 'crypto'
import { createServer } from 'http'
import type { AddressInfo } from 'net'
import { getSecret, getSecretJson, setSecretJson } from '../../store/secrets'
import { getSettings } from '../../store/settings'

const TOKENS = 'google.tokens'

const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.modify', // read, draft and send mail
  'https://www.googleapis.com/auth/calendar.events', // read and create events
  'https://www.googleapis.com/auth/drive' // search, read, create, edit and delete files
]

interface Tokens {
  accessToken: string
  refreshToken: string
  expiresAt: number
  email?: string
}

export class NotConnectedError extends Error {}

let signedOut: () => void = () => {}

/** Called when Google ends the sign-in by itself, so the windows can show it. */
export function onGoogleSignedOut(listener: () => void): void {
  signedOut = listener
}

const b64url = (b: Buffer): string => b.toString('base64url')

function credentials(): { clientId: string; clientSecret: string } {
  const clientId = getSettings().googleClientId
  const clientSecret = getSecret('google.clientSecret')
  if (!clientId || !clientSecret) {
    throw new Error('Add your Google OAuth client ID and secret in Settings first.')
  }
  return { clientId, clientSecret }
}

/** Google refusing a grant for good: a sign-in that expired or was revoked, or a used code. */
class RevokedError extends Error {}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params)
  })
  const json = (await res.json()) as Record<string, unknown>
  if (!res.ok) {
    const message = `Google sign-in failed: ${json.error_description ?? json.error ?? res.status}`
    throw json.error === 'invalid_grant' ? new RevokedError(message) : new Error(message)
  }
  return json
}

/** Waits for Google to redirect the browser back to a one-off local port, and returns the code. */
function waitForCode(state: string): Promise<{ redirectUri: string; code: Promise<string> }> {
  return new Promise((resolveSetup, rejectSetup) => {
    let settle: { resolve: (c: string) => void; reject: (e: Error) => void }
    const code = new Promise<string>((resolve, reject) => (settle = { resolve, reject }))
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (!url.searchParams.has('state')) {
        res.writeHead(404).end()
        return
      }
      const ok = url.searchParams.get('state') === state && url.searchParams.has('code')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        `<body style="font-family:system-ui;padding:3rem"><h2>${
          ok ? 'Google is connected.' : 'Sign-in did not complete.'
        }</h2><p>You can close this tab and return to the app.</p></body>`
      )
      server.close()
      clearTimeout(timer)
      if (ok) settle.resolve(url.searchParams.get('code')!)
      else
        settle.reject(
          new Error(`Google sign-in was cancelled (${url.searchParams.get('error') ?? 'no code'}).`)
        )
    })
    const timer = setTimeout(() => {
      server.close()
      settle.reject(new Error('Google sign-in timed out after 5 minutes. Try connecting again.'))
    }, 5 * 60_000)
    server.on('error', rejectSetup)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolveSetup({ redirectUri: `http://127.0.0.1:${port}`, code })
    })
  })
}

export async function connectGoogle(): Promise<void> {
  const { clientId, clientSecret } = credentials()
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  const { redirectUri, code } = await waitForCode(state)

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent'
  }).toString()
  await shell.openExternal(authUrl.toString())

  const json = await tokenRequest({
    grant_type: 'authorization_code',
    code: await code,
    code_verifier: verifier,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri
  })
  if (!json.refresh_token)
    throw new Error('Google did not return a refresh token. Try connecting again.')

  const tokens: Tokens = {
    accessToken: json.access_token as string,
    refreshToken: json.refresh_token as string,
    expiresAt: Date.now() + (json.expires_in as number) * 1000
  }
  const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.accessToken}` }
  })
  if (info.ok) tokens.email = ((await info.json()) as { email?: string }).email
  setSecretJson(TOKENS, tokens)
}

export function disconnectGoogle(): void {
  const tokens = getSecretJson<Tokens>(TOKENS)
  if (tokens) {
    // Best effort: also revoke the grant at Google.
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokens.refreshToken)}`, {
      method: 'POST'
    }).catch(() => {})
  }
  setSecretJson(TOKENS, undefined)
}

export function googleStatus(): { connected: boolean; email?: string } {
  const tokens = getSecretJson<Tokens>(TOKENS)
  return { connected: Boolean(tokens), email: tokens?.email }
}

async function accessToken(): Promise<string> {
  const tokens = getSecretJson<Tokens>(TOKENS)
  if (!tokens) throw new NotConnectedError('Google is not connected. Connect it in Settings.')
  if (tokens.expiresAt - Date.now() > 60_000) return tokens.accessToken

  const { clientId, clientSecret } = credentials()
  const json = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: tokens.refreshToken,
    client_id: clientId,
    client_secret: clientSecret
  }).catch((err: unknown) => {
    // Google has ended the sign-in: it expired (after a week, for an OAuth app still in
    // testing) or access was taken away. Asking again can never work, so the sign-in is
    // forgotten and the app says Google needs connecting, instead of failing at every check.
    if (err instanceof RevokedError) {
      setSecretJson(TOKENS, undefined)
      signedOut()
      throw new NotConnectedError(
        'Google has signed FireAI out (the sign-in expired or was revoked). Connect Google again in Settings.'
      )
    }
    throw err
  })
  tokens.accessToken = json.access_token as string
  tokens.expiresAt = Date.now() + (json.expires_in as number) * 1000
  setSecretJson(TOKENS, tokens)
  return tokens.accessToken
}

/** Authenticated request to a Google API. Throws with Google's own message on failure. */
export async function gfetch(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${await accessToken()}` }
  })
  if (!res.ok) {
    const body = await res.text()
    let message = body.slice(0, 300)
    try {
      message = JSON.parse(body).error?.message ?? message
    } catch {
      // not JSON; keep the raw text
    }
    // A connection made before the app asked for a permission it now needs.
    const hint =
      res.status === 403 && /insufficient.*(scope|permission)/i.test(body)
        ? ' This Google connection was made without the permission this needs. Disconnect Google in Settings and connect again to grant it.'
        : ''
    throw new Error(`Google API error ${res.status}: ${message}${hint}`)
  }
  return res
}

export async function gjson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = init.body ? { 'Content-Type': 'application/json', ...init.headers } : init.headers
  return (await gfetch(url, { ...init, headers })).json() as Promise<T>
}
