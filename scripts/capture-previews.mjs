import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright'

const repositoryRoot = process.cwd()
const outputDirectory = resolve(repositoryRoot, 'artifacts/previews')
const dataDirectory = await mkdtemp(join(tmpdir(), 'vellum-ci-preview-'))
const port = 4173 + (process.pid % 1000)
const baseUrl = 'http://127.0.0.1:' + port
const setupToken = randomBytes(32).toString('hex')
const pageErrors = []
let server
let browser

async function waitForServer() {
  let lastError = 'The server did not become ready.'
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error('The preview server exited early with code ' + server.exitCode)
    }
    try {
      const response = await fetch(baseUrl + '/healthz')
      if (response.ok) return
      lastError = 'Health check returned HTTP ' + response.status
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await delay(500)
  }
  throw new Error('Could not start the preview server: ' + lastError)
}

async function capture(page, filename) {
  await page.evaluate(async () => {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolveFonts) => window.setTimeout(resolveFonts, 2500)),
    ])
  })
  await page.addStyleTag({
    content: [
      '*, *::before, *::after { animation-duration: 0s !important; transition-duration: 0s !important; caret-color: transparent !important; }',
      'html { scroll-behavior: auto !important; }',
    ].join('\n'),
  }).catch(() => undefined)

  const destination = join(outputDirectory, filename)
  const image = await page.screenshot({
    path: destination,
    animations: 'disabled',
    fullPage: false,
    type: 'png',
  })
  const info = await stat(destination)
  assert.ok(info.size > 5000, filename + ' was unexpectedly small (' + info.size + ' bytes)')
  console.log('Captured ' + filename + ' (' + info.size + ' bytes)')
  return image
}

async function openBoardAt(page, roomId, width, height) {
  await page.setViewportSize({ width, height })
  await page.goto(baseUrl + '/?room=' + encodeURIComponent(roomId), { waitUntil: 'domcontentloaded' })
  await page.locator('.studio-canvas-header').waitFor({ state: 'visible', timeout: 30000 })
  await page.locator('.tlui-main-toolbar__tools[role="toolbar"][aria-label="Tools"]').waitFor({ state: 'visible', timeout: 30000 })
}

async function assertCanvasLayout(page, label) {
  const viewport = page.viewportSize()
  assert.ok(viewport, label + ': viewport dimensions should be available')

  const actions = await page.locator('.canvas-quick-actions').boundingBox()
  assert.ok(actions, label + ': floating canvas actions should be visible')
  assert.ok(actions.height <= 60, label + ': floating actions should not stretch vertically (height=' + actions.height + ')')
  assert.ok(actions.y > viewport.height * 0.6, label + ': floating actions should stay near the lower canvas edge')
  assert.ok(actions.y + actions.height <= viewport.height + 1, label + ': floating actions must remain inside the viewport')

  const headerParts = await Promise.all([
    page.locator('.studio-header-left').boundingBox(),
    page.locator('.studio-mode-switch').boundingBox(),
    page.locator('.studio-header-right').boundingBox(),
  ])
  assert.ok(headerParts.every(Boolean), label + ': all three desktop header groups should be visible')
  const [left, middle, right] = headerParts
  assert.ok(left.x + left.width <= middle.x + 4, label + ': left and middle header groups must not overlap')
  assert.ok(middle.x + middle.width <= right.x + 4, label + ': middle and right header groups must not overlap')
}

async function assertNoOverlap(page, firstSelector, secondSelector, label) {
  const [first, second] = await Promise.all([
    page.locator(firstSelector).boundingBox(),
    page.locator(secondSelector).boundingBox(),
  ])
  assert.ok(first && second, label + ': both controls should be visible')
  const overlaps = first.x < second.x + second.width
    && first.x + first.width > second.x
    && first.y < second.y + second.height
    && first.y + first.height > second.y
  assert.ok(!overlaps, label + ': controls should not overlap')
}

async function getNativeToolButtons(page) {
  return page.locator('.tlui-main-toolbar__tools[role="toolbar"][aria-label="Tools"] button').evaluateAll((buttons) => buttons.map((button, index) => ({
    index,
    label: button.getAttribute('aria-label') || '',
    title: button.getAttribute('title') || '',
    text: button.textContent || '',
    hasPopup: button.getAttribute('aria-haspopup') || '',
  })))
}

async function clickNativeTool(page, labelPattern) {
  const buttons = await getNativeToolButtons(page)
  const index = buttons.findIndex((button) => labelPattern.test([button.label, button.title, button.text].join(' ')))
  assert.ok(index >= 0, 'Expected a native tldraw tool matching ' + labelPattern + '; found: ' + JSON.stringify(buttons))
  await page.locator('.tlui-main-toolbar__tools[role="toolbar"][aria-label="Tools"] button').nth(index).click()
}

try {
  await mkdir(outputDirectory, { recursive: true })

  server = spawn(process.execPath, ['dist-server/index.js'], {
    cwd: repositoryRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDirectory,
      SETUP_TOKEN: setupToken,
      COOKIE_SECURE: 'false',
      ALLOW_SIGNUP: 'false',
      LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout.on('data', (chunk) => process.stdout.write('[preview-server] ' + chunk))
  server.stderr.on('data', (chunk) => process.stderr.write('[preview-server] ' + chunk))
  server.once('error', (error) => {
    throw error
  })
  await waitForServer()

  browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => pageErrors.push(error.message))

  // Capture the real first-run authentication screen before creating the CI-only user.
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
  await page.locator('.auth-card').waitFor({ state: 'visible', timeout: 20000 })
  assert.match(await page.locator('#auth-title').innerText(), /SET UP VELLUM/)
  await capture(page, '01-auth-setup-desktop-1600x900.png')

  await page.setViewportSize({ width: 390, height: 884 })
  await capture(page, '02-auth-setup-mobile-390x884.png')
  await page.setViewportSize({ width: 1600, height: 900 })

  await page.locator('#auth-setup-token').fill(setupToken)
  await page.locator('#auth-username').fill('ci-preview-admin')
  await page.locator('#auth-password').fill('Preview-Only-Password-2026!')
  await page.locator('.auth-submit').click()
  await page.locator('.dashboard-page').waitFor({ state: 'visible', timeout: 30000 })

  // Seed one real Markdown file through the authenticated API so the file page is populated.
  const markdown = [
    '# Vellum CI preview',
    '',
    'This document is generated by the visual smoke test.',
    '',
    '- Shared project files',
    '- Markdown editing and preview',
    '- Responsive workspace layout',
    '',
  ].join('\n')
  const writeStatus = await page.evaluate(async (content) => {
    const response = await fetch('/api/files/content?path=Welcome.md', {
      method: 'PUT',
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      body: content,
    })
    return response.status
  }, markdown)
  assert.equal(writeStatus, 200, 'The preview fixture file should be created successfully')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.dashboard-page').waitFor({ state: 'visible', timeout: 20000 })

  // Dashboard previews at desktop, tablet portrait, and mobile portrait sizes.
  await capture(page, '03-dashboard-desktop-1600x900.png')
  await page.setViewportSize({ width: 768, height: 1024 })
  await capture(page, '04-dashboard-tablet-768x1024.png')
  await page.setViewportSize({ width: 390, height: 884 })
  await capture(page, '05-dashboard-mobile-390x884.png')

  // Create a persisted board with the actual UI action, then capture its canvas at five breakpoints.
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.locator('.dashboard-heading-actions .workspace-primary-button').click()
  await page.waitForURL((url) => url.searchParams.has('room'), { timeout: 20000 })
  const roomId = new URL(page.url()).searchParams.get('room')
  assert.ok(roomId, 'The New board action should navigate to a board')
  await page.locator('.studio-canvas-header').waitFor({ state: 'visible', timeout: 30000 })
  await page.locator('.tlui-main-toolbar__tools[role="toolbar"][aria-label="Tools"]').waitFor({ state: 'visible', timeout: 30000 })
  await assertNoOverlap(page, '.studio-zoom-control', '.canvas-license-note', 'Desktop zoom controls and preview notice')
  assert.ok(await page.locator('.tlui-main-toolbar__tools[role="toolbar"][aria-label="Tools"] button').count() >= 6, 'Native tldraw toolbar should expose its primary tools')
  await capture(page, '06-canvas-desktop-1600x900.png')
  await clickNativeTool(page, /draw/i)
  await page.locator('.tlui-style-panel').waitFor({ state: 'visible', timeout: 10000 })
  assert.ok(await page.locator('.tlui-style-panel button').count() >= 6, 'Native tldraw style panel should expose style controls')
  await capture(page, '06c-canvas-desktop-native-style-panel-1600x900.png')

  await page.getByRole('button', { name: 'Dotted canvas' }).click()
  assert.equal(await page.getByRole('button', { name: 'Dotted canvas' }).getAttribute('aria-pressed'), 'true')
  await capture(page, '06a-canvas-desktop-dots-1600x900.png')
  await page.getByRole('button', { name: 'Grid canvas' }).click()
  assert.equal(await page.getByRole('button', { name: 'Grid canvas' }).getAttribute('aria-pressed'), 'true')
  await capture(page, '06b-canvas-desktop-grid-1600x900.png')
  await page.getByRole('button', { name: 'Blank canvas' }).click()

  // Explicit aspect-ratio coverage for laptop, ultrawide, and 4:3 displays.
  await openBoardAt(page, roomId, 1600, 900) // 16:9
  await assertCanvasLayout(page, '16:9')
  await capture(page, '07-canvas-aspect-16x9-1600x900.png')

  await openBoardAt(page, roomId, 3200, 900) // 32:9
  await assertCanvasLayout(page, '32:9')
  await capture(page, '07a-canvas-aspect-32x9-3200x900.png')

  await openBoardAt(page, roomId, 3200, 1000) // 32:10
  await assertCanvasLayout(page, '32:10')
  await capture(page, '07b-canvas-aspect-32x10-3200x1000.png')

  await openBoardAt(page, roomId, 1600, 1000) // 16:10
  await assertCanvasLayout(page, '16:10')
  await capture(page, '07c-canvas-aspect-16x10-1600x1000.png')

  await openBoardAt(page, roomId, 1440, 1080) // 4:3
  await assertCanvasLayout(page, '4:3')
  await capture(page, '07d-canvas-aspect-4x3-1440x1080.png')

  await openBoardAt(page, roomId, 1024, 768)
  await capture(page, '08-canvas-tablet-landscape-1024x768.png')

  await openBoardAt(page, roomId, 768, 1024)
  await capture(page, '09-canvas-tablet-portrait-768x1024.png')

  await openBoardAt(page, roomId, 884, 390)
  await capture(page, '10-canvas-mobile-landscape-884x390.png')

  await openBoardAt(page, roomId, 390, 884)
  await capture(page, '11-canvas-mobile-portrait-390x884.png')
  const nativeToolbar = page.locator('.tlui-main-toolbar__tools[role="toolbar"][aria-label="Tools"]')
  const nativeButtons = await getNativeToolButtons(page)
  assert.ok(nativeButtons.length >= 6, 'Mobile tldraw toolbar should expose multiple tools')
  console.log('Native mobile tldraw toolbar:', JSON.stringify(nativeButtons))
  const overflowIndex = nativeButtons.findIndex((button) => /more|other tools|overflow/i.test([button.label, button.title, button.text].join(' ')) || button.hasPopup === 'menu')
  assert.ok(overflowIndex >= 0, 'Native tldraw toolbar should expose its built-in overflow menu')
  await nativeToolbar.locator('button').nth(overflowIndex).click()
  const nativeOverflow = page.locator('[role="dialog"]:visible').last()
  await nativeOverflow.waitFor({ state: 'visible', timeout: 10000 })
  assert.ok(await nativeOverflow.locator('button').count() >= 2, 'Native tldraw overflow dialog should expose additional tools')
  await capture(page, '11a-canvas-mobile-native-toolbar-overflow-390x884.png')
  await page.keyboard.press('Escape')
  await clickNativeTool(page, /draw/i)
  const mobileStyleTrigger = page.locator('[data-testid="mobile-styles.button"]')
  await mobileStyleTrigger.waitFor({ state: 'visible', timeout: 10000 })
  await mobileStyleTrigger.click()
  const mobileStylePanel = page.locator('.tlui-style-panel[data-ismobile="true"]')
  await mobileStylePanel.waitFor({ state: 'visible', timeout: 10000 })
  assert.ok(await mobileStylePanel.locator('button').count() >= 6, 'Mobile native tldraw style popover should expose color/fill/stroke controls')
  await assertNoOverlap(page, '.studio-zoom-control', '.canvas-license-note', 'Mobile zoom controls and preview notice')
  await capture(page, '12-canvas-mobile-native-style-panel-390x884.png')
  await page.getByRole('button', { name: 'Dotted canvas' }).click()
  assert.equal(await page.getByRole('button', { name: 'Dotted canvas' }).getAttribute('aria-pressed'), 'true')
  await capture(page, '12a-canvas-mobile-dots-390x884.png')
  await page.getByRole('button', { name: 'Grid canvas' }).click()
  assert.equal(await page.getByRole('button', { name: 'Grid canvas' }).getAttribute('aria-pressed'), 'true')
  await capture(page, '12b-canvas-mobile-grid-390x884.png')
  await page.getByRole('button', { name: 'Plain canvas' }).click()
  assert.equal(await page.getByRole('button', { name: 'Plain canvas' }).getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: 'Files' }).click()
  await page.locator('.studio-file-browser').waitFor({ state: 'visible', timeout: 10000 })
  await capture(page, '13-canvas-mobile-files-drawer-390x884.png')

  // Open the seeded file from the desktop dashboard; capture editor, split, preview and mobile layouts.
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
  await page.locator('.dashboard-page').waitFor({ state: 'visible', timeout: 20000 })
  await page.locator('.dashboard-recent-file').filter({ hasText: 'Welcome.md' }).first().click()
  await page.locator('.file-workspace').waitFor({ state: 'visible', timeout: 20000 })
  await page.getByRole('heading', { name: 'Welcome.md' }).waitFor({ state: 'visible' })
  await capture(page, '14-file-editor-desktop-1600x900.png')

  await page.getByRole('button', { name: 'Split' }).click()
  await capture(page, '15-file-editor-split-1600x900.png')
  await page.getByRole('button', { name: 'Preview' }).click()
  await capture(page, '16-file-editor-markdown-preview-1600x900.png')

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 884 })
  await delay(200)
  const longMarkdownLine = page.locator('.file-editor-body .cm-line').filter({ hasText: 'This document is generated' })
  const wrappedLineHeight = await longMarkdownLine.evaluate((element) => element.getBoundingClientRect().height)
  assert.ok(wrappedLineHeight >= 30, 'Mobile CodeMirror should wrap long Markdown lines instead of clipping them (line height=' + wrappedLineHeight + ')')
  await capture(page, '17-file-editor-mobile-390x884.png')
  await page.getByRole('button', { name: 'Preview' }).click()
  await capture(page, '18-file-editor-mobile-preview-390x884.png')

  assert.deepEqual(pageErrors, [], 'Browser pages should not throw uncaught JavaScript errors')
  const files = (await import('node:fs/promises')).readdir
  const previews = (await files(outputDirectory)).filter((name) => name.endsWith('.png'))
  assert.ok(previews.length >= 28, 'Expected at least 28 site preview PNGs, including the native SDK toolbar/style UI and paper states; captured ' + previews.length)
  console.log('Visual preview smoke test passed: ' + previews.length + ' PNG files saved to ' + outputDirectory)
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => undefined)
  if (server && server.exitCode === null) {
    server.kill('SIGTERM')
    await Promise.race([once(server, 'exit'), delay(5000)])
    if (server.exitCode === null) server.kill('SIGKILL')
  }
  await rm(dataDirectory, { recursive: true, force: true })
}
