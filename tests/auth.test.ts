import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
