import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import websocketPlugin from '@fastify/websocket'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { RawData } from 'ws'
import { makeOrLoadRoom } from './rooms.js'

const HOST = process.env.HOST ?? '0.0.0.0'
const PORT = Number(process.env.PORT ?? 3000)
const DATA_DIR = resolve(process.env.DATA_DIR ?? './data')
const ASSET_DIR = join(DATA_DIR, 'assets')
const ROOMS_DIR = join(DATA_DIR, 'rooms')
const MAX_ASSET_BYTES = 25 * 1024 * 1024

const MIME_TYPES: Record<string, string> = {
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.pdf': 'application/pdf',
}

const app = Fastify({
  logger: true,
  bodyLimit: MAX_ASSET_BYTES,
})

await mkdir(ASSET_DIR, { recursive: true })
await mkdir(ROOMS_DIR, { recursive: true })
await app.register(websocketPlugin)

// Uploaded files are streamed directly to disk instead of being buffered in memory.
app.addContentTypeParser('*', (_request, _payload, done) => done(null))

app.get('/healthz', async () => ({ status: 'ok' }))

// License keys are public client-side keys by design. Read it at runtime so the
// Docker image does not need to be rebuilt when the key is changed.
app.get('/api/config', async () => ({
  licenseKey: process.env.TLDRAW_LICENSE_KEY ?? '',
}))

// Boards are discovered from the durable SQLite room files. Reading the WAL file
// timestamp as well keeps the "last edited" indicator accurate before checkpoints.
app.get('/api/boards', async () => {
  const entries = await readdir(ROOMS_DIR, { withFileTypes: true })
  const boards = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.sqlite'))
      .map(async (entry) => {
        const id = entry.name.slice(0, -'.sqlite'.length)
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return null

        const databasePath = join(ROOMS_DIR, entry.name)
        let updatedAt = (await stat(databasePath)).mtimeMs

        try {
          updatedAt = Math.max(updatedAt, (await stat(`${databasePath}-wal`)).mtimeMs)
        } catch {
          // No WAL file is expected when SQLite has checkpointed its latest changes.
        }

        return {
          id,
          name: `Board ${id.slice(0, 6)}`,
          updatedAt: new Date(updatedAt).toISOString(),
        }
      })
  )

  return boards
    .filter((board): board is NonNullable<typeof board> => board !== null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
})

app.get<{
  Params: { roomId: string }
  Querystring: { sessionId?: string }
}>(
  '/connect/:roomId',
  { websocket: true },
  (socket, request) => {
    const { roomId } = request.params
    const sessionId = request.query.sessionId

    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId) || !sessionId || sessionId.length > 128) {
      socket.close(1008, 'Invalid room or session')
      return
    }

    // Attach a message listener before loading the room. Any early messages are
    // replayed after TLSocketRoom has attached its own listeners.
    const earlyMessages: RawData[] = []
    const collectEarlyMessage = (message: RawData) => earlyMessages.push(message)
    socket.on('message', collectEarlyMessage)

    const room = makeOrLoadRoom(roomId, DATA_DIR)
    room.handleSocketConnect({ sessionId, socket })

    socket.off('message', collectEarlyMessage)
    for (const message of earlyMessages) {
      socket.emit('message', message)
    }
  }
)

app.put<{ Params: { assetId: string } }>('/uploads/:assetId', async (request, reply) => {
  const { assetId } = request.params
  if (!/^[a-zA-Z0-9._-]{1,180}$/.test(assetId) || assetId === '.' || assetId === '..') {
    return reply.code(400).send({ error: 'Invalid asset ID' })
  }

  const destination = join(ASSET_DIR, assetId)
  let received = 0

  const sizeLimit = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      if (received > MAX_ASSET_BYTES) {
        callback(new Error('ASSET_LIMIT_EXCEEDED'))
      } else {
        callback(null, chunk)
      }
    },
  })

  try {
    await pipeline(request.raw, sizeLimit, createWriteStream(destination))
    return reply.send({ ok: true })
  } catch (error) {
    await rm(destination, { force: true })

    if (received > MAX_ASSET_BYTES) {
      return reply.code(413).send({ error: 'Asset exceeds the 25 MB upload limit' })
    }

    request.log.error(error)
    return reply.code(500).send({ error: 'Asset upload failed' })
  }
})

app.get<{ Params: { assetId: string } }>('/uploads/:assetId', async (request, reply) => {
  const { assetId } = request.params
  if (!/^[a-zA-Z0-9._-]{1,180}$/.test(assetId) || assetId === '.' || assetId === '..') {
    return reply.code(400).send({ error: 'Invalid asset ID' })
  }

  try {
    const file = await readFile(join(ASSET_DIR, assetId))
    const contentType = MIME_TYPES[extname(assetId).toLowerCase()] ?? 'application/octet-stream'

    reply
      .header('Content-Type', contentType)
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')

    if (contentType === 'image/svg+xml') {
      reply.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    }

    return reply.send(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return reply.code(404).send({ error: 'Asset not found' })
    }

    request.log.error(error)
    return reply.code(500).send({ error: 'Unable to read asset' })
  }
})

// The frontend is built into /app/dist in the production Docker image.
const distDirectory = resolve(process.cwd(), 'dist')
if (existsSync(distDirectory)) {
  await app.register(fastifyStatic, {
    root: distDirectory,
    prefix: '/',
    index: ['index.html'],
  })
} else {
  app.log.info('No production frontend found; use the Vite dev server during development')
}

try {
  await app.listen({ host: HOST, port: PORT })
} catch (error) {
  app.log.error(error)
  process.exit(1)
}
