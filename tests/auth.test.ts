import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import {
  createAuthStore,
  normalizeUsername,
  validatePassword,
} from '../src/server/auth.js'

test('username normalization and password validation', () => {
  assert.equal(normalizeUsername('  Arkan_01  '), 'arkan_01')
  assert.equal(normalizeUsername('abc'), 'abc')
  assert.equal(normalizeUsername('ab'), null)
  assert.equal(normalizeUsername('two words'), null)
  assert.equal(normalizeUsername('../admin'), null)
  assert.equal(normalizeUsername(null), null)

  assert.equal(validatePassword('correct-horse-battery'), true)
  assert.equal(validatePassword('short'), false)
  assert.equal(validatePassword('x'.repeat(129)), false)
  assert.equal(validatePassword(123456789012), false)
})

test('auth store creates users, verifies credentials, and revokes sessions', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'tldr-auth-test-'))
  const auth = createAuthStore(dataDir)

  try {
    const password = 'correct-horse-battery-staple'

    assert.equal(auth.userCount(), 0)

    const admin = await auth.createFirstAdmin('admin_user', password)
    assert.ok(admin)
    assert.equal(admin.username, 'admin_user')
    assert.equal(admin.role, 'admin')
    assert.equal(auth.userCount(), 1)

    // The first-admin operation must only succeed once.
    assert.equal(await auth.createFirstAdmin('another_admin', password), null)
    assert.equal(auth.userCount(), 1)

    const member = await auth.createMember('board_member', password)
    assert.ok(member)
    assert.equal(member.role, 'member')
    assert.equal(auth.userCount(), 2)

    // Duplicate usernames must not create another account.
    assert.equal(await auth.createMember('board_member', password), null)
    assert.equal(auth.userCount(), 2)

    assert.deepEqual(await auth.verifyCredentials('admin_user', password), admin)
    assert.equal(await auth.verifyCredentials('admin_user', 'incorrect-password'), null)
    assert.equal(await auth.verifyCredentials('missing_user', password), null)

    const token = auth.createSession(admin.id)
    assert.ok(token.length >= 40)
    assert.deepEqual(auth.getSessionUser(token), admin)
    assert.equal(auth.getSession(undefined), null)

    auth.revokeSession(token)
    assert.equal(auth.getSessionUser(token), null)
  } finally {
    auth.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})

async function startServer(env: Record<string, string> = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'tldr-server-test-'))
  const port = 31000 + Math.floor(Math.random() * 20000)
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
    cwd: join(import.meta.dirname, '..'),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
      NODE_ENV: 'test',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout.on('data', (d: Buffer) => { logs += d.toString() })
  child.stderr.on('data', (d: Buffer) => { logs += d.toString() })
  const base = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${logs}`)
    try {
      const r = await fetch(`${base}/healthz`)
      if (r.ok) return { child, base, dataDir, logs: () => logs }
    } catch {}
    await delay(100)
  }
  child.kill('SIGKILL')
  throw new Error(`server did not start:\n${logs}`)
}

async function stopServer(server: Awaited<ReturnType<typeof startServer>>) {
  server.child.kill('SIGTERM')
  await Promise.race([
    new Promise((resolve) => server.child.once('exit', resolve)),
    delay(3000).then(() => server.child.kill('SIGKILL')),
  ])
  await rm(server.dataDir, { recursive: true, force: true })
}

test('setup returns concrete recovery message when SETUP_TOKEN is missing', async () => {
  const server = await startServer({ SETUP_TOKEN: '' })
  try {
    const response = await fetch(`${server.base}/api/auth/setup`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: server.base,
      },
      body: JSON.stringify({ username: 'admin_user', password: 'correct-horse-battery-staple', setupToken: 'anything' }),
    })
    const body = await response.json() as { error?: string }
    assert.equal(response.status, 503)
    assert.match(body.error ?? '', /SETUP_TOKEN/)
    assert.match(body.error ?? '', /restart/i)
  } finally {
    await stopServer(server)
  }
})

test('setup rejects invalid token when SETUP_TOKEN is configured', async () => {
  const server = await startServer({ SETUP_TOKEN: 'a'.repeat(32) })
  try {
    const response = await fetch(`${server.base}/api/auth/setup`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: server.base,
      },
      body: JSON.stringify({ username: 'admin_user', password: 'correct-horse-battery-staple', setupToken: 'wrong-token' }),
    })
    const body = await response.json() as { error?: string }
    assert.equal(response.status, 403)
    assert.equal(body.error, 'The initial setup token is missing or invalid.')
  } finally {
    await stopServer(server)
  }
})

test('login rate limit returns actionable retry timing', async () => {
  const server = await startServer({ SETUP_TOKEN: 'a'.repeat(32) })
  try {
    let lastResponse: Response | null = null
    let lastBody: { error?: string; message?: string } = {}
    for (let i = 0; i < 8; i++) {
      lastResponse = await fetch(`${server.base}/api/auth/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: server.base,
        },
        body: JSON.stringify({ username: 'admin_user', password: 'wrong-password-1234' }),
      })
      lastBody = await lastResponse.json() as { error?: string; message?: string }
      if (lastResponse.status === 429) break
    }

    assert.equal(lastResponse?.status, 429)
    assert.match(lastBody.error ?? '', /Too many attempts/i)
    assert.match(lastBody.error ?? '', /try again in/i)
    assert.match(lastBody.error ?? '', /\d+\s+(second|minute|hour|day)/i)
    assert.equal(lastResponse?.headers.get('retry-after') !== null, true)
  } finally {
    await stopServer(server)
  }
})
