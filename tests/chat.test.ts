import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  createChatStore,
  normalizeChatContent,
  normalizeChatRoomId,
} from '../src/server/chat.js'

test('chat input validation keeps room identifiers and messages bounded', () => {
  assert.equal(normalizeChatRoomId('workspace'), 'workspace')
  assert.equal(normalizeChatRoomId('board_01'), 'board_01')
  assert.equal(normalizeChatRoomId('../private'), null)
  assert.equal(normalizeChatRoomId(''), null)
  assert.equal(normalizeChatContent('  hello team  '), 'hello team')
  assert.equal(normalizeChatContent('   '), null)
  assert.equal(normalizeChatContent('x'.repeat(2001)), null)
  assert.equal(normalizeChatContent(42), null)
})

test('chat store persists messages and keeps room history isolated', async () => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'tldr-chat-test-'))
  const chat = createChatStore(dataDirectory)

  try {
    const first = chat.send('board_a', 'arkan', '  First note  ')
    const second = chat.send('board_a', 'teammate', 'Second note')
    chat.send('board_b', 'teammate', 'A different board')

    assert.equal(first.content, 'First note')
    assert.equal(first.username, 'arkan')
    assert.equal(second.id > first.id, true)
    assert.deepEqual(chat.list('board_a').map((message) => message.content), ['First note', 'Second note'])
    assert.deepEqual(chat.list('board_b').map((message) => message.content), ['A different board'])
    assert.deepEqual(chat.list('board_a', first.id).map((message) => message.id), [second.id])
    assert.deepEqual(chat.list('board_a', second.id), [])
    chat.close()

    const reopened = createChatStore(dataDirectory)
    try {
      assert.deepEqual(reopened.list('board_a').map((message) => message.content), ['First note', 'Second note'])
    } finally {
      reopened.close()
    }
  } finally {
    await rm(dataDirectory, { recursive: true, force: true })
  }
})
