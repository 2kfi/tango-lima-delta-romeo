import assert from 'node:assert/strict'
import test from 'node:test'
import { isLoopbackHostname } from '../src/client/license-mode.ts'

test('allows keyless local preview on loopback hostnames', () => {
  assert.equal(isLoopbackHostname('localhost'), true)
  assert.equal(isLoopbackHostname('LOCALHOST'), true)
  assert.equal(isLoopbackHostname('127.0.0.1'), true)
  assert.equal(isLoopbackHostname('127.42.0.9'), true)
  assert.equal(isLoopbackHostname('[::1]'), true)
  assert.equal(isLoopbackHostname('::1'), true)
})

test('does not treat LAN or public hostnames as keyless preview hosts', () => {
  assert.equal(isLoopbackHostname('10.1.1.180'), false)
  assert.equal(isLoopbackHostname('192.168.1.20'), false)
  assert.equal(isLoopbackHostname('example.com'), false)
  assert.equal(isLoopbackHostname('board.localhost'), false)
  assert.equal(isLoopbackHostname('127.0.0.999'), false)
})
