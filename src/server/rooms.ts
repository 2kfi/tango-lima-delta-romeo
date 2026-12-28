import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { NodeSqliteWrapper, SQLiteSyncStorage, TLSocketRoom } from '@tldraw/sync-core'

const rooms = new Map<string, { room: TLSocketRoom<any, void>; db: DatabaseSync }>()

export function makeOrLoadRoom(roomId: string, dataDir: string): TLSocketRoom<any, void> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) {
    throw new Error('Invalid room ID')
  }

  const existing = rooms.get(roomId)
  if (existing && !existing.room.isClosed()) {
    return existing.room
  }

  const roomsDirectory = resolve(dataDir, 'rooms')
  mkdirSync(roomsDirectory, { recursive: true })

  const db = new DatabaseSync(join(roomsDirectory, `${roomId}.sqlite`))
  const sql = new NodeSqliteWrapper(db)
  const storage = new SQLiteSyncStorage({ sql })

  let room: TLSocketRoom<any, void>
  room = new TLSocketRoom({
    storage,
    onSessionRemoved(_room, args) {
      if (args.numSessionsRemaining === 0) {
        room.close()
        db.close()
        rooms.delete(roomId)
      }
    },
  })

  rooms.set(roomId, { room, db })
  return room
}
