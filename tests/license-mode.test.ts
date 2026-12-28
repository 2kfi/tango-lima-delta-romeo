import assert from 'node:assert/strict'
import test from 'node:test'
import { isLoopbackHostname, isTldrawDevelopmentContext } from '../src/client/license-mode.ts'

test('treats non-HTTPS origins as development, including LAN HTTP', () => {
  assert.equal(isTldrawDevelopmentContext('http:', 'localhost'), true)
  assert.equal(isTldrawDevelopmentContext('http:', '127.0.0.1'), true)
  assert.equal(isTldrawDevelopmentContext('http:', '10.1.1.180'), true)
  assert.equal(isTldrawDevelopmentContext('http:', '192.168.1.20'), true)
  assert.equal(isTldrawDevelopmentContext('http:', 'boards.example.com'), true)
})

test('treats HTTPS loopback origins as development', () => {
  assert.equal(isTldrawDevelopmentContext('https:', 'localhost'), true)
  assert.equal(isTldrawDevelopmentContext('https:', '127.42.0.9'), true)
  assert.equal(isTldrawDevelopmentContext('https:', '[::1]'), true)
})

test('requires a key for HTTPS non-loopback hostnames', () => {
  assert.equal(isTldrawDevelopmentContext('https:', '10.1.1.180'), false)
  assert.equal(isTldrawDevelopmentContext('https:', '192.168.1.20'), false)
  assert.equal(isTldrawDevelopmentContext('https:', 'example.com'), false)
  assert.equal(isTldrawDevelopmentContext('https:', 'board.localhost'), false)
})

test('recognizes only valid loopback IPv4 and IPv6 hostnames', () => {
  assert.equal(isLoopbackHostname('127.0.0.1'), true)
  assert.equal(isLoopbackHostname('127.42.0.9'), true)
  assert.equal(isLoopbackHostname('127.0.0.999'), false)
  assert.equal(isLoopbackHostname('10.1.1.180'), false)
  assert.equal(isLoopbackHostname('::1'), true)
})
