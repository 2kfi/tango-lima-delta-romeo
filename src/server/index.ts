import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { createHash, timingSafeEqual } from 'node:crypto'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import websocketPlugin from '@fastify/websocket'
import { existsSync } from 'node:fs'
import { mkdir, open, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { RawData, WebSocket } from 'ws'
import {
  createAuthStore,
  normalizeUsername,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  validatePassword,
} from './auth.js'
import { makeOrLoadRoom } from './rooms.js'
import { projectFileRoutes } from './project-files.js'
import { createChatStore, normalizeChatContent, normalizeChatRoomId } from './chat.js'

const HOST = process.env.HOST ?? '0.0.0.0'
const PORT = Number(process.env.PORT ?? 3000)
const DATA_DIR = resolve(process.env.DATA_DIR ?? './data')
const ASSET_DIR = join(DATA_DIR, 'assets')
const ROOMS_DIR = join(DATA_DIR, 'rooms')
const BOARD_META_PATH = join(DATA_DIR, 'board-meta.json')
const MAX_ASSET_BYTES = 25 * 1024 * 1024

async function readBoardMeta(): Promise<Record<string, { name?: string }>> {
  try { return JSON.parse(await readFile(BOARD_META_PATH, 'utf8')) as Record<string, { name?: string }> } catch { return {} }
}
async function writeBoardMeta(meta: Record<string, { name?: string }>) {
  await writeFile(BOARD_META_PATH, JSON.stringify(meta, null, 2) + '\n', { mode: 0o600 })
}
function normalizeBoardName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/\s+/g, ' ').slice(0, 80)
  return name || null
}
const ALLOW_SIGNUP = process.env.ALLOW_SIGNUP === 'true'
const COOKIE_SECURE =
  process.env.COOKIE_SECURE === undefined
    ? process.env.NODE_ENV === 'production'
    : process.env.COOKIE_SECURE === 'true'
const SETUP_TOKEN = process.env.SETUP_TOKEN ?? ''
const TRUST_PROXY = process.env.TRUST_PROXY?.trim() || false

// Create data files with owner-only permissions inside the container volume.
process.umask(0o077)
const auth = createAuthStore(DATA_DIR)
const chat = createChatStore(DATA_DIR)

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
  trustProxy: TRUST_PROXY,
})

await mkdir(ASSET_DIR, { recursive: true })
await mkdir(ROOMS_DIR, { recursive: true })

// Security headers are enabled globally. CSP is disabled here because the
// tldraw editor manages inline styles and worker assets; deploy a tailored CSP
// after validating the exact set of tldraw and plugin requirements.
await app.register(helmet, {
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
})

// Cookie parsing must run before route hooks that read the session cookie.
await app.register(cookie)
await app.register(rateLimit, {
  global: false,
  errorResponseBuilder: (_request, context) => {
    const seconds = Math.max(1, Math.ceil(context.ttl / 1000))
    const retryIn = context.after || `${seconds} seconds`
    const err = Object.assign(
      new Error(`Too many attempts. Try again in ${retryIn}.`),
      { statusCode: context.statusCode },
    )
    return err
  },
})
await app.register(websocketPlugin, { options: { maxPayload: 4 * 1024 * 1024 } })

app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
  if (error.statusCode === 429) {
    return reply.code(429).send({ error: error.message || 'Too many attempts. Try again later.' })
  }
  return reply.send(error)
})

const sessionSockets = new Map<string, Set<WebSocket>>()

function sessionKey(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function trackSessionSocket(token: string, socket: WebSocket) {
  const key = sessionKey(token)
  let sockets = sessionSockets.get(key)
  if (!sockets) {
    sockets = new Set<WebSocket>()
    sessionSockets.set(key, sockets)
  }
  sockets.add(socket)
  socket.once('close', () => {
    sockets?.delete(socket)
    if (sockets?.size === 0) sessionSockets.delete(key)
  })
}

function closeSessionSockets(token: string | undefined) {
  if (!token) return
  const key = sessionKey(token)
  const sockets = sessionSockets.get(key)
  if (!sockets) return
  for (const socket of sockets) socket.close(1008, 'Signed out')
  sessionSockets.delete(key)
}

app.addHook('onSend', (request, reply, payload, done) => {
  if (request.url.startsWith('/api/')) {
    reply.header('Cache-Control', 'no-store')
    reply.header('Pragma', 'no-cache')
  }
  done(null, payload)
})

function getSessionToken(request: FastifyRequest): string | undefined {
  return request.cookies?.[SESSION_COOKIE_NAME]
}

function getCurrentUser(request: FastifyRequest) {
  return auth.getSessionUser(getSessionToken(request))
}

function hasSameOrigin(request: FastifyRequest): boolean {
  const origin = request.headers.origin
  const host = request.host

  if (!origin || !host || origin === 'null') return false

  try {
    const parsed = new URL(origin)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.host.toLowerCase() === host.toLowerCase()
    )
  } catch {
    return false
  }
}

async function requireSameOrigin(request: FastifyRequest, reply: FastifyReply) {
  if (!hasSameOrigin(request)) {
    return reply.code(403).send({ error: 'Cross-origin request rejected' })
  }
}

async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  if (!getCurrentUser(request)) {
    return reply.code(401).send({ error: 'Authentication required' })
  }
}

async function requireWebSocketAuth(request: FastifyRequest, reply: FastifyReply) {
  if (!hasSameOrigin(request) || !auth.getSession(getSessionToken(request))) {
    return reply.code(401).send({ error: 'Authentication required' })
  }
}

function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'strict',
    maxAge: SESSION_MAX_AGE_SECONDS,
  })
}

function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'strict',
  })
}

function validCredentials(usernameValue: unknown, passwordValue: unknown) {
  const username = normalizeUsername(usernameValue)
  if (!username || !validatePassword(passwordValue)) return null
  return { username, password: passwordValue }
}

function validSetupToken(value: unknown): boolean {
  if (SETUP_TOKEN.length < 32 || typeof value !== 'string') return false
  const expected = Buffer.from(SETUP_TOKEN, 'utf8')
  const supplied = Buffer.from(value, 'utf8')
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

app.addContentTypeParser('*', (_request, _payload, done) => done(null))
app.addHook('onClose', async () => {
  chat.close()
})

app.get('/healthz', async () => ({ status: 'ok' }))

// Public status is needed to decide whether to show first-run setup or login.
app.get('/api/auth/status', async (request) => ({
  setupRequired: auth.userCount() === 0,
  authenticated: Boolean(getCurrentUser(request)),
  user: getCurrentUser(request),
  registrationEnabled: ALLOW_SIGNUP,
  setupTokenConfigured: SETUP_TOKEN.length >= 32,
}))

app.post<{
  Body: { username?: unknown; password?: unknown; setupToken?: unknown }
}>(
  '/api/auth/setup',
  {
    bodyLimit: 4 * 1024,
    preHandler: requireSameOrigin,
    config: { rateLimit: { max: 3, timeWindow: '15 minutes' } },
  },
  async (request, reply) => {
    if (SETUP_TOKEN.length < 32) {
      return reply.code(503).send({
        error:
          'Initial setup is unavailable because SETUP_TOKEN is not configured. Set a SETUP_TOKEN environment variable (at least 32 characters) and restart the server.',
      })
    }
    if (!validSetupToken(request.body?.setupToken)) {
      return reply.code(403).send({ error: 'The initial setup token is missing or invalid.' })
    }

    const credentials = validCredentials(request.body?.username, request.body?.password)
    if (!credentials) {
      return reply.code(400).send({
        error: 'Use a 3–32 character username and a password of 12–128 characters.',
      })
    }

    try {
      const user = await auth.createFirstAdmin(credentials.username, credentials.password)
      if (!user) {
        return reply.code(409).send({ error: 'Initial setup has already been completed.' })
      }

      const token = auth.createSession(user.id)
      setSessionCookie(reply, token)
      return reply.code(201).send({ user })
    } catch (error) {
      request.log.error(error)
      return reply.code(500).send({ error: 'Unable to complete initial setup.' })
    }
  }
)

app.post<{
  Body: { username?: unknown; password?: unknown }
}>(
  '/api/auth/login',
  {
    bodyLimit: 4 * 1024,
    preHandler: requireSameOrigin,
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  },
  async (request, reply) => {
    const username = normalizeUsername(request.body?.username)
    const password = request.body?.password

    if (!username || typeof password !== 'string' || password.length > 128) {
      return reply.code(400).send({ error: 'Invalid username or password.' })
    }

    try {
      const user = await auth.verifyCredentials(username, password)
      if (!user) {
        return reply.code(401).send({ error: 'Invalid username or password.' })
      }

      // A fresh opaque token is issued at every successful login.
      const token = auth.createSession(user.id)
      setSessionCookie(reply, token)
      return reply.send({ user })
    } catch (error) {
      request.log.error(error)
      return reply.code(500).send({ error: 'Unable to sign in.' })
    }
  }
)

app.post<{
  Body: { username?: unknown; password?: unknown }
}>(
  '/api/auth/register',
  {
    bodyLimit: 4 * 1024,
    preHandler: requireSameOrigin,
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  },
  async (request, reply) => {
    if (!ALLOW_SIGNUP) {
      return reply.code(403).send({ error: 'Account registration is disabled.' })
    }

    const credentials = validCredentials(request.body?.username, request.body?.password)
    if (!credentials) {
      return reply.code(400).send({
        error: 'Use a 3–32 character username and a password of 12–128 characters.',
      })
    }

    try {
      const user = await auth.createMember(credentials.username, credentials.password)
      if (!user) {
        return reply.code(409).send({ error: 'That username is already in use.' })
      }

      const token = auth.createSession(user.id)
      setSessionCookie(reply, token)
      return reply.code(201).send({ user })
    } catch (error) {
      request.log.error(error)
      return reply.code(500).send({ error: 'Unable to create account.' })
    }
  }
)

app.post('/api/auth/logout', { bodyLimit: 1024, preHandler: requireSameOrigin }, async (request, reply) => {
  const token = getSessionToken(request)
  closeSessionSockets(token)
  auth.revokeSession(token)
  clearSessionCookie(reply)
  return reply.code(204).send()
})


// Board and workspace chat are stored in a small local SQLite database.
app.get<{
  Params: { roomId: string }
  Querystring: { after?: string }
}>('/api/chat/:roomId', { preHandler: requireAuth }, async (request, reply) => {
  const roomId = normalizeChatRoomId(request.params.roomId)
  if (!roomId) return reply.code(400).send({ error: 'Invalid chat room.' })

  let after: number | undefined
  if (request.query.after !== undefined) {
    after = Number(request.query.after)
    if (!Number.isSafeInteger(after) || after < 0) {
      return reply.code(400).send({ error: 'Invalid message cursor.' })
    }
  }

  return { messages: chat.list(roomId, after) }
})

app.post<{
  Params: { roomId: string }
  Body: { content?: unknown }
}>(
  '/api/chat/:roomId',
  {
    preHandler: [requireSameOrigin, requireAuth],
    bodyLimit: 16 * 1024,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  },
  async (request, reply) => {
    const roomId = normalizeChatRoomId(request.params.roomId)
    if (!roomId) return reply.code(400).send({ error: 'Invalid chat room.' })

    const content = normalizeChatContent(request.body?.content)
    if (!content) {
      return reply.code(400).send({ error: 'Messages must contain 1–2000 characters.' })
    }

    const user = getCurrentUser(request)
    if (!user) return reply.code(401).send({ error: 'Authentication required' })

    try {
      const message = chat.send(roomId, user.username, content)
      return reply.code(201).send({ message })
    } catch (error) {
      request.log.error(error)
      return reply.code(500).send({ error: 'Unable to save this message.' })
    }
  }
)

app.get('/api/config', { preHandler: requireAuth }, async () => ({
  licenseKey: process.env.TLDRAW_LICENSE_KEY ?? '',
}))

// The library is server-discovered from durable SQLite files, not browser storage.
app.get('/api/boards', { preHandler: requireAuth }, async () => {
  const entries = await readdir(ROOMS_DIR, { withFileTypes: true })
  const meta = await readBoardMeta()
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
          // No WAL file is expected after SQLite checkpoints recent writes.
        }

        return {
          id,
          name: meta[id]?.name || `Board ${id.slice(0, 6)}`,
          updatedAt: new Date(updatedAt).toISOString(),
        }
      })
  )

  return boards
    .filter((board): board is NonNullable<typeof board> => board !== null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
})

app.put<{ Params: { roomId: string }; Body: { name?: unknown } }>(
  '/api/boards/:roomId',
  { preHandler: [requireSameOrigin, requireAuth], bodyLimit: 4096 },
  async (request, reply) => {
    const roomId = request.params.roomId
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) return reply.code(400).send({ error: 'Invalid board id.' })
    const name = normalizeBoardName(request.body?.name)
    if (!name) return reply.code(400).send({ error: 'Board name must be 1–80 characters.' })
    const meta = await readBoardMeta()
    meta[roomId] = { ...meta[roomId], name }
    await writeBoardMeta(meta)
    return { ok: true, id: roomId, name }
  }
)

app.delete<{ Params: { roomId: string } }>(
  '/api/boards/:roomId',
  { preHandler: [requireSameOrigin, requireAuth] },
  async (request, reply) => {
    const roomId = request.params.roomId
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) return reply.code(400).send({ error: 'Invalid board id.' })
    const db = join(ROOMS_DIR, `${roomId}.sqlite`)
    await rm(db, { force: true })
    await rm(`${db}-wal`, { force: true })
    await rm(`${db}-shm`, { force: true })
    const meta = await readBoardMeta()
    if (meta[roomId]) { delete meta[roomId]; await writeBoardMeta(meta) }
    return reply.code(204).send()
  }
)

await app.register(projectFileRoutes, { dataDir: DATA_DIR, isSameOrigin: hasSameOrigin, isAuthenticated: (request) => Boolean(getCurrentUser(request)) })

app.get<{
  Params: { roomId: string }
  Querystring: { sessionId?: string }
}>(
  '/connect/:roomId',
  { websocket: true, preValidation: requireWebSocketAuth },
  (socket, request) => {
    const { roomId } = request.params
    const sessionId = request.query.sessionId

    // WebSocket handshakes carry cookies. Require both an authenticated session
    // and a same-origin browser Origin before the room is loaded or joined.
    const sessionToken = getSessionToken(request)
    const session = auth.getSession(sessionToken)
    if (!hasSameOrigin(request) || !session || !sessionToken) {
      socket.close(1008, 'Authentication required')
      return
    }

    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId) || !sessionId || sessionId.length > 128) {
      socket.close(1008, 'Invalid room or session')
      return
    }

    // Expire long-lived sockets at the same absolute time as their HTTP session.
    const expiryTimer = setTimeout(
      () => socket.close(1008, 'Session expired'),
      Math.max(0, session.expiresAt - Date.now())
    )
    expiryTimer.unref()
    socket.once('close', () => clearTimeout(expiryTimer))

    const earlyMessages: RawData[] = []
    const collectEarlyMessage = (message: RawData) => earlyMessages.push(message)
    socket.on('message', collectEarlyMessage)

    const room = makeOrLoadRoom(roomId, DATA_DIR)
    room.handleSocketConnect({ sessionId, socket })
    trackSessionSocket(sessionToken, socket)

    socket.off('message', collectEarlyMessage)
    for (const message of earlyMessages) {
      socket.emit('message', message)
    }
  }
)

app.put<{ Params: { assetId: string } }>(
  '/uploads/:assetId',
  { preHandler: [requireSameOrigin, requireAuth] },
  async (request, reply) => {
    const { assetId } = request.params
    if (!/^[a-zA-Z0-9._-]{1,180}$/.test(assetId) || assetId === '.' || assetId === '..') {
      return reply.code(400).send({ error: 'Invalid asset ID' })
    }

    const destination = join(ASSET_DIR, assetId)
    let received = 0
    let createdByThisRequest = false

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
      const handle = await open(destination, 'wx', 0o600)
      createdByThisRequest = true
      await pipeline(request.raw, sizeLimit, handle.createWriteStream())
      return reply.send({ ok: true })
    } catch (error) {
      // Never remove a file that pre-existed this request (for example, an EEXIST
      // response when a client tries to reuse an asset ID).
      if (createdByThisRequest) await rm(destination, { force: true })

      if (received > MAX_ASSET_BYTES) {
        return reply.code(413).send({ error: 'Asset exceeds the 25 MB upload limit' })
      }

      request.log.error(error)
      return reply.code(500).send({ error: 'Asset upload failed' })
    }
  }
)

app.get<{ Params: { assetId: string } }>(
  '/uploads/:assetId',
  { preHandler: requireAuth },
  async (request, reply) => {
    const { assetId } = request.params
    if (!/^[a-zA-Z0-9._-]{1,180}$/.test(assetId) || assetId === '.' || assetId === '..') {
      return reply.code(400).send({ error: 'Invalid asset ID' })
    }

    try {
      const file = await readFile(join(ASSET_DIR, assetId))
      const contentType = MIME_TYPES[extname(assetId).toLowerCase()] ?? 'application/octet-stream'

      reply
        .header('Content-Type', contentType)
        .header('Cache-Control', 'private, no-store')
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
  }
)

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
