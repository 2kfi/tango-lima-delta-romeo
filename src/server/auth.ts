import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

export type AuthUser = {
  id: string
  username: string
  role: 'admin' | 'member'
}

type UserRow = AuthUser & {
  password_hash: string
  salt: string
}

type SessionRow = AuthUser & {
  expires_at: number
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const PASSWORD_KEY_BYTES = 64
const PASSWORD_SCRYPT_OPTIONS = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
}
const DUMMY_SALT = Buffer.from('tldr-dummy-salt-v1')

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      PASSWORD_KEY_BYTES,
      PASSWORD_SCRYPT_OPTIONS,
      (error, key) => {
        if (error) reject(error)
        else resolve(Buffer.from(key))
      }
    )
  })
}

function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function normalizeUsername(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const username = value.trim().toLowerCase()
  return /^[a-z0-9_.-]{3,32}$/.test(username) ? username : null
}

export function validatePassword(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 12 &&
    value.length <= 128 &&
    Buffer.byteLength(value, 'utf8') <= 512
  )
}

export function createAuthStore(dataDirectory: string) {
  const dataDir = resolve(dataDirectory)
  mkdirSync(dataDir, { recursive: true })

  const db = new DatabaseSync(join(dataDir, 'auth.sqlite'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
  `)
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())

  const insertUser = db.prepare(
    'INSERT INTO users (id, username, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )

  async function prepareUser(username: string, password: string, role: AuthUser['role']) {
    const salt = randomBytes(16)
    const passwordHash = await derivePassword(password, salt)
    return {
      id: randomBytes(16).toString('hex'),
      username,
      passwordHash: passwordHash.toString('hex'),
      salt: salt.toString('hex'),
      role,
      createdAt: new Date().toISOString(),
    }
  }

  function userCount(): number {
    const row = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
    return Number(row.count)
  }

  async function createFirstAdmin(username: string, password: string): Promise<AuthUser | null> {
    const prepared = await prepareUser(username, password, 'admin')
    db.exec('BEGIN IMMEDIATE')
    try {
      if (userCount() !== 0) {
        db.exec('ROLLBACK')
        return null
      }

      insertUser.run(
        prepared.id,
        prepared.username,
        prepared.passwordHash,
        prepared.salt,
        prepared.role,
        prepared.createdAt
      )
      db.exec('COMMIT')
      return { id: prepared.id, username, role: 'admin' }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  async function createMember(username: string, password: string): Promise<AuthUser | null> {
    const prepared = await prepareUser(username, password, 'member')
    try {
      insertUser.run(
        prepared.id,
        prepared.username,
        prepared.passwordHash,
        prepared.salt,
        prepared.role,
        prepared.createdAt
      )
      return { id: prepared.id, username, role: 'member' }
    } catch {
      return null
    }
  }

  async function verifyCredentials(username: string, password: string): Promise<AuthUser | null> {
    const row = db.prepare(
      'SELECT id, username, password_hash, salt, role FROM users WHERE username = ? COLLATE NOCASE'
    ).get(username) as UserRow | undefined

    const salt = row ? Buffer.from(row.salt, 'hex') : DUMMY_SALT
    const expected = row ? Buffer.from(row.password_hash, 'hex') : Buffer.alloc(PASSWORD_KEY_BYTES)
    const actual = await derivePassword(password, salt)

    if (!row || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return null
    }

    return { id: row.id, username: row.username, role: row.role }
  }

  function createSession(userId: string): string {
    const token = randomBytes(32).toString('base64url')
    const now = Date.now()
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now)
    db.prepare(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).run(hashSessionToken(token), userId, now + SESSION_TTL_MS, now)
    return token
  }

  function getSession(token: string | undefined): { user: AuthUser; expiresAt: number } | null {
    if (!token || token.length > 128) return null

    const tokenHash = hashSessionToken(token)
    const now = Date.now()
    const row = db.prepare(`
      SELECT users.id, users.username, users.role, sessions.expires_at
      FROM sessions
      INNER JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ? AND sessions.expires_at > ?
    `).get(tokenHash, now) as SessionRow | undefined

    if (!row) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ? AND expires_at <= ?').run(tokenHash, now)
      return null
    }

    return {
      user: { id: row.id, username: row.username, role: row.role },
      expiresAt: row.expires_at,
    }
  }

  function getSessionUser(token: string | undefined): AuthUser | null {
    return getSession(token)?.user ?? null
  }

  function revokeSession(token: string | undefined): void {
    if (!token || token.length > 128) return
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token))
  }

  return {
    userCount,
    createFirstAdmin,
    createMember,
    verifyCredentials,
    createSession,
    getSessionUser,
    getSession,
    revokeSession,
    close: () => db.close(),
  }
}

export type AuthStore = ReturnType<typeof createAuthStore>
export const SESSION_COOKIE_NAME = 'tldr_session'
export const SESSION_MAX_AGE_SECONDS = SESSION_TTL_MS / 1000
