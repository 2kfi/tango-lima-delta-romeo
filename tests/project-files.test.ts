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
