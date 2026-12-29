import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import test from 'node:test'
import { projectFileRoutes } from '../src/server/project-files.js'

test('project-file routes enforce access rules and keep paths inside the workspace', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'tldr-project-files-test-'))
  const filesDir = join(dataDir, 'projects', 'default', 'files')
  const notesDir = join(filesDir, 'notes')
  await mkdir(notesDir, { recursive: true })
  await writeFile(join(notesDir, 'readme.md'), '# Workspace notes')
  await writeFile(join(notesDir, 'binary.bin'), Buffer.from([0, 1, 2, 3]))
  await writeFile(join(notesDir, 'large.txt'), Buffer.alloc(2 * 1024 * 1024 + 1, 97))

  let authenticated = true
  let sameOrigin = true
  const app = Fastify({ logger: false })

  await app.register(projectFileRoutes, {
    dataDir,
    isSameOrigin: () => sameOrigin,
    isAuthenticated: () => authenticated,
  })
  await app.ready()

  try {
    const listing = await app.inject({ method: 'GET', url: '/api/files' })
    assert.equal(listing.statusCode, 200)
    const listingBody = listing.json<{ files: Array<{ path: string; isDirectory: boolean }> }>()
    assert.ok(listingBody.files.some((entry) => entry.path === 'notes' && entry.isDirectory))
    assert.ok(listingBody.files.some((entry) => entry.path === 'notes/readme.md' && !entry.isDirectory))

    const content = await app.inject({
      method: 'GET',
      url: '/api/files/content?path=notes%2Freadme.md',
    })
    assert.equal(content.statusCode, 200)
    assert.deepEqual(content.json(), {
      path: 'notes/readme.md',
      content: '# Workspace notes',
    })

    const binary = await app.inject({
      method: 'GET',
      url: '/api/files/content?path=notes%2Fbinary.bin',
    })
    assert.equal(binary.statusCode, 415)

    const oversized = await app.inject({
      method: 'GET',
      url: '/api/files/content?path=notes%2Flarge.txt',
    })
    assert.equal(oversized.statusCode, 413)

    for (const path of [
      '..%2Foutside.txt',
      '%2Fetc%2Fpasswd',
      'notes%5C..%5Coutside.txt',
      'notes%2F%2Freadme.md',
    ]) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/files/content?path=${path}`,
      })
      assert.equal(response.statusCode, 400, `expected path "${path}" to be rejected`)
    }

    const download = await app.inject({
      method: 'GET',
      url: '/api/files/download?path=notes%2Freadme.md',
    })
    assert.equal(download.statusCode, 200)
    assert.match(download.headers['content-type'] ?? '', /^text\/markdown/)
    assert.match(download.headers['content-disposition'] ?? '', /readme\.md/)
    assert.equal(download.body, '# Workspace notes')

    const createdFolder = await app.inject({
      method: 'POST',
      url: '/api/files/folder?path=notes%2Fnew-folder',
    })
    assert.equal(createdFolder.statusCode, 201)

    const duplicateFolder = await app.inject({
      method: 'POST',
      url: '/api/files/folder?path=notes%2Fnew-folder',
    })
    assert.equal(duplicateFolder.statusCode, 409)

    const missingParent = await app.inject({
      method: 'POST',
      url: '/api/files/folder?path=missing%2Fchild',
    })
    assert.equal(missingParent.statusCode, 400)

    const deletedFolder = await app.inject({
      method: 'DELETE',
      url: '/api/files?path=notes%2Fnew-folder',
    })
    assert.equal(deletedFolder.statusCode, 204)

    await assert.rejects(readFile(join(notesDir, 'new-folder')), { code: 'ENOENT' })

    authenticated = false
    const unauthorized = await app.inject({ method: 'GET', url: '/api/files' })
    assert.equal(unauthorized.statusCode, 401)

    authenticated = true
    sameOrigin = false
    const crossOrigin = await app.inject({
      method: 'POST',
      url: '/api/files/folder?path=notes%2Fblocked',
    })
    assert.equal(crossOrigin.statusCode, 403)
  } finally {
    await app.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('project-file preview serves files inline behind a restrictive CSP', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'tldr-project-preview-test-'))
  const filesDir = join(dataDir, 'projects', 'default', 'files')
  const siteDir = join(filesDir, 'site')
  await mkdir(siteDir, { recursive: true })
  await writeFile(join(siteDir, 'index.html'), '<h1>Hi</h1><script src="app.js"></script>')
  await writeFile(join(siteDir, 'app.js'), 'console.log(1)')
  await writeFile(join(siteDir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  await writeFile(join(siteDir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')

  let authenticated = true
  const app = Fastify({ logger: false })
  await app.register(projectFileRoutes, {
    dataDir,
    isSameOrigin: () => true,
    isAuthenticated: () => authenticated,
  })
  await app.ready()

  try {
    authenticated = false
    const unauthorized = await app.inject({ method: 'GET', url: '/api/files/preview/site/index.html' })
    assert.equal(unauthorized.statusCode, 401)
    authenticated = true

    for (const url of [
      '/api/files/preview?path=..%2Foutside.txt',
      '/api/files/preview/..%2Foutside.txt',
      '/api/files/preview/%2e%2e%2foutside.txt',
      '/api/files/preview/site%2F..%2F..%2Foutside.txt',
    ]) {
      const response = await app.inject({ method: 'GET', url })
      assert.equal(response.statusCode, 400, `expected ${url} to be rejected, got ${response.statusCode}`)
    }

    const page = await app.inject({ method: 'GET', url: '/api/files/preview/site/index.html' })
    assert.equal(page.statusCode, 200)
    assert.match(page.headers['content-type'] ?? '', /^text\/html/)
    assert.equal(page.headers['content-disposition'], undefined)
    assert.match(page.headers['cache-control'] ?? '', /no-store/)
    assert.equal(page.headers['x-content-type-options'], 'nosniff')
    const csp = page.headers['content-security-policy'] ?? ''
    assert.match(csp, /default-src 'none'/)
    assert.match(csp, /script-src 'self'/)
    assert.match(csp, /connect-src 'none'/)
    assert.match(csp, /frame-ancestors 'self'/)
    assert.match(page.body, /<h1>Hi<\/h1>/)

    // Relative assets resolve through the same wildcard route.
    const script = await app.inject({ method: 'GET', url: '/api/files/preview/site/app.js' })
    assert.equal(script.statusCode, 200)
    assert.match(script.headers['content-type'] ?? '', /javascript/)

    const queryForm = await app.inject({ method: 'GET', url: '/api/files/preview?path=site%2Findex.html' })
    assert.equal(queryForm.statusCode, 200)
    assert.match(queryForm.headers['content-type'] ?? '', /^text\/html/)

    const png = await app.inject({ method: 'GET', url: '/api/files/preview/site/logo.png' })
    assert.equal(png.statusCode, 200)
    assert.equal(png.headers['content-type'], 'image/png')

    const svg = await app.inject({ method: 'GET', url: '/api/files/preview/site/icon.svg' })
    assert.equal(svg.statusCode, 200)
    assert.match(svg.headers['content-security-policy'] ?? '', /default-src 'none'.*sandbox/)

    const missing = await app.inject({ method: 'GET', url: '/api/files/preview/site/nope.html' })
    assert.equal(missing.statusCode, 404)

    const directory = await app.inject({ method: 'GET', url: '/api/files/preview/site' })
    assert.equal(directory.statusCode, 400)
  } finally {
    await app.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})
