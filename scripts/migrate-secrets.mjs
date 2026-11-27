// One-off: re-encrypt secrets.bin from the old "ai-assistant" safeStorage key to the "FireAI" one.
// Quit the app first. macOS will ask for keychain access twice. No secret values are printed.
//
//   node scripts/migrate-secrets.mjs

import { execFileSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const OLD = 'ai-assistant'
const NEW = 'FireAI'
const file = join(homedir(), 'Library', 'Application Support', NEW, 'secrets.bin')

// Chromium's macOS os_crypt scheme: "v10" + AES-128-CBC, key = PBKDF2-SHA1(keychain password).
const PREFIX = Buffer.from('v10')
const IV = Buffer.alloc(16, ' ')

function key(name) {
  const password = execFileSync(
    'security',
    ['find-generic-password', '-w', '-s', `${name} Safe Storage`, '-a', `${name} Key`],
    { encoding: 'utf8' }
  ).trim()
  return pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1')
}

const blob = readFileSync(file)
if (!blob.subarray(0, 3).equals(PREFIX)) throw new Error('Unexpected secrets.bin format.')

const decipher = createDecipheriv('aes-128-cbc', key(OLD), IV)
const plain = Buffer.concat([decipher.update(blob.subarray(3)), decipher.final()])
const count = Object.keys(JSON.parse(plain.toString('utf8'))).length // throws if the key was wrong

const cipher = createCipheriv('aes-128-cbc', key(NEW), IV)
const out = Buffer.concat([PREFIX, cipher.update(plain), cipher.final()])

copyFileSync(file, `${file}.bak`)
writeFileSync(file, out, { mode: 0o600 })
console.log(`Re-encrypted ${count} secret(s) for ${NEW}. Backup: ${file}.bak`)
