import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify'
import { createWriteStream } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, rename, stat } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

type ProjectFileOptions = {
  dataDir: string
  isSameOrigin: (request: FastifyRequest) => boolean
  isAuthenticated: (request: FastifyRequest) => boolean
}

type ProjectFileEntry = {
  path: string
  name: string
  isDirectory: boolean
  size: number
  updatedAt: string
}

const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_TEXT_BYTES = 2 * 1024 * 1024

const MIME_TYPES: Record<string, string> = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.gif': 'image/gif',
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.markdown': 'text/markdown; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.py': 'text/x-python; charset=utf-8',
  '.rs': 'text/x-rust; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ts': 'text/typescript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webm': 'video/webm',
  '.webp': 'image/webp',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
}

function normalizeProjectPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 1024) return null
  const normalized = value.replace(/\\/g, '/')
  if (normalized.startsWith('/') || normalized.includes('\u0000')) return null
  const segments = normalized.split('/')
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    return null
  }
  return segments.join('/')
}

function resolveProjectPath(root: string, relativePath: string): string | null {
  const target = resolve(root, ...relativePath.split('/'))
  const rel = relative(root, target)
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || resolve(root, rel) !== target) {
    return null
  }
  return target
}

async function listProjectFiles(root: string): Promise<ProjectFileEntry[]> {
  const files: ProjectFileEntry[] = []

  async function visit(directory: string, parent: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const relativePath = parent ? parent + '/' + entry.name : entry.name
      const absolutePath = resolveProjectPath(root, relativePath)
      if (!absolutePath) continue

      if (entry.isDirectory()) {
        const info = await stat(absolutePath)
        files.push({
          path: relativePath,
          name: entry.name,
          isDirectory: true,
          size: 0,
          updatedAt: info.mtime.toISOString(),
        })
        await visit(absolutePath, relativePath)
      } else if (entry.isFile()) {
        const info = await stat(absolutePath)
        files.push({
          path: relativePath,
          name: entry.name,
          isDirectory: false,
          size: info.size,
          updatedAt: info.mtime.toISOString(),
        })
      }
    }
  }

  await visit(root, '')
  return files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
}

export const projectFileRoutes: FastifyPluginAsync<ProjectFileOptions> = async (app, options) => {
  const filesRoot = resolve(join(options.dataDir, 'projects', 'default', 'files'))
  await mkdir(filesRoot, { recursive: true })

  const requireAuth = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!options.isAuthenticated(request)) {
      return reply.code(401).send({ error: 'Authentication required' })
    }
  }
  const requireSameOrigin = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!options.isSameOrigin(request)) {
      return reply.code(403).send({ error: 'Cross-origin request rejected' })
    }
  }

  app.get('/api/files', { preHandler: requireAuth }, async () => {
    return {
      project: { id: 'default', name: 'Workspace' },
      files: await listProjectFiles(filesRoot),
    }
  })

  app.get<{ Querystring: { path?: string } }>(
    '/api/files/content',
    { preHandler: requireAuth },
    async (request, reply) => {
      const relativePath = normalizeProjectPath(request.query.path)
      if (!relativePath) return reply.code(400).send({ error: 'A valid file path is required.' })
      const destination = resolveProjectPath(filesRoot, relativePath)
      if (!destination) return reply.code(400).send({ error: 'Invalid file path.' })

      try {
        const info = await stat(destination)
        if (!info.isFile()) return reply.code(400).send({ error: 'That path is not a file.' })
        if (info.size > MAX_TEXT_BYTES) {
          return reply.code(413).send({ error: 'Files larger than 2 MB cannot be opened in the editor.' })
        }
        const content = await readFile(destination)
        if (content.includes(0)) {
          return reply.code(415).send({ error: 'This file is binary and cannot be opened as text.' })
        }
        return { path: relativePath, content: content.toString('utf8') }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return reply.code(404).send({ error: 'File not found.' })
        }
        request.log.error(error)
        return reply.code(500).send({ error: 'Unable to read this file.' })
      }
    }
  )

  app.get<{ Querystring: { path?: string } }>(
    '/api/files/download',
    { preHandler: requireAuth },
    async (request, reply) => {
      const relativePath = normalizeProjectPath(request.query.path)
      if (!relativePath) return reply.code(400).send({ error: 'A valid file path is required.' })
      const destination = resolveProjectPath(filesRoot, relativePath)
      if (!destination) return reply.code(400).send({ error: 'Invalid file path.' })

      try {
        const info = await stat(destination)
        if (!info.isFile()) return reply.code(400).send({ error: 'That path is not a file.' })
        const content = await readFile(destination)
        const fileName = relativePath.split('/').at(-1) ?? 'download'
        const contentType = MIME_TYPES[extname(fileName).toLowerCase()] ?? 'application/octet-stream'
        return reply
          .header('Content-Type', contentType)
          .header('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(fileName))
          .header('Cache-Control', 'private, no-store')
          .header('X-Content-Type-Options', 'nosniff')
          .send(content)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return reply.code(404).send({ error: 'File not found.' })
        }
        request.log.error(error)
        return reply.code(500).send({ error: 'Unable to download this file.' })
      }
    }
  )

  // Inline preview for embedding/browsing project files (never executes server-side).
  // Primary form is the wildcard path so a page's relative assets resolve next to it:
  //   GET /api/files/preview/site/index.html  ->  assets at /api/files/preview/site/app.js
  // The ?path= form is kept as an alias for parity with the other file routes.
  const handlePreview = async (request: FastifyRequest, reply: FastifyReply, rawPath: unknown) => {
    const relativePath = normalizeProjectPath(rawPath)
    if (!relativePath) return reply.code(400).send({ error: 'A valid file path is required.' })
    const destination = resolveProjectPath(filesRoot, relativePath)
    if (!destination) return reply.code(400).send({ error: 'Invalid file path.' })

    try {
      const info = await stat(destination)
      if (!info.isFile()) return reply.code(400).send({ error: 'That path is not a file.' })
      if (info.size > MAX_FILE_BYTES) {
        return reply.code(413).send({ error: 'Files are limited to 10 MB.' })
      }
      const content = await readFile(destination)
      const fileName = relativePath.split('/').at(-1) ?? 'file'
      const contentType = MIME_TYPES[extname(fileName).toLowerCase()] ?? 'application/octet-stream'

      // 'self' alone does not match a sandboxed (opaque-origin) iframe document in
      // browsers, so also allowlist this origin as an explicit host-source. That lets
      // the preview load its own relative assets while default-src 'none' +
      // connect-src 'none' keep it from reaching other origins or /api (and the
      // opaque origin + strict HttpOnly cookie keep any attempt credential-less).
      const host = request.headers.host
      const selfHosts = host && /^[a-zA-Z0-9.\-:\[\]]+$/.test(host) ? ` http://${host} https://${host}` : ''
      const csp =
        contentType === 'image/svg+xml'
          ? "default-src 'none'; style-src 'unsafe-inline'; sandbox"
          : `default-src 'none'; script-src 'self'${selfHosts}; style-src 'self'${selfHosts} 'unsafe-inline'; img-src 'self'${selfHosts} data:; font-src 'self'${selfHosts} data:; media-src 'self'${selfHosts} data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`

      return reply
        .header('Content-Type', contentType)
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', csp)
        .send(content)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.code(404).send({ error: 'File not found.' })
      }
      request.log.error(error)
      return reply.code(500).send({ error: 'Unable to preview this file.' })
    }
  }

  app.get<{ Params: { '*': string } }>(
    '/api/files/preview/*',
    { preHandler: requireAuth },
    async (request, reply) => handlePreview(request, reply, request.params['*'])
  )

  app.get<{ Querystring: { path?: string } }>(
    '/api/files/preview',
    { preHandler: requireAuth },
    async (request, reply) => handlePreview(request, reply, request.query.path)
  )

  app.put<{ Querystring: { path?: string } }>(
    '/api/files/content',
    { preHandler: [requireSameOrigin, requireAuth] },
    async (request, reply) => {
      const relativePath = normalizeProjectPath(request.query.path)
      if (!relativePath) return reply.code(400).send({ error: 'A valid file path is required.' })
      const destination = resolveProjectPath(filesRoot, relativePath)
      if (!destination) return reply.code(400).send({ error: 'Invalid file path.' })

      await mkdir(dirname(destination), { recursive: true })
      const temporaryPath = destination + '.' + randomUUID() + '.tmp'
      let received = 0
      const sizeLimit = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          received += chunk.length
          if (received > MAX_FILE_BYTES) callback(new Error('PROJECT_FILE_LIMIT_EXCEEDED'))
          else callback(null, chunk)
        },
      })

      try {
        await pipeline(request.raw, sizeLimit, createWriteStream(temporaryPath, { flags: 'wx', mode: 0o600 }))
        await rename(temporaryPath, destination)
        return reply.send({ ok: true, path: relativePath })
      } catch (error) {
        await rm(temporaryPath, { force: true })
        if (received > MAX_FILE_BYTES) {
          return reply.code(413).send({ error: 'Files are limited to 10 MB.' })
        }
        request.log.error(error)
        return reply.code(500).send({ error: 'Unable to save this file.' })
      }
    }
  )

  app.post<{ Querystring: { path?: string } }>(
    '/api/files/folder',
    { preHandler: [requireSameOrigin, requireAuth] },
    async (request, reply) => {
      const relativePath = normalizeProjectPath(request.query.path)
      if (!relativePath) return reply.code(400).send({ error: 'A valid folder path is required.' })
      const destination = resolveProjectPath(filesRoot, relativePath)
      if (!destination) return reply.code(400).send({ error: 'Invalid folder path.' })

      try {
        await mkdir(destination, { recursive: false })
        return reply.code(201).send({ ok: true, path: relativePath })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          return reply.code(409).send({ error: 'A file or folder with that name already exists.' })
        }
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return reply.code(400).send({ error: 'Create the parent folder first.' })
        }
        request.log.error(error)
        return reply.code(500).send({ error: 'Unable to create this folder.' })
      }
    }
  )

  app.delete<{ Querystring: { path?: string } }>(
    '/api/files',
    { preHandler: [requireSameOrigin, requireAuth] },
    async (request, reply) => {
      const relativePath = normalizeProjectPath(request.query.path)
      if (!relativePath) return reply.code(400).send({ error: 'A valid file or folder path is required.' })
      const destination = resolveProjectPath(filesRoot, relativePath)
      if (!destination) return reply.code(400).send({ error: 'Invalid path.' })

      try {
        await rm(destination, { recursive: true, force: false })
        return reply.code(204).send()
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return reply.code(404).send({ error: 'File or folder not found.' })
        }
        request.log.error(error)
        return reply.code(500).send({ error: 'Unable to delete this item.' })
      }
    }
  )
}
