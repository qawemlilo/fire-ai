import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

// All secrets live in one JSON object, encrypted with the OS keychain via safeStorage.
// Nothing in here is ever sent to the renderer.

let cache: Record<string, string> | null = null

const file = (): string => join(app.getPath('userData'), 'secrets.bin')

function load(): Record<string, string> {
  if (cache) return cache
  cache = {}
  if (existsSync(file())) {
    try {
      cache = JSON.parse(safeStorage.decryptString(readFileSync(file())))
    } catch (err) {
      console.error('Could not read the secret store; starting empty.', err)
    }
  }
  return cache!
}

function save(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this system, so keys cannot be saved.')
  }
  writeFileSync(file(), safeStorage.encryptString(JSON.stringify(load())), { mode: 0o600 })
}

export function getSecret(key: string): string | undefined {
  return load()[key] || undefined
}

export function setSecret(key: string, value: string | undefined): void {
  const all = load()
  if (value) all[key] = value
  else delete all[key]
  save()
}

export function getSecretJson<T>(key: string): T | undefined {
  const raw = getSecret(key)
  return raw ? (JSON.parse(raw) as T) : undefined
}

export function setSecretJson(key: string, value: unknown): void {
  setSecret(key, value === undefined ? undefined : JSON.stringify(value))
}
