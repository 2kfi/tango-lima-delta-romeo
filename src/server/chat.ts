import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type ChatMessage = {
  id: number
  roomId: string
  username: string
  content: string
  createdAt: string
}

type ChatRow = {
  id: number
  room_id: string
  username: string
  content: string
  created_at: string
}

export function normalizeChatRoomId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 80) return null
  return /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : null
}

export function normalizeChatContent(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const content = value.trim()
  if (content.length < 1 || content.length > 2000) return null
  return content
}

function toMessage(row: ChatRow): ChatMessage {
  return {
    id: Number(row.id),
    roomId: row.room_id,
    username: row.username,
    content: row.content,
    createdAt: row.created_at,
  }
}

export function createChatStore(dataDirectory: string) {
  const directory = resolve(dataDirectory)
  mkdirSync(directory, { recursive: true })
  const database = new DatabaseSync(join(directory, 'chat.sqlite'))

  database.exec(
    'PRAGMA journal_mode = WAL;\n' +
    'PRAGMA foreign_keys = ON;\n' +
    'CREATE TABLE IF NOT EXISTS messages (\n' +
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,\n' +
    '  room_id TEXT NOT NULL,\n' +
    '  username TEXT NOT NULL,\n' +
    '  content TEXT NOT NULL,\n' +
    '  created_at TEXT NOT NULL\n' +
    ');\n' +
    'CREATE INDEX IF NOT EXISTS messages_room_id_id_idx ON messages(room_id, id);'
  )

  const insertMessage = database.prepare(
    'INSERT INTO messages (room_id, username, content, created_at) VALUES (?, ?, ?, ?)'
  )
  const findMessage = database.prepare(
    'SELECT id, room_id, username, content, created_at FROM messages WHERE id = ?'
  )
  const latestMessages = database.prepare(
    'SELECT id, room_id, username, content, created_at FROM (' +
    'SELECT id, room_id, username, content, created_at FROM messages ' +
    'WHERE room_id = ? ORDER BY id DESC LIMIT 100) ORDER BY id ASC'
  )
  const messagesAfter = database.prepare(
    'SELECT id, room_id, username, content, created_at FROM messages ' +
    'WHERE room_id = ? AND id > ? ORDER BY id ASC LIMIT 100'
  )

  function list(roomIdValue: unknown, after?: number): ChatMessage[] {
    const roomId = normalizeChatRoomId(roomIdValue)
    if (!roomId) return []
    const rows = (after === undefined
      ? latestMessages.all(roomId)
      : messagesAfter.all(roomId, after)) as unknown as ChatRow[]
    return rows.map(toMessage)
  }

  function send(roomIdValue: unknown, username: string, contentValue: unknown): ChatMessage {
    const roomId = normalizeChatRoomId(roomIdValue)
    const content = normalizeChatContent(contentValue)
    if (!roomId || !content) throw new Error('Invalid chat message.')
    const createdAt = new Date().toISOString()
    const result = insertMessage.run(roomId, username, content, createdAt)
    const row = findMessage.get(Number(result.lastInsertRowid)) as unknown as ChatRow | undefined
    if (!row) throw new Error('The chat message could not be read after saving.')
    return toMessage(row)
  }

  return {
    list,
    send,
    close: () => database.close(),
  }
}

export type ChatStore = ReturnType<typeof createChatStore>
