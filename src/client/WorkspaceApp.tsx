import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { Icon } from './Icon'
import { useSync } from '@tldraw/sync'
import { Tldraw, createShapeId, defaultShapeUtils, uniqueId, useColorMode, useEditor, useValue, DefaultColorStyle, DefaultDashStyle, DefaultFillStyle, DefaultFontStyle, DefaultSizeStyle, type Editor, type TLAssetStore } from 'tldraw'
import CodeMirror from '@uiw/react-codemirror'
import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { OPEN_PROJECT_FILE_EVENT } from '../plugins/cells'
import { getPluginProps, mountPlugins } from '../plugins/registry'
import { isTldrawDevelopmentContext } from './license-mode'

type AuthUser = { id: string; username: string; role: 'admin' | 'member' }
type AuthStatus = {
  setupRequired: boolean
  authenticated: boolean
  registrationEnabled: boolean
  setupTokenConfigured?: boolean
  user: AuthUser | null
}
type SavedBoard = { id: string; name: string; updatedAt: string }
type ProjectFile = {
  path: string
  name: string
  isDirectory: boolean
  size: number
  updatedAt: string
}

type CanvasBackgroundMode = 'plain' | 'dots' | 'grid'
type ChatMessage = { id: number; roomId: string; username: string; content: string; createdAt: string }
type BoardFileInsertHandler = (path: string) => void

const CanvasBackgroundContext = createContext<CanvasBackgroundMode>('plain')
const CANVAS_BACKGROUND_STORAGE_KEY = 'tldr:canvas-background:'

function readCanvasBackground(roomId: string): CanvasBackgroundMode {
  try {
    const value = window.localStorage.getItem(CANVAS_BACKGROUND_STORAGE_KEY + roomId)
    if (value === 'dots' || value === 'grid' || value === 'plain') return value
  } catch {
    // Keep the default when browser storage is unavailable.
  }
  return 'plain'
}

function CanvasBackground() {
  const editor = useEditor()
  const mode = useContext(CanvasBackgroundContext)
  const camera = useValue('canvas background camera', () => editor.getCamera(), [editor])
  const isDarkMode = useColorMode() === 'dark'
  const spacing = Math.max(2.5, (mode === 'grid' ? 24 : 20) * camera.z)
  const offsetX = camera.x * camera.z
  const offsetY = camera.y * camera.z
  const dotColor = isDarkMode ? 'rgba(255, 255, 255, 0.34)' : '#C2C8C1'
  const minorLine = isDarkMode ? 'rgba(255, 255, 255, 0.13)' : '#E3E2DF'
  const majorLine = isDarkMode ? 'rgba(255, 255, 255, 0.2)' : '#C2C8C1'

  const backgroundImage = mode === 'dots'
    ? `radial-gradient(circle, ${dotColor} 1.3px, transparent 1.3px)`
    : mode === 'grid'
      ? [
          `linear-gradient(to right, ${minorLine} 1px, transparent 1px)`,
          `linear-gradient(to bottom, ${minorLine} 1px, transparent 1px)`,
          `linear-gradient(to right, ${majorLine} 1px, transparent 1px)`,
          `linear-gradient(to bottom, ${majorLine} 1px, transparent 1px)`,
        ].join(', ')
      : 'none'

  const backgroundSize = mode === 'grid'
    ? [
        `${spacing}px ${spacing}px`,
        `${spacing}px ${spacing}px`,
        `${spacing * 5}px ${spacing * 5}px`,
        `${spacing * 5}px ${spacing * 5}px`,
      ].join(', ')
    : `${spacing}px ${spacing}px`

  const backgroundPosition = mode === 'grid'
    ? [
        `${offsetX}px ${offsetY}px`,
        `${offsetX}px ${offsetY}px`,
        `${offsetX}px ${offsetY}px`,
        `${offsetX}px ${offsetY}px`,
      ].join(', ')
    : `${offsetX}px ${offsetY}px`

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        backgroundColor: '#FAF9F6',
        backgroundImage,
        backgroundSize,
        backgroundPosition,
      }}
    />
  )
}

const FILE_DRAG_TYPE = 'application/x-tldr-project-file'

function getRoomId(): string | null {
  const value = new URL(window.location.href).searchParams.get('room')
  return value && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : null
}

function openBoard(roomId: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('room', roomId)
  window.location.assign(url.toString())
}

function returnToBoards() {
  const url = new URL(window.location.href)
  url.searchParams.delete('room')
  window.location.assign(url.toString())
}

function fileParent(path: string): string {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index)
}

function fileExtension(path: string): string {
  const name = path.split('/').at(-1) ?? path
  const index = name.lastIndexOf('.')
  return index > 0 ? name.slice(index + 1).toLowerCase() : ''
}

function isTextFile(path: string): boolean {
  return /\.(md|markdown|txt|text|js|jsx|mjs|cjs|ts|tsx|py|rs|go|java|c|cc|cpp|h|hpp|cs|php|rb|sh|bash|zsh|json|jsonc|yaml|yml|toml|xml|html|css|scss|sass|less|sql|graphql|gql|vue|svelte|swift|kt|kts|dart|lua|r|pl|ex|exs|hs|elm|clj|cljs|scala|gradle|makefile|dockerfile|gitignore|env|ini|conf|log)$/i.test(path)
}

const MEDIA_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp4', 'webm', 'mov']

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

const multiplayerAssets: TLAssetStore = {
  async upload(_asset, file) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)
    const assetId = uniqueId() + '-' + (safeName || 'asset')
    const url = window.location.origin + '/uploads/' + encodeURIComponent(assetId)
    const response = await fetch(url, { method: 'PUT', body: file })
    if (!response.ok) {
      throw new Error('Asset upload failed: ' + response.status + ' ' + response.statusText)
    }
    return { src: url }
  },
  resolve(asset) {
    return asset.props.src
  },
}

function VellumMark({ large = false }: { large?: boolean }) {
  return (
    <img
      className={'vellum-mark' + (large ? ' is-large' : '')}
      src="/vellum-mark.png"
      alt=""
      aria-hidden="true"
      width={large ? 48 : 32}
      height={large ? 48 : 32}
      draggable={false}
    />
  )
}

function VellumBrand({ compact = false }: { compact?: boolean }) {
  return <span className={'vellum-brand' + (compact ? ' is-compact' : '')}><VellumMark /><span className="vellum-wordmark">VELLUM</span></span>
}

function LoadingScreen({ message = 'Opening workspace…' }: { message?: string }) {
  return <main className="setup-screen"><p className="workspace-loading">{message}</p></main>
}

function AuthScreen({
  status,
  onAuthenticated,
}: {
  status: AuthStatus
  onAuthenticated: (user: AuthUser) => void
}) {
  const [mode, setMode] = useState<'setup' | 'login' | 'register'>(status.setupRequired ? 'setup' : 'login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [setupToken, setSetupToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setMode(status.setupRequired ? 'setup' : 'login')
  }, [status.setupRequired])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const endpoint = mode === 'setup' ? '/api/auth/setup' : mode === 'register' ? '/api/auth/register' : '/api/auth/login'
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, ...(mode === 'setup' ? { setupToken } : {}) }),
      })
      const data = (await response.json().catch(() => ({}))) as { user?: AuthUser; error?: string }
      if (!response.ok || !data.user) throw new Error(data.error || 'Unable to authenticate.')

      // Do not trust a successful login response alone: the browser may have
      // rejected the Secure cookie when this instance is opened over plain HTTP.
      const sessionResponse = await fetch('/api/auth/status', { cache: 'no-store' })
      const session = (await sessionResponse.json().catch(() => ({}))) as AuthStatus
      if (!sessionResponse.ok || !session.authenticated || !session.user) {
        throw new Error(
          'The server accepted your credentials, but the browser did not keep the session cookie. ' +
          'For direct private-network HTTP access, set COOKIE_SECURE=false in ~/TLDR/.env and recreate the container. ' +
          'Keep COOKIE_SECURE=true when the browser-facing URL uses HTTPS.'
        )
      }
      onAuthenticated(session.user)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to authenticate.')
    } finally {
      setBusy(false)
    }
  }

  const isSetup = mode === 'setup'
  const isRegister = mode === 'register'

  return (
    <main className="auth-screen">
      <header className="auth-topbar">
        <div className="auth-brand-pill"><VellumBrand /></div>
        <span className="auth-version">WORKSPACE v2.4</span>
      </header>
      <section className="auth-card" aria-labelledby="auth-title">
        <header className="auth-card-heading">
          <VellumMark large />
          <h1 id="auth-title">{isSetup ? 'SET UP VELLUM' : isRegister ? 'CREATE YOUR VELLUM ACCOUNT' : 'SIGN IN TO VELLUM'}</h1>
          <p className="auth-description">
            {isSetup
              ? 'Create the first administrator account. Your workspace stays on your server.'
              : isRegister
                ? 'Create an account to start working together.'
                : 'Think on paper. Ship together.'}
          </p>
        </header>
        {isSetup && status.setupTokenConfigured === false ? (
          <p className="form-error" role="alert">
            Initial setup is not configured. Set a SETUP_TOKEN of at least 32 characters in the server environment, then restart the service.
          </p>
        ) : null}
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {isSetup && (
            <>
              <label htmlFor="auth-setup-token">Initial setup token</label>
              <input id="auth-setup-token" type="password" autoComplete="off" minLength={32} maxLength={128} required value={setupToken} onChange={(event) => setSetupToken(event.target.value)} aria-describedby="auth-setup-help" />
              <p id="auth-setup-help" className="field-hint">Enter the SETUP_TOKEN configured on the server. It is only used to create the first administrator.</p>
            </>
          )}
          <label htmlFor="auth-username">{isSetup || isRegister ? 'Username' : 'Workspace username'}</label>
          <input id="auth-username" autoComplete="username" placeholder="Username" minLength={3} maxLength={32} pattern={'[a-zA-Z0-9_.\\-]{3,32}'} required value={username} onChange={(event) => setUsername(event.target.value)} />
          <label htmlFor="auth-password">Password</label>
          <div className="password-field">
            <input id="auth-password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password" autoComplete={isSetup || isRegister ? 'new-password' : 'current-password'} minLength={isSetup || isRegister ? 12 : 1} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>
              <Icon name={showPassword ? 'visibility_off' : 'visibility'} />
            </button>
          </div>
          {(isSetup || isRegister) && <p className="field-hint">Use 12–128 characters. Usernames may contain letters, numbers, dots, underscores, and hyphens.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="workspace-primary-button auth-submit" type="submit" disabled={busy || (isSetup && status.setupTokenConfigured === false)}>
            {busy ? 'Please wait…' : isSetup ? 'Create administrator' : isRegister ? 'Create account' : 'Sign in to workspace'}
            {!busy && <Icon name="arrow_forward" />}
          </button>
        </form>
        {!status.setupRequired && status.registrationEnabled && (
          <p className="auth-switch">
            {isRegister ? 'Already have an account?' : 'New to Vellum?'}{' '}
            <button type="button" className="text-button" onClick={() => { setError(''); setMode(isRegister ? 'login' : 'register') }}>
              {isRegister ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        )}
        <p className="auth-footnote"><span>Sketch, organize files &amp; ship together~</span><span>Vellum · Self-hosted</span></p>
      </section>
    </main>
  )
}

function AuthGate() {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [loadError, setLoadError] = useState('')

  const refresh = useCallback(async () => {
    setLoadError('')
    try {
      const response = await fetch('/api/auth/status')
      if (!response.ok) throw new Error('Unable to check the sign-in state.')
      setStatus((await response.json()) as AuthStatus)
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Unable to reach the server.')
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  if (!status) {
    if (loadError) {
      return (
        <main className="auth-screen">
          <section className="auth-card">
            <h1>Workspace unavailable</h1>
            <p className="auth-description">{loadError}</p>
            <button className="workspace-primary-button" type="button" onClick={() => void refresh()}>Try again</button>
          </section>
        </main>
      )
    }
    return <LoadingScreen message="Checking your session…" />
  }

  if (status.authenticated && status.user) {
    return <Workspace user={status.user} onLogout={() => setStatus({ ...status, authenticated: false, user: null })} />
  }

  return <AuthScreen status={status} onAuthenticated={(user) => setStatus({ ...status, authenticated: true, setupRequired: false, user })} />
}

function FileExplorer({
  files,
  selectedPath,
  activeDirectory,
  onSelect,
  onDirectoryChange,
  onUpload,
  onCreateFile,
  onCreateFolder,
  onDelete,
  onAddToBoard,
}: {
  files: ProjectFile[]
  selectedPath: string | null
  activeDirectory: string
  onSelect: (path: string) => void
  onDirectoryChange: (path: string) => void
  onUpload: (files: FileList | File[], directory: string) => void
  onCreateFile: () => void
  onCreateFolder: () => void
  onDelete: (path: string) => void
  onAddToBoard?: (path: string) => void
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']))
  const [filter, setFilter] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  function handleUploadChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files?.length) onUpload(event.target.files, activeDirectory)
    event.target.value = ''
  }

  function handleLocalDrop(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.files.length) return
    event.preventDefault()
    onUpload(event.dataTransfer.files, activeDirectory)
  }

  const renderLevel = (parent: string, depth: number): ReactNode => {
    const children = filter.trim()
      ? files.filter((file) => !file.isDirectory && file.name.toLowerCase().includes(filter.trim().toLowerCase()))
      : files.filter((file) => fileParent(file.path) === parent)
      .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name, undefined, { numeric: true }))

    return children.map((file) => {
      const isExpanded = expanded.has(file.path)
      const isSelected = selectedPath === file.path
      const isActiveDirectory = activeDirectory === file.path
      return (
        <Fragment key={file.path}>
          <div className={'explorer-row' + (isSelected ? ' is-selected' : '') + (isActiveDirectory ? ' is-active-directory' : '')}>
            <button
              className="explorer-entry"
              type="button"
              style={{ paddingInlineStart: 12 + depth * 14 }}
              draggable={!file.isDirectory}
              onClick={() => {
                if (file.isDirectory) {
                  onDirectoryChange(file.path)
                  setExpanded((current) => {
                    const next = new Set(current)
                    if (next.has(file.path)) next.delete(file.path)
                    else next.add(file.path)
                    return next
                  })
                } else {
                  onSelect(file.path)
                }
              }}
              onDragStart={(event) => {
                if (file.isDirectory) return
                event.dataTransfer.setData(FILE_DRAG_TYPE, file.path)
                event.dataTransfer.setData('text/plain', file.path)
                event.dataTransfer.effectAllowed = 'copy'
              }}
              aria-expanded={file.isDirectory ? isExpanded : undefined}
              aria-current={isSelected ? 'page' : undefined}
              title={file.path}
            >
              <span className={'file-glyph ' + (file.isDirectory ? 'folder-glyph' : 'document-glyph')} aria-hidden="true">
                {file.isDirectory && <Icon name="chevron_right" className={'file-chevron' + (isExpanded ? ' is-expanded' : '')} />}
                <Icon name={file.isDirectory ? (isExpanded ? 'folder_open' : 'folder') : fileExtension(file.path) === 'md' ? 'description' : 'insert_drive_file'} />
              </span>
              <span className="explorer-entry-name">{file.name}</span>
            </button>
            {!file.isDirectory && onAddToBoard && (
              <button
                className="explorer-add-to-board"
                type="button"
                aria-label={'Add ' + file.name + ' to board'}
                title="Add to board"
                onClick={(event) => { event.stopPropagation(); onAddToBoard(file.path) }}
              >
                <Icon name="add" />
              </button>
            )}
            <button
              className="explorer-delete"
              type="button"
              aria-label={'Delete ' + file.name}
              title={'Delete ' + file.name}
              onClick={() => onDelete(file.path)}
            >
              <Icon name="delete" />
            </button>
          </div>
          {file.isDirectory && isExpanded && renderLevel(file.path, depth + 1)}
        </Fragment>
      )
    })
  }

  return (
    <section className="project-explorer" aria-labelledby="project-files-heading" onDragOver={(event) => {
      if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
    }} onDrop={handleLocalDrop}>
      <div className="explorer-heading">
        <div>
          <p className="eyebrow">PROJECT</p>
          <h2 id="project-files-heading">Files</h2>
        </div>
        <div className="explorer-tools">
          <button type="button" className="icon-btn-expandable" aria-label="New file" onClick={onCreateFile}><Icon name="add" /><span className="icon-btn-label">New file</span></button>
          <button type="button" className="icon-btn-expandable" aria-label="New folder" onClick={onCreateFolder}><Icon name="create_new_folder" /><span className="icon-btn-label">New folder</span></button>
          <button type="button" className="icon-btn-expandable" aria-label="Upload files" onClick={() => inputRef.current?.click()}><Icon name="upload" /><span className="icon-btn-label">Upload</span></button>
          <input ref={inputRef} type="file" multiple hidden onChange={handleUploadChange} />
        </div>
      </div>
      <label className="explorer-filter">
        <Icon name="search" />
        <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter files..." aria-label="Filter project files" />
      </label>
      <div className="explorer-section-label">
        <span>EXPLORER</span>
        <span className="tabular-nums"><AnimatedNumber value={files.filter((file) => !file.isDirectory).length} /> files</span>
      </div>
      <div className="vellum-drag-hint">Drag → Canvas</div>
      <div className="explorer-tree" role="group" aria-label="Workspace files">
        {files.length === 0 ? (
          <div className="explorer-empty">
            <p>No project files yet.</p>
            <span>Drop files here or use the upload button.</span>
          </div>
        ) : renderLevel('', 0)}
      </div>
      <div className="explorer-drop-note">Drop files here to add them to the project</div>
    </section>
  )
}

function BoardPreview({ index, name }: { index: number; name: string }) {
  const variants = ['live', 'tokens', 'flow', 'checklist'] as const
  const variant = variants[index % variants.length]
  const seed = name.length + index
  if (variant === 'live') {
    return (
      <span className="dashboard-board-preview preview-live" aria-hidden="true">
        <span className="preview-live-badge">LIVE</span>
        <span className="preview-dot-grid" />
        <span className="preview-note" style={{ transform: `rotate(${(seed % 3) - 1}deg)` }}>
          <span className="preview-note-title">Idea</span>
          <span className="preview-note-line" />
          <span className="preview-note-line short" />
        </span>
      </span>
    )
  }
  if (variant === 'tokens') {
    return (
      <span className="dashboard-board-preview preview-tokens" aria-hidden="true">
        <span className="preview-token-swatch" style={{ background: '#143D2B' }} />
        <span className="preview-token-swatch" style={{ background: '#D8E2D7' }} />
        <span className="preview-token-swatch" style={{ background: '#D95D39' }} />
        <span className="preview-token-swatch" style={{ background: '#FAF9F6', border: '1px solid #C2C8C1' }} />
        <span className="preview-token-label">Color tokens</span>
      </span>
    )
  }
  if (variant === 'flow') {
    return (
      <span className="dashboard-board-preview preview-flow" aria-hidden="true">
        <span className="preview-flow-pill">Brief</span>
        <span className="preview-flow-arrow" />
        <span className="preview-flow-pill is-accent">Design</span>
        <span className="preview-flow-arrow" />
        <span className="preview-flow-pill">Ship</span>
      </span>
    )
  }
  return (
    <span className="dashboard-board-preview preview-checklist" aria-hidden="true">
      <span className="preview-check-row"><span className="preview-check is-done" />Sprint plan</span>
      <span className="preview-check-row"><span className="preview-check is-done" />Review</span>
      <span className="preview-check-row"><span className="preview-check" />Ship notes</span>
    </span>
  )
}

function BoardOverview({
  boards,
  files,
  loading,
  error,
  search,
  onSearchChange,
  onRefresh,
  onOpen,
  onCreate,
  onOpenFile,
  onOpenCanvas,
  onOpenFiles,
  onImportFiles,
}: {
  boards: SavedBoard[]
  files: ProjectFile[]
  loading: boolean
  error: string
  search: string
  onSearchChange: (value: string) => void
  onRefresh: () => void
  onOpen: (id: string) => void
  onCreate: () => void
  onOpenFile: (path: string) => void
  onOpenCanvas: () => void
  onOpenFiles: () => void
  onImportFiles: (files: FileList) => void
}) {
  const importRef = useRef<HTMLInputElement>(null)
  const query = search.trim().toLowerCase()
  const visibleBoards = query ? boards.filter((board) => board.name.toLowerCase().includes(query)) : boards
  const recentFiles = [...files].filter((file) => !file.isDirectory).sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  const visibleFiles = query ? recentFiles.filter((file) => file.name.toLowerCase().includes(query) || file.path.toLowerCase().includes(query)) : recentFiles

  function handleImport(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files?.length) onImportFiles(event.target.files)
    event.target.value = ''
  }

  return (
    <section className="dashboard-page">
      <aside className="dashboard-sidebar" aria-label="Workspace overview">
        <section className="dashboard-sidebar-section">
          <p className="dashboard-section-label">WORKSPACE</p>
          <div className="dashboard-stat-grid">
            <div className="dashboard-stat-card"><strong className="tabular-nums"><AnimatedNumber value={boards.length} /></strong><span>Active boards</span></div>
            <div className="dashboard-stat-card"><strong className="tabular-nums"><AnimatedNumber value={recentFiles.length} /></strong><span>Project files</span></div>
          </div>
        </section>
        <section className="dashboard-sidebar-section">
          <p className="dashboard-section-label">COLLECTIONS</p>
          <button className="dashboard-collection is-active" type="button" aria-pressed="true" onClick={onRefresh}>
            <Icon name="folder_open" /><span>All Boards</span><small className="tabular-nums">{boards.length}</small>
          </button>
          <p className="dashboard-muted dashboard-muted-note">Starred, Shared with team, and Team Online appear only when real workspace data exists.</p>
        </section>
        <section className="dashboard-sidebar-section dashboard-recent-files">
          <div className="dashboard-sidebar-heading"><p className="dashboard-section-label">RECENT FILES</p><button type="button" onClick={onOpenFiles}>Open editor</button></div>
          {recentFiles.length === 0 ? <p className="dashboard-muted">Project files will appear here.</p> : recentFiles.slice(0, 6).map((file) => (
            <button className="dashboard-recent-file" key={file.path} type="button" onClick={() => onOpenFile(file.path)} title={file.path}>
              <Icon name={fileExtension(file.path) === 'md' ? 'description' : fileExtension(file.path) === 'pdf' ? 'picture_as_pdf' : 'code'} />
              <span>{file.name}</span><small>{fileExtension(file.path).toUpperCase() || 'FILE'}</small>
            </button>
          ))}
        </section>
        <div className="dashboard-sidebar-user"><span className="dashboard-user-avatar">V</span><span><strong>Private workspace</strong><small>Self-hosted</small></span></div>
      </aside>
      <div className="dashboard-main">
        <header className="dashboard-page-heading">
          <div><h1>Workspace boards</h1><p className="overview-description">Jump back into a collaborative canvas or open a linked project file.</p></div>
          <div className="dashboard-heading-actions">
            <button className="workspace-quiet-button" type="button" onClick={() => importRef.current?.click()}><Icon name="upload_file" />Import file</button>
            <input ref={importRef} type="file" multiple hidden onChange={handleImport} />
          </div>
        </header>
        {loading && <p className="workspace-message">Loading boards…</p>}
        {!loading && error && <p className="workspace-message workspace-error" role="alert">{error}</p>}
        {!loading && !error && (
          <div className="dashboard-board-grid">
            {visibleBoards.map((board, index) => (
              <button className="dashboard-board-card" key={board.id} type="button" onClick={() => onOpen(board.id)}>
                <BoardPreview index={index} name={board.name} />
                <span className="dashboard-board-details">
                  <span className="dashboard-board-title">{board.name}</span>
                  <span className="dashboard-board-meta">Edited {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(board.updatedAt))}</span>
                  <span className="dashboard-board-open">Open board <Icon name="arrow_forward" /></span>
                </span>
              </button>
            ))}
            <button className="dashboard-create-card" type="button" onClick={onCreate}>
              <Icon name="add" className="dashboard-create-icon" /><strong>Create a blank board</strong><span>Start blank, or import Markdown and other files from the header.</span>
            </button>
            {visibleBoards.length === 0 && visibleFiles.length === 0 && (
              query ? (
                <div className="dashboard-empty"><h2>No matches</h2><p>Nothing matched “{search.trim()}”. Try another search, or clear it.</p><button className="workspace-quiet-button" type="button" onClick={() => onSearchChange('')}>Clear search</button></div>
              ) : boards.length === 0 && recentFiles.length === 0 ? (
                <div className="dashboard-empty"><h2>Start your workspace</h2><p>Create a board for sketches and notes, or import a project file. Boards and files you add will show up here.</p></div>
              ) : null
            )}
          </div>
        )}
        {visibleFiles.length > 0 && (
          <section className="dashboard-file-section">
            <div className="dashboard-section-heading"><h2>Recent project files</h2><button className="workspace-quiet-button" type="button" onClick={onOpenFiles}>Open file editor</button></div>
            <div className="dashboard-file-list">{visibleFiles.slice(0, 4).map((file) => (
              <button className="dashboard-file-row" type="button" key={file.path} onClick={() => onOpenFile(file.path)}>
                <Icon name={fileExtension(file.path) === 'md' ? 'description' : fileExtension(file.path) === 'pdf' ? 'picture_as_pdf' : 'code'} />
                <strong>{file.name}</strong><small>{file.path}</small><span>Open <Icon name="arrow_forward" /></span>
              </button>
            ))}</div>
          </section>
        )}
      </div>
      <nav className="mobile-dashboard-nav" aria-label="Workspace views">
        <button className="is-active" type="button" aria-current="page"><Icon name="dashboard" />Boards</button>
        <button type="button" onClick={onOpenCanvas}><Icon name="draw" />Canvas</button>
        <button type="button" onClick={onOpenFiles}><Icon name="code" />Files</button>
      </nav>
    </section>
  )
}

function MarkdownPreview({ content }: { content: string }) {
  return (
    <article className="markdown-preview">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </article>
  )
}

function FileEditor({
  path,
  onSaved,
}: {
  path: string
  onSaved: () => void
}) {
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('edit')
  const [languageSupport, setLanguageSupport] = useState<LanguageSupport | null>(null)
  const fileModeRef = useRef<HTMLDivElement | null>(null)
  const isMarkdown = ['md', 'markdown'].includes(fileExtension(path))
  const isDirty = content !== savedContent
  const languageDescription = useMemo(() => LanguageDescription.matchFilename(languages, path), [path])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setMode('edit')
    fetch('/api/files/content?path=' + encodeURIComponent(path))
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { content?: string; error?: string }
        if (!response.ok || typeof data.content !== 'string') throw new Error(data.error || 'Unable to open this file.')
        if (active) {
          setContent(data.content)
          setSavedContent(data.content)
        }
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to open this file.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [path])

  useEffect(() => {
    let active = true
    setLanguageSupport(null)
    if (languageDescription) {
      void languageDescription.load().then((support) => {
        if (active) setLanguageSupport(support)
      }).catch(() => {
        if (active) setLanguageSupport(null)
      })
    }
    return () => { active = false }
  }, [languageDescription])

  const save = useCallback(async () => {
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/files/content?path=' + encodeURIComponent(path), {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: content,
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'Unable to save this file.')
      setSavedContent(content)
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save this file.')
    } finally {
      setSaving(false)
    }
  }, [content, onSaved, path])

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (isDirty && !saving && !loading) void save()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [isDirty, loading, save, saving])

  return (
    <section className="file-workspace">
      <header className="file-workspace-header">
        <div className="file-title-group">
          <span className="file-title-icon" aria-hidden="true"><Icon name={isMarkdown ? 'description' : 'insert_drive_file'} /></span>
          <div>
            <h1>{path.split('/').at(-1)}</h1>
            <p>{path} · {languageDescription?.name ?? 'Plain text'}{isDirty ? ' · Unsaved changes' : ' · Saved'}</p>
          </div>
        </div>
        <div className="file-editor-actions">
          {isMarkdown && (
            <div className="file-mode-switch" role="group" aria-label="Markdown view" ref={fileModeRef}>
              <SegmentedIndicator containerRef={fileModeRef} activeSelector=".is-active" className="is-surface" inset={3} activeKey={mode} />
              <button type="button" className={mode === 'edit' ? 'is-active' : ''} aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Edit</button>
              <button type="button" className={mode === 'split' ? 'is-active' : ''} aria-pressed={mode === 'split'} onClick={() => setMode('split')}>Split</button>
              <button type="button" className={mode === 'preview' ? 'is-active' : ''} aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
            </div>
          )}
          <button className="workspace-primary-button save-button" type="button" disabled={!isDirty || saving || loading} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </header>
      {error && <p className="file-editor-error" role="alert">{error}</p>}
      <div className={'file-editor-body' + (isMarkdown && mode === 'split' ? ' is-split' : '')}>
        {loading ? <p className="workspace-message">Opening file…</p> : isMarkdown && mode === 'preview'
          ? <MarkdownPreview content={content} />
          : isMarkdown && mode === 'split'
            ? (
              <div className="file-editor-split">
                <div className="file-editor-source">
                  <CodeMirror
                    value={content}
                    height="100%"
                    theme="light"
                    extensions={languageSupport ? [languageSupport] : []}
                    onChange={setContent}
                    basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, highlightActiveLineGutter: true, bracketMatching: true, closeBrackets: true, autocompletion: true }}
                    aria-label={'Edit ' + path}
                  />
                </div>
                <div className="file-editor-preview"><MarkdownPreview content={content} /></div>
              </div>
            )
            : (
              <CodeMirror
                value={content}
                height="100%"
                theme="light"
                extensions={languageSupport ? [languageSupport] : []}
                onChange={setContent}
                basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, highlightActiveLineGutter: true, bracketMatching: true, closeBrackets: true, autocompletion: true }}
                aria-label={'Edit ' + path}
              />
            )}
      </div>
      <footer className="file-editor-footer">
        <span className="save-state-chip"><Icon name={saving ? 'hourglass_top' : isDirty ? 'edit' : 'check'} />{saving ? 'Saving…' : isDirty ? 'Unsaved changes' : 'Saved'}</span>
        <span>{content.split('\n').length} lines · {formatFileSize(new Blob([content]).size)}</span>
        <span>Ctrl/⌘ S to save</span>
      </footer>
    </section>
  )
}

function StudioZoomControls() {
  const editor = useEditor()
  const zoom = useValue('studio zoom level', () => editor.getCamera().z, [editor])
  const percent = Math.round(zoom * 100)
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const closeZoomMenu = useCallback(() => { setZoomMenuOpen(false); buttonRef.current?.focus() }, [])
  usePopoverDismissal([buttonRef, menuRef], zoomMenuOpen, closeZoomMenu)
  useEffect(() => { if (zoomMenuOpen) menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus() }, [zoomMenuOpen])

  const setZoomLevel = useCallback((value: number) => {
    const camera = editor.getCamera()
    editor.setCamera({ ...camera, z: value / 100 }, { animation: { duration: 120 } })
    setZoomMenuOpen(false)
  }, [editor])

  const zoomToFit = useCallback(() => {
    editor.zoomToFit({ animation: { duration: 220 } })
    setZoomMenuOpen(false)
  }, [editor])

  return (
    <div className="studio-zoom-control vellum-zoom-pill" role="toolbar" aria-label="Canvas zoom">
      <button type="button" aria-label="Zoom out" onClick={() => editor.zoomOut()}><Icon name="remove" /></button>
      <div className="vellum-zoom-menu-anchor">
        <button ref={buttonRef} type="button" aria-label="Zoom level" aria-haspopup="menu" aria-expanded={zoomMenuOpen} onClick={() => setZoomMenuOpen((open) => !open)} className="vellum-zoom-percent">
          <span className="tabular-nums"><AnimatedNumber value={percent} />%</span>
        </button>
        {zoomMenuOpen && (
          <div ref={menuRef} className="vellum-zoom-menu" role="menu" aria-label="Zoom options">
            <button type="button" role="menuitem" onClick={() => setZoomLevel(50)}>50%</button>
            <button type="button" role="menuitem" onClick={() => setZoomLevel(100)}>100%</button>
            <button type="button" role="menuitem" onClick={() => setZoomLevel(200)}>200%</button>
            <div className="vellum-zoom-menu-divider" aria-hidden="true" />
            <button type="button" role="menuitem" onClick={zoomToFit}>Fit to screen</button>
          </div>
        )}
      </div>
      <button type="button" aria-label="Zoom in" onClick={() => editor.zoomIn()}><Icon name="add" /></button>
    </div>
  )
}


const TOOL_COLORS = ['black','grey','light-violet','violet','blue','light-blue','yellow','orange','green','light-green','light-red','red'] as const
const TOOL_SIZES = ['s','m','l','xl'] as const
const FILL_MODES = ['none','semi','solid','pattern'] as const
const DASH_MODES = ['draw','solid','dashed','dotted'] as const

function ToolOptionsPanel() {
  const editor = useEditor()
  const tool = useValue('tool', () => editor.getCurrentToolId(), [editor])
  const styles = useValue('styles', () => editor.getInstanceState().stylesForNextShape, [editor])
  const show = ['draw', 'highlight', 'geo', 'arrow', 'line', 'note', 'text', 'eraser', 'frame'].includes(tool)
  if (!show) return null
  const color = (styles[DefaultColorStyle.id] as string) ?? 'black'
  const size = (styles[DefaultSizeStyle.id] as string) ?? 'm'
  const fill = (styles[DefaultFillStyle.id] as string) ?? 'none'
  const dash = (styles[DefaultDashStyle.id] as string) ?? 'draw'
  function setStyle(prop: any, value: string) {
    editor.setStyleForNextShapes(prop, value)
    editor.setStyleForSelectedShapes(prop, value)
  }
  return (
    <div className="studio-tool-options" aria-label="Tool options">
      <div className="studio-tool-options__section">
        <p className="studio-tool-options__label">Color</p>
        <div className="studio-tool-options__colors">
          {TOOL_COLORS.map((c) => (
            <button key={c} type="button" className={'studio-tool-options__color is-' + c + (color === c ? ' is-active' : '')} aria-label={c} aria-pressed={color === c} onClick={() => setStyle(DefaultColorStyle, c)} />
          ))}
        </div>
      </div>
      {(tool !== 'eraser') && (
        <div className="studio-tool-options__section">
          <p className="studio-tool-options__label">Size</p>
          <div className="studio-tool-options__row">
            {TOOL_SIZES.map((s) => (
              <button key={s} type="button" className={size === s ? 'is-active' : ''} aria-pressed={size === s} onClick={() => setStyle(DefaultSizeStyle, s)}>{s.toUpperCase()}</button>
            ))}
          </div>
        </div>
      )}
      {(tool === 'geo' || tool === 'note') && (
        <div className="studio-tool-options__section">
          <p className="studio-tool-options__label">Fill</p>
          <div className="studio-tool-options__row">
            {FILL_MODES.map((f) => (
              <button key={f} type="button" className={fill === f ? 'is-active' : ''} aria-pressed={fill === f} onClick={() => setStyle(DefaultFillStyle, f)}>{f}</button>
            ))}
          </div>
        </div>
      )}
      {(tool === 'geo' || tool === 'arrow' || tool === 'line' || tool === 'draw') && (
        <div className="studio-tool-options__section">
          <p className="studio-tool-options__label">Dash</p>
          <div className="studio-tool-options__row">
            {DASH_MODES.map((d) => (
              <button key={d} type="button" className={dash === d ? 'is-active' : ''} aria-pressed={dash === d} onClick={() => setStyle(DefaultDashStyle, d)}>{d}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function usePopoverDismissal(refs: Array<{ current: HTMLElement | null }>, open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null
      if (target && refs.every((ref) => !ref.current?.contains(target))) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [open, onClose, refs])
}

function SegmentedIndicator({ containerRef, activeSelector, className = '', inset = 3, activeKey }: { containerRef: { current: HTMLElement | null }; activeSelector: string; className?: string; inset?: number; activeKey?: string | number }) {
  const [style, setStyle] = useState<{ x: number; y: number; w: number; h: number } | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const update = () => {
      const active = container.querySelector<HTMLElement>(activeSelector)
      if (!active) { setStyle(null); return }
      const c = container.getBoundingClientRect()
      const a = active.getBoundingClientRect()
      setStyle({ x: a.left - c.left + inset, y: a.top - c.top + inset, w: Math.max(0, a.width - inset * 2), h: Math.max(0, a.height - inset * 2) })
    }
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(container)
    for (const child of Array.from(container.children)) if (child instanceof HTMLElement) ro?.observe(child)
    window.addEventListener('resize', update)
    return () => { ro?.disconnect(); window.removeEventListener('resize', update) }
  }, [containerRef, activeSelector, inset, activeKey])

  if (!style) return null
  return <span className={'segmented-indicator ' + className} style={{ width: style.w, height: style.h, transform: `translate(${style.x}px, ${style.y}px)` }} aria-hidden="true" />
}

function NavIndicator({ containerRef }: { containerRef: { current: HTMLElement | null } }) {
  const [style, setStyle] = useState<{ x: number; w: number } | null>(null)
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const update = () => {
      const active = container.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"].is-active, .is-active')
      if (!active) { setStyle(null); return }
      const c = container.getBoundingClientRect()
      const a = active.getBoundingClientRect()
      const pad = 12
      setStyle({ x: a.left - c.left + pad, w: Math.max(0, a.width - pad * 2) })
    }
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(container)
    for (const child of Array.from(container.children)) if (child instanceof HTMLElement) ro?.observe(child)
    window.addEventListener('resize', update)
    return () => { ro?.disconnect(); window.removeEventListener('resize', update) }
  }, [containerRef])
  if (!style) return null
  return <span className="nav-tab-indicator" style={{ width: style.w, transform: `translateX(${style.x}px)` }} aria-hidden="true" />
}

function AnimatedNumber({ value, className = '' }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(value)
  const prev = useRef(value)
  useEffect(() => {
    const from = prev.current
    const to = value
    if (from === to) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) { prev.current = to; setDisplay(to); return }
    const duration = 220
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(Math.round(from + (to - from) * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
      else prev.current = to
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  useEffect(() => { prev.current = value }, []) // mount only
  return <span className={className}>{display}</span>
}
const VELLUM_INKS = [
  { id: 'green', label: 'Botanical Pine', hex: '#143D2B' },
  { id: 'black', label: 'Charcoal', hex: '#1B1C1A' },
  { id: 'grey', label: 'Stone', hex: '#576158' },
  { id: 'orange', label: 'Terracotta', hex: '#D95D39' },
] as const

type InkId = typeof VELLUM_INKS[number]['id']
type PenMode = 'pen' | 'marker' | 'laser'

function BoardEditor({
  roomId,
  username,
  boards,
  files,
  filesLoading,
  filesError,
  activeDirectory,
  onDirectoryChange,
  onOpenBoard,
  onRenameBoard,
  onDeleteBoard,
  onOpenFile,
  onUploadFiles,
  onCreateFile,
  onCreateFolder,
  onDeleteFile,
  onAddFileToBoard,
  chatOpen,
  onToggleChat,
  onCopyLink,
  onInsertFileReady,
}: {
  roomId: string
  username: string
  boards: SavedBoard[]
  files: ProjectFile[]
  filesLoading: boolean
  filesError: string
  activeDirectory: string
  onDirectoryChange: (path: string) => void
  onOpenBoard: (id: string) => void
  onRenameBoard: (id: string, name: string) => void
  onDeleteBoard: (id: string, name: string) => void
  onOpenFile: (path: string) => void
  onUploadFiles: (incoming: FileList | File[], directory: string) => void
  onCreateFile: () => void
  onCreateFolder: () => void
  onDeleteFile: (path: string) => void
  onAddFileToBoard: (path: string) => void
  chatOpen: boolean
  onToggleChat: () => void
  onCopyLink: () => void
  onInsertFileReady: (handler: BoardFileInsertHandler | null) => void
}) {
  const pluginProps = useMemo(() => getPluginProps(), [])
  const allShapeUtils = useMemo(() => [...defaultShapeUtils, ...(pluginProps.shapeUtils ?? [])], [pluginProps.shapeUtils])
  // Include default + plugin shape utils in the synced store schema so custom vellum cells validate.
  const store = useSync({
    uri: window.location.origin + '/connect/' + roomId,
    assets: multiplayerAssets,
    shapeUtils: allShapeUtils,
  })
  const editorRef = useRef<Editor | null>(null)
  const historyCleanupRef = useRef<(() => void) | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [licenseKey, setLicenseKey] = useState<string | null>(null)
  const [configFailed, setConfigFailed] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [dropError, setDropError] = useState('')
  const [backgroundMode, setBackgroundMode] = useState<CanvasBackgroundMode>(() => readCanvasBackground(roomId))
  const [filesPanelOpen, setFilesPanelOpen] = useState(() => window.innerWidth >= 1500 && window.innerWidth / Math.max(window.innerHeight, 1) > 1.72)
  const [boardMenuOpen, setBoardMenuOpen] = useState(false)
  const [penMode, setPenMode] = useState<PenMode>('pen')
  const [activeInk, setActiveInk] = useState<InkId>('green')
  const [activeTool, setActiveTool] = useState('select')
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const boardMenuRef = useRef<HTMLDivElement>(null)
  const modeSwitchRef = useRef<HTMLElement | null>(null)
  const bgSwitchRef = useRef<HTMLDivElement | null>(null)
  const penModeRef = useRef<HTMLDivElement | null>(null)
  const closePopovers = useCallback(() => {
    setBoardMenuOpen(false)
  }, [])
  const popoverRefs = useMemo(() => [boardMenuRef], [])
  usePopoverDismissal(popoverRefs, boardMenuOpen, closePopovers)
  const [studioMode, setStudioMode] = useState<'contribute' | 'create' | 'present'>('create')
  const editorComponents = useMemo(
    () => ({
      ...(pluginProps.components ?? {}),
      Background: CanvasBackground,
      Grid: null,
      Toolbar: null,
      StylePanel: null,
      ZoomMenu: null,
      ActionsMenu: null,
      QuickActions: null,
      HelpMenu: null,
      MainMenu: null,
      PageMenu: null,
      NavigationPanel: null,
      Minimap: null,
      DebugMenu: null,
      DebugPanel: null,
      SharePanel: null,
      CursorChatBubble: null,
      PeopleMenu: null,
    }),
    [pluginProps]
  )
  const currentBoard = boards.find((board) => board.id === roomId)
  const boardTitle = currentBoard?.name ?? ('Board ' + roomId.slice(0, 6))

  const onMount = useCallback((editor: Editor) => {
    editorRef.current = editor
    mountPlugins(editor)
    editor.setStyleForNextShapes(DefaultColorStyle, 'green')
    editor.setStyleForNextShapes(DefaultFontStyle, 'draw')
    editor.setCurrentTool('select')
    setActiveTool(editor.getCurrentToolId())
    editor.on('event', () => {
      setActiveTool(editor.getCurrentToolId())
    })

    historyCleanupRef.current?.()
    const syncHistory = () => {
      setCanUndo(editor.getCanUndo())
      setCanRedo(editor.getCanRedo())
    }
    syncHistory()
    const unsub = editor.store.listen(syncHistory, { scope: 'document' })
    historyCleanupRef.current = unsub
  }, [])

  useEffect(() => () => { historyCleanupRef.current?.(); historyCleanupRef.current = null }, [])

  const selectTool = useCallback((tool: string) => {
    editorRef.current?.setCurrentTool(tool)
    setActiveTool(tool)
    if (tool === 'draw' || tool === 'highlight' || tool === 'laser') {
      setPenMode(tool === 'draw' ? 'pen' : tool === 'highlight' ? 'marker' : 'laser')
    }
  }, [])

  const applyInk = useCallback((ink: InkId) => {
    setActiveInk(ink)
    const editor = editorRef.current
    if (!editor) return
    editor.setStyleForNextShapes(DefaultColorStyle, ink)
    editor.setStyleForSelectedShapes(DefaultColorStyle, ink)
  }, [])

  const applyPenMode = useCallback((mode: PenMode) => {
    setPenMode(mode)
    const tool = mode === 'pen' ? 'draw' : mode === 'marker' ? 'highlight' : 'laser'
    selectTool(tool)
  }, [selectTool])

  // Project-file cells dispatch OPEN_PROJECT_FILE_EVENT (see plugins/cells.tsx);
  // route it to the same onOpenFile the file explorer uses.
  useEffect(() => {
    const handler = (event: Event) => {
      const path = (event as CustomEvent<string>).detail
      if (typeof path === 'string' && path) onOpenFile(path)
    }
    window.addEventListener(OPEN_PROJECT_FILE_EVENT, handler)
    return () => window.removeEventListener(OPEN_PROJECT_FILE_EVENT, handler)
  }, [onOpenFile])

  useEffect(() => {
    try {
      window.localStorage.setItem(CANVAS_BACKGROUND_STORAGE_KEY + roomId, backgroundMode)
    } catch {
      // Keep the active board preference even when storage is unavailable.
    }
  }, [backgroundMode, roomId])

  useEffect(() => {
    let cancelled = false
    fetch('/api/config')
      .then(async (response) => {
        if (!response.ok) throw new Error('Unable to load server configuration')
        return (await response.json()) as { licenseKey: string }
      })
      .then((config) => { if (!cancelled) setLicenseKey(config.licenseKey ?? '') })
      .catch(() => {
        if (!cancelled) {
          setLicenseKey('')
          setConfigFailed(true)
        }
      })
    return () => { cancelled = true }
  }, [])

  const insertProjectFile = useCallback(async (editor: Editor, path: string, point: { x: number; y: number }) => {
    const fileName = path.split('/').at(-1) ?? 'project-file'
    const extension = fileExtension(path)
    if (MEDIA_EXTENSIONS.includes(extension)) {
      const response = await fetch('/api/files/download?path=' + encodeURIComponent(path))
      if (!response.ok) throw new Error('Unable to load the project file.')
      const blob = await response.blob()
      const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' })
      await editor.putExternalContent({ type: 'files', files: [file], point })
      return
    }
    const createCell = (type: 'vellum-markdown-cell' | 'vellum-code-cell' | 'vellum-web-cell' | 'vellum-file-cell', w: number, h: number, content: string) => {
      const id = createShapeId()
      editor.createShape({
        id,
        type,
        x: point.x - w / 2,
        y: point.y - h / 2,
        props: { w, h, filePath: path, content, title: fileName },
      })
      editor.select(id)
    }
    if (extension === 'html' || extension === 'htm') {
      createCell('vellum-web-cell', 520, 360, '')
    } else if (extension === 'md' || extension === 'markdown') {
      const response = await fetch('/api/files/content?path=' + encodeURIComponent(path))
      if (!response.ok) throw new Error('Unable to load the project file.')
      const { content } = await response.json() as { content: string }
      createCell('vellum-markdown-cell', 520, 420, content)
    } else if (isTextFile(path)) {
      const response = await fetch('/api/files/content?path=' + encodeURIComponent(path))
      if (!response.ok) throw new Error('Unable to load the project file.')
      const { content } = await response.json() as { content: string }
      createCell('vellum-code-cell', 560, 360, content)
    } else {
      createCell('vellum-file-cell', 260, 96, '')
    }
  }, [])

  const handleCanvasDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    const localFiles = Array.from(event.dataTransfer.files)
    const path = event.dataTransfer.getData(FILE_DRAG_TYPE)
    setDropActive(false)
    if (localFiles.length > 0) {
      event.preventDefault()
      const editor = editorRef.current
      if (!editor) return
      const point = editor.screenToPage({ x: event.clientX, y: event.clientY })
      void (async () => {
        try {
          await editor.putExternalContent({ type: 'files', files: localFiles, point })
          setDropError('')
        } catch (cause) {
          setDropError(cause instanceof Error ? cause.message : 'Unable to add these files to the board.')
        }
      })()
      return
    }
    if (!path) return
    event.preventDefault()
    const editor = editorRef.current
    if (!editor) return
    const dropPoint = editor.screenToPage({ x: event.clientX, y: event.clientY })
    void (async () => {
      try {
        await insertProjectFile(editor, path, dropPoint)
        setDropError('')
      } catch (cause) {
        setDropError(cause instanceof Error ? cause.message : 'Unable to add this file to the board.')
      }
    })()
  }, [insertProjectFile])

  const addProjectFileToCanvas = useCallback(async (path: string) => {
    const editor = editorRef.current
    if (!editor) {
      setDropError('The board is still starting. Try again in a moment.')
      return
    }
    const bounds = stageRef.current?.getBoundingClientRect()
    const screenPoint = bounds
      ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    const point = editor.screenToPage(screenPoint)
    try {
      await insertProjectFile(editor, path, point)
      setDropError('')
    } catch (cause) {
      setDropError(cause instanceof Error ? cause.message : 'Unable to add this file to the board.')
    }
  }, [insertProjectFile])

  useEffect(() => {
    const clearDrop = () => setDropActive(false)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clearDrop()
    }
    window.addEventListener('dragend', clearDrop)
    window.addEventListener('drop', clearDrop, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('dragend', clearDrop)
      window.removeEventListener('drop', clearDrop, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  useEffect(() => {
    onInsertFileReady((path) => { void addProjectFileToCanvas(path) })
    return () => onInsertFileReady(null)
  }, [addProjectFileToCanvas, onInsertFileReady])

  const duplicateSelection = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.duplicateShapes(editor.getSelectedShapeIds())
  }, [])

  const deleteSelection = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.deleteShapes(editor.getSelectedShapeIds())
  }, [])

  if (licenseKey === null) return <div className="canvas-loading">Starting your board…</div>
  if (configFailed && import.meta.env.PROD) {
    return <div className="canvas-state"><h2>Server configuration unavailable</h2><p>Check that the Node server is running, then reload this page.</p></div>
  }
  const keylessDevelopmentMode = !licenseKey && isTldrawDevelopmentContext(window.location.protocol, window.location.hostname)
  if (!licenseKey && import.meta.env.PROD && !keylessDevelopmentMode) {
    return <div className="canvas-state"><h2>tldraw license key required</h2><p>Production use over HTTPS on this hostname requires a valid tldraw license key. Add TLDRAW_LICENSE_KEY to your server environment and restart the container.</p><a href="https://tldraw.dev/community/license" target="_blank" rel="noreferrer">Read the official tldraw license information</a></div>
  }

  const railButtons: Array<{ id: string; label: string; icon: string; tool?: string; action?: () => void; dividerAfter?: boolean }> = [
    { id: 'select', label: 'Select', icon: 'near_me', tool: 'select' },
    { id: 'hand', label: 'Pan', icon: 'back_hand', tool: 'hand', dividerAfter: true },
    { id: 'draw', label: 'Draw', icon: 'draw', tool: 'draw' },
    { id: 'highlight', label: 'Highlight', icon: 'highlighter', tool: 'highlight' },
    { id: 'laser', label: 'Laser', icon: 'laser', tool: 'laser' },
    { id: 'eraser', label: 'Eraser', icon: 'ink_eraser', tool: 'eraser', dividerAfter: true },
    { id: 'geo', label: 'Shapes', icon: 'interests', tool: 'geo' },
    { id: 'arrow', label: 'Arrow', icon: 'north_east', tool: 'arrow' },
    { id: 'line', label: 'Line', icon: 'horizontal_rule', tool: 'line' },
    { id: 'text', label: 'Text', icon: 'title', tool: 'text' },
    { id: 'note', label: 'Sticky Note', icon: 'sticky_note_2', tool: 'note' },
    { id: 'frame', label: 'Frame', icon: 'crop_free', tool: 'frame', dividerAfter: true },
    { id: 'asset', label: 'Image', icon: 'image', action: () => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*,video/*'
      input.multiple = true
      input.onchange = () => {
        const editor = editorRef.current
        const files = Array.from(input.files ?? [])
        if (!editor || files.length === 0) return
        const bounds = stageRef.current?.getBoundingClientRect()
        const point = editor.screenToPage(bounds ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 })
        void editor.putExternalContent({ type: 'files', files, point })
      }
      input.click()
    } },
    { id: 'eraser', label: 'Eraser', icon: 'ink_eraser', tool: 'eraser' },
  ]

  return (
    <div
      ref={stageRef}
      className={'canvas-stage studio-canvas' + (dropActive ? ' is-file-drop-active' : '') + (filesPanelOpen ? ' has-files-panel' : '')}
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).some((type) => type === FILE_DRAG_TYPE || type === 'Files')) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setDropActive(true)
        }
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget as Node | null
        if (!next || !event.currentTarget.contains(next)) setDropActive(false)
      }}
      onDrop={handleCanvasDrop}
    >
      <CanvasBackgroundContext.Provider value={backgroundMode}>
        <Tldraw {...pluginProps} components={editorComponents} store={store} onMount={onMount} licenseKey={licenseKey || undefined}>
          <StudioZoomControls />
          <ToolOptionsPanel />
        </Tldraw>
      </CanvasBackgroundContext.Provider>
      {keylessDevelopmentMode && <div className="canvas-license-note" role="status">Local preview · production deployments require a valid tldraw license key.</div>}
      {dropActive && <div className="canvas-drop-overlay" aria-hidden="true"><span>Drop into board</span></div>}
      {dropError && <div className="workspace-toast" role="status">{dropError}</div>}

      <header className="studio-canvas-header">
        <div className="studio-header-pill studio-header-left">
          <div className="studio-board-switcher" ref={boardMenuRef}>
            <button type="button" className="studio-board-trigger" aria-expanded={boardMenuOpen} aria-haspopup="true" onClick={() => { setBoardMenuOpen((value) => !value) }}>
              <VellumMark /><span>{boardTitle}</span>
              <Icon name="expand_more" />
            </button>
            {boardMenuOpen && (
              <div className="studio-board-menu">
                <p className="dashboard-section-label">BOARDS</p>
                {boards.map((board) => (
                  <div key={board.id} className={'studio-board-menu-row' + (board.id === roomId ? ' is-current' : '')}>
                    <button type="button" className="studio-board-menu-open" onClick={() => { setBoardMenuOpen(false); onOpenBoard(board.id) }}>
                      <span className="sidebar-board-dot" aria-hidden="true" /><span className="studio-board-menu-name">{board.name}</span>
                    </button>
                    <button type="button" className="studio-board-menu-action" aria-label={'Rename ' + board.name} title="Rename" onClick={() => { setBoardMenuOpen(false); onRenameBoard(board.id, board.name) }}><Icon name="edit" /></button>
                    <button type="button" className="studio-board-menu-action is-danger" aria-label={'Delete ' + board.name} title="Delete" onClick={() => { setBoardMenuOpen(false); onDeleteBoard(board.id, board.name) }}><Icon name="delete" /></button>
                  </div>
                ))}
                <button type="button" className="studio-board-new" onClick={() => { setBoardMenuOpen(false); onOpenBoard(uniqueId()) }}>
                  <Icon name="add" />New board
                </button>
              </div>
            )}
          </div>
          <span className="studio-header-separator" />
          <button type="button" className={'studio-header-action' + (filesPanelOpen ? ' is-selected' : '')} aria-pressed={filesPanelOpen} aria-label="Files" onClick={() => setFilesPanelOpen((value) => !value)}>
            <Icon name="folder_open" /><span>Files</span>
          </button>
          <span className="studio-header-separator" />
          <button type="button" className="studio-icon-button icon-btn-expandable" aria-label="Undo" disabled={!canUndo} onClick={() => editorRef.current?.undo()}><Icon name="undo" /><span className="icon-btn-label">Undo</span></button>
          <button type="button" className="studio-icon-button icon-btn-expandable" aria-label="Redo" disabled={!canRedo} onClick={() => editorRef.current?.redo()}><Icon name="redo" /><span className="icon-btn-label">Redo</span></button>
          <span className="studio-header-separator" />
          <div className="studio-background-switch" role="group" aria-label="Canvas background" ref={bgSwitchRef}>
            <SegmentedIndicator containerRef={bgSwitchRef} activeSelector='[aria-pressed="true"]' className="is-soft" inset={2} activeKey={backgroundMode} />
            <button type="button" aria-label="Blank canvas" aria-pressed={backgroundMode === 'plain'} onClick={() => setBackgroundMode('plain')}>Blank</button>
            <button type="button" aria-label="Dotted canvas" aria-pressed={backgroundMode === 'dots'} onClick={() => setBackgroundMode('dots')}>Dots</button>
            <button type="button" aria-label="Grid canvas" aria-pressed={backgroundMode === 'grid'} onClick={() => setBackgroundMode('grid')}>Grid</button>
          </div>
        </div>

        <nav className="studio-header-pill studio-mode-switch" aria-label="Canvas mode" ref={modeSwitchRef}>
          <SegmentedIndicator containerRef={modeSwitchRef} activeSelector=".is-active" className="" inset={5} activeKey={studioMode} />
          <button type="button" className={studioMode === 'contribute' ? 'is-active' : ''} aria-pressed={studioMode === 'contribute'} onClick={() => { setStudioMode('contribute'); if (!chatOpen) onToggleChat() }}>
            <Icon name="chat_bubble_outline" />Contribute
          </button>
          <button type="button" className={studioMode === 'create' ? 'is-active' : ''} aria-pressed={studioMode === 'create'} onClick={() => { setStudioMode('create'); selectTool('select') }}>
            <Icon name="edit" />Create
          </button>
          <button type="button" className={studioMode === 'present' ? 'is-active' : ''} aria-pressed={studioMode === 'present'} onClick={() => { setStudioMode('present'); editorRef.current?.zoomToFit({ animation: { duration: 220 } }); selectTool('hand') }}>
            <Icon name="play_arrow" />Present
          </button>
        </nav>

        <div className="studio-header-pill studio-header-right">
          <div className="studio-presence" aria-label={'Signed in as ' + username}>
            <span className="studio-avatar is-current" title={username}>{username.slice(0, 1).toUpperCase()}</span>
          </div>
          <span className="studio-header-separator" />
          <button type="button" className={'studio-header-action' + (chatOpen ? ' is-selected' : '')} aria-label="Toggle team chat" aria-pressed={chatOpen} onClick={onToggleChat}>
            <Icon name="forum" /><span>Chat</span>
          </button>
          <button type="button" id="share-btn" className="studio-share-button" onClick={onCopyLink}>
            <Icon name="person_add" /><span>Share</span>
          </button>
        </div>
      </header>

      <div className="studio-mobile-background-switch studio-background-switch" role="group" aria-label="Canvas background">
        <button type="button" aria-label="Blank canvas" aria-pressed={backgroundMode === 'plain'} onClick={() => setBackgroundMode('plain')}>Blank</button>
        <button type="button" aria-label="Dotted canvas" aria-pressed={backgroundMode === 'dots'} onClick={() => setBackgroundMode('dots')}>Dots</button>
        <button type="button" aria-label="Grid canvas" aria-pressed={backgroundMode === 'grid'} onClick={() => setBackgroundMode('grid')}>Grid</button>
      </div>

      <div className="vellum-tool-rail" aria-label="Canvas tools">
        <div className="vellum-rail-tools">
          {railButtons.map((button) => (
            <Fragment key={button.id}>
              <button
                type="button"
                className={'vellum-rail-button' + ((button.tool && activeTool === button.tool) ? ' is-active' : '')}
                aria-label={button.label}
                aria-pressed={button.tool ? activeTool === button.tool : undefined}
                title={button.label}
                onClick={() => button.tool ? selectTool(button.tool) : button.action?.()}
              >
                <Icon name={button.icon} />
              </button>
              {button.dividerAfter && <span className="vellum-rail-divider" aria-hidden="true" />}
            </Fragment>
          ))}
        </div>
      </div>

      {filesPanelOpen && (
        <div className="studio-file-browser vellum-file-browser">
          <div className="vellum-file-browser-inner">
            {filesLoading && files.length === 0 ? <p className="explorer-loading">Loading files…</p> :
             filesError ? <div className="explorer-load-error"><p>{filesError}</p><button type="button" onClick={() => window.location.reload()}>Retry</button></div> :
             <FileExplorer
               files={files}
               selectedPath={null}
               activeDirectory={activeDirectory}
               onSelect={onOpenFile}
               onDirectoryChange={onDirectoryChange}
               onUpload={onUploadFiles}
               onCreateFile={onCreateFile}
               onCreateFolder={onCreateFolder}
               onDelete={onDeleteFile}
               onAddToBoard={onAddFileToBoard}
             />}
          </div>
          <div className="vellum-pen-style" aria-label="Pen and style">
            <p className="dashboard-section-label">PEN &amp; STYLE</p>
            <div className="vellum-mode-switch" role="group" aria-label="Drawing mode" ref={penModeRef}>
              <SegmentedIndicator containerRef={penModeRef} activeSelector=".is-active" className="is-soft" inset={2} activeKey={penMode} />
              {(['pen', 'marker', 'laser'] as const).map((mode) => (
                <button key={mode} type="button" className={penMode === mode ? 'is-active' : ''} aria-pressed={penMode === mode} onClick={() => applyPenMode(mode)}>
                  {mode === 'pen' ? 'Pen' : mode === 'marker' ? 'Marker' : 'Laser'}
                </button>
              ))}
            </div>
            <div className="vellum-ink-swatches" role="group" aria-label="Ink color">
              {VELLUM_INKS.map((ink) => (
                <button
                  key={ink.id}
                  type="button"
                  className={'vellum-ink-swatch' + (activeInk === ink.id ? ' is-active' : '')}
                  aria-label={ink.label}
                  aria-pressed={activeInk === ink.id}
                  title={ink.label}
                  style={{ backgroundColor: ink.hex }}
                  onClick={() => applyInk(ink.id)}
                />
              ))}
            </div>
            <p className="vellum-style-note">Cursors are shown live by tldraw when others join this board.</p>
          </div>
        </div>
      )}

      <div className="studio-quick-actions vellum-bottom-bar">
        <button type="button" onClick={duplicateSelection}><Icon name="content_copy" />Duplicate</button>
        <button type="button" onClick={deleteSelection}><Icon name="delete" />Delete</button>
        <span className="vellum-user-dot" title={username} aria-label={'Active user: ' + username}>{username.slice(0, 1).toUpperCase()}</span>
      </div>
    </div>
  )
}

function ChatPanel({ roomId, username }: { roomId: string; username: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const lastMessageId = useRef(0)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let active = true
    let polling = false
    lastMessageId.current = 0
    setMessages([])
    setLoading(true)
    setError('')

    const refresh = async (initial: boolean) => {
      if (polling) return
      polling = true
      try {
        const after = initial ? 0 : lastMessageId.current
        const query = initial || after === 0 ? '' : '?after=' + String(after)
        const response = await fetch('/api/chat/' + encodeURIComponent(roomId) + query, { cache: 'no-store' })
        const data = (await response.json().catch(() => ({}))) as { messages?: ChatMessage[]; error?: string }
        if (!response.ok || !Array.isArray(data.messages)) {
          throw new Error(data.error || 'Unable to load chat messages.')
        }
        if (!active) return

        if (initial) {
          setMessages(data.messages)
        } else if (data.messages.length > 0) {
          setMessages((current) => {
            const combined = new Map<number, ChatMessage>()
            for (const message of current) combined.set(message.id, message)
            for (const message of data.messages ?? []) combined.set(message.id, message)
            return Array.from(combined.values()).sort((a, b) => a.id - b.id).slice(-100)
          })
        }

        if (data.messages.length > 0) {
          lastMessageId.current = Math.max(lastMessageId.current, ...data.messages.map((message) => message.id))
        }
        setError('')
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load chat messages.')
      } finally {
        polling = false
        if (active) setLoading(false)
      }
    }

    void refresh(true)
    const interval = window.setInterval(() => { void refresh(false) }, 2500)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [roomId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || sending) return

    setSending(true)
    setError('')
    try {
      const response = await fetch('/api/chat/' + encodeURIComponent(roomId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })
      const data = (await response.json().catch(() => ({}))) as { message?: ChatMessage; error?: string }
      if (!response.ok || !data.message) throw new Error(data.error || 'Unable to send this message.')

      const saved = data.message
      lastMessageId.current = Math.max(lastMessageId.current, saved.id)
      setMessages((current) => {
        const combined = current.filter((message) => message.id !== saved.id)
        combined.push(saved)
        return combined.sort((a, b) => a.id - b.id).slice(-100)
      })
      setDraft('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to send this message.')
    } finally {
      setSending(false)
    }
  }

  const roomLabel = roomId === 'workspace' ? 'Workspace chat' : 'Board ' + roomId.slice(0, 6)

  return (
    <section className="chat-panel" aria-label="Shared chat">
      <div className="chat-room-meta">
        <span className="chat-room-mark" aria-hidden="true">#</span>
        <div>
          <strong>{roomLabel}</strong>
          <span>Shared with everyone in this workspace</span>
        </div>
      </div>
      {error && <p className="chat-error" role="status">{error}</p>}
      <div className="chat-messages" aria-live="polite" aria-relevant="additions text">
        {loading ? (
          <p className="chat-state">Loading conversation…</p>
        ) : messages.length === 0 ? (
          <div className="chat-empty">
            <span className="chat-empty-mark" aria-hidden="true"><Icon name="auto_awesome" /></span>
            <strong>Start the conversation</strong>
            <p>Share a thought, ask a question, or leave a note for the team.</p>
          </div>
        ) : messages.map((message) => {
          const mine = message.username === username
          const created = new Date(message.createdAt)
          const timeLabel = created.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          const fullLabel = created.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          return (
            <article className={'chat-message' + (mine ? ' is-mine' : '')} key={message.id}>
              <div className="chat-message-meta">
                <strong>{mine ? 'You' : message.username}</strong>
                <time dateTime={message.createdAt} title={fullLabel}>{timeLabel}</time>
              </div>
              <p>{message.content}</p>
            </article>
          )
        })}
        <div ref={bottomRef} />
      </div>
      <form className="chat-composer" onSubmit={(event) => void sendMessage(event)}>
        <textarea
          aria-label="Write a chat message"
          placeholder="Write a message…"
          rows={3}
          maxLength={2000}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="chat-composer-footer">
          <span>Enter to send · Shift + Enter for a new line</span>
          <button type="submit" disabled={!draft.trim() || sending}>{sending ? 'Sending…' : <>Send <Icon name="send" /></>}</button>
        </div>
      </form>
    </section>
  )
}

function WorkspaceDock({
  roomId,
  username,
  onClose,
}: {
  roomId: string
  username: string
  onClose: () => void
}) {
  return (
    <aside id="workspace-chat-panel" className="workspace-dock" aria-label="Board chat">
      <header className="dock-heading">
        <div>
          <p className="eyebrow">CONVERSATION</p>
          <strong>Team chat</strong>
        </div>
        <button type="button" className="dock-close icon-btn-expandable" aria-label="Close chat" onClick={onClose}><Icon name="close" /><span className="icon-btn-label">Close</span></button>
      </header>
      <ChatPanel roomId={roomId} username={username} />
    </aside>
  )
}

function Workspace({ user, onLogout }: { user: AuthUser; onLogout: () => void }) {
  const roomId = getRoomId()
  const [explorerOpen, setExplorerOpen] = useState(false)
  const [files, setFiles] = useState<ProjectFile[]>([])
  const [boards, setBoards] = useState<SavedBoard[]>([])
  const [filesLoading, setFilesLoading] = useState(true)
  const [boardsLoading, setBoardsLoading] = useState(true)
  const [filesError, setFilesError] = useState('')
  const [boardsError, setBoardsError] = useState('')
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [activeDirectory, setActiveDirectory] = useState('')
  const [dockOpen, setDockOpen] = useState(() => Boolean(roomId) && window.matchMedia('(min-width: 1181px)').matches)
  const [notice, setNotice] = useState('')
  const [dashboardSearch, setDashboardSearch] = useState('')
  const surfaceDirection: 'forward' | 'back' = 'forward'
  const fileInsertHandler = useRef<BoardFileInsertHandler | null>(null)
  const explorerTriggerRef = useRef<HTMLButtonElement | null>(null)
  const chatTriggerRef = useRef<HTMLButtonElement | null>(null)
  const dashboardNavRef = useRef<HTMLElement | null>(null)
  const fileNavRef = useRef<HTMLElement | null>(null)

  const refreshFiles = useCallback(async () => {
    setFilesLoading(true)
    setFilesError('')
    try {
      const response = await fetch('/api/files')
      const data = (await response.json().catch(() => ({}))) as { files?: ProjectFile[]; error?: string }
      if (!response.ok || !Array.isArray(data.files)) throw new Error(data.error || 'Unable to load project files.')
      setFiles(data.files)
    } catch (cause) {
      setFilesError(cause instanceof Error ? cause.message : 'Unable to load project files.')
    } finally {
      setFilesLoading(false)
    }
  }, [])

  const refreshBoards = useCallback(async () => {
    setBoardsLoading(true)
    setBoardsError('')
    try {
      const response = await fetch('/api/boards')
      if (!response.ok) throw new Error('Unable to load saved boards.')
      setBoards((await response.json()) as SavedBoard[])
    } catch (cause) {
      setBoardsError(cause instanceof Error ? cause.message : 'Unable to load saved boards.')
    } finally {
      setBoardsLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshFiles()
    void refreshBoards()
  }, [refreshFiles, refreshBoards])

  const showNotice = useCallback((message: string) => {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 2600)
  }, [])

  const registerFileInsertHandler = useCallback((handler: BoardFileInsertHandler | null) => {
    fileInsertHandler.current = handler
  }, [])

  const addFileToBoard = useCallback((path: string) => {
    if (!fileInsertHandler.current) {
      showNotice('Open a board before adding files to the canvas.')
      return
    }
    fileInsertHandler.current(path)
    setExplorerOpen(false)
    showNotice('Adding ' + (path.split('/').at(-1) ?? 'file') + ' to the board')
  }, [showNotice])

  const uploadFiles = useCallback(async (incoming: FileList | File[], directory: string) => {
    const uploaded: string[] = []
    const failed: string[] = []
    for (const file of Array.from(incoming)) {
      const safeName = file.name.trim().replace(/[\\/]/g, '_').replace(/^\.+$/, 'file').slice(0, 180) || 'upload'
      const extension = safeName.includes('.') ? safeName.slice(safeName.lastIndexOf('.')) : ''
      const base = extension ? safeName.slice(0, -extension.length) : safeName
      let candidate = safeName
      let suffix = 2
      while (files.some((entry) => entry.path === (directory ? directory + '/' : '') + candidate) || uploaded.includes(candidate)) {
        candidate = base + ' (' + suffix + ')' + extension
        suffix += 1
      }
      const path = directory ? directory + '/' + candidate : candidate
      try {
        const response = await fetch('/api/files/content?path=' + encodeURIComponent(path), {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        })
        if (!response.ok) throw new Error('Upload failed')
        uploaded.push(candidate)
      } catch {
        failed.push(file.name)
      }
    }
    await refreshFiles()
    if (failed.length) showNotice('Could not upload: ' + failed.join(', '))
    else if (uploaded.length) showNotice(uploaded.length + ' file' + (uploaded.length === 1 ? '' : 's') + ' added to the project')
  }, [files, refreshFiles, showNotice])

  const createFile = useCallback(async () => {
    const name = window.prompt('New file name', 'notes.md')
    if (!name) return
    if (name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
      showNotice('Use a file name without folder separators.')
      return
    }
    const path = activeDirectory ? activeDirectory + '/' + name : name
    if (files.some((file) => file.path === path)) {
      showNotice('That file already exists.')
      return
    }
    try {
      const response = await fetch('/api/files/content?path=' + encodeURIComponent(path), {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: '',
      })
      if (!response.ok) throw new Error('Unable to create the file.')
      await refreshFiles()
      setSelectedFile(path)
      setExplorerOpen(true)
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'Unable to create the file.')
    }
  }, [activeDirectory, files, refreshFiles, showNotice])

  const createFolder = useCallback(async () => {
    const name = window.prompt('New folder name')
    if (!name) return
    if (name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
      showNotice('Use a folder name without folder separators.')
      return
    }
    const path = activeDirectory ? activeDirectory + '/' + name : name
    try {
      const response = await fetch('/api/files/folder?path=' + encodeURIComponent(path), { method: 'POST' })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'Unable to create the folder.')
      await refreshFiles()
      setActiveDirectory(path)
      setExplorerOpen(true)
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'Unable to create the folder.')
    }
  }, [activeDirectory, refreshFiles, showNotice])

  const deleteFile = useCallback(async (path: string) => {
    if (!window.confirm('Delete "' + path + '" from this project?')) return
    try {
      const response = await fetch('/api/files?path=' + encodeURIComponent(path), { method: 'DELETE' })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'Unable to delete this item.')
      if (selectedFile === path || selectedFile?.startsWith(path + '/')) setSelectedFile(null)
      if (activeDirectory === path || activeDirectory.startsWith(path + '/')) setActiveDirectory('')
      await refreshFiles()
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'Unable to delete this item.')
    }
  }, [activeDirectory, refreshFiles, selectedFile, showNotice])

  const renameBoard = useCallback(async (id: string, currentName: string) => {
    const name = window.prompt('Rename board', currentName)
    if (name === null) return
    const trimmed = name.trim()
    if (!trimmed) { showNotice('Board name cannot be empty.'); return }
    try {
      const response = await fetch('/api/boards/' + encodeURIComponent(id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: trimmed }) })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'Unable to rename board.')
      await refreshBoards()
      showNotice('Board renamed')
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'Unable to rename board.')
    }
  }, [refreshBoards, showNotice])

  const deleteBoard = useCallback(async (id: string, name: string) => {
    if (!window.confirm('Delete "' + name + '"? This removes the board for everyone.')) return
    try {
      const response = await fetch('/api/boards/' + encodeURIComponent(id), { method: 'DELETE' })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok && response.status !== 204) throw new Error(data.error || 'Unable to delete board.')
      showNotice('Board deleted')
      if (getRoomId() === id) { returnToBoards(); return }
      await refreshBoards()
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'Unable to delete board.')
    }
  }, [refreshBoards, showNotice])

  const copyBoardLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      showNotice('Board link copied')
    } catch {
      showNotice('Clipboard access is unavailable in this browser.')
    }
  }, [showNotice])

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
    } finally {
      onLogout()
    }
  }, [onLogout])

  const createBoard = useCallback(() => openBoard(uniqueId()), [])
  const openFile = useCallback((path: string) => {
    setSelectedFile(path)
    setActiveDirectory(fileParent(path))
    if (window.matchMedia('(max-width: 1180px)').matches) setExplorerOpen(false)
  }, [])

  useEffect(() => {
    const isTextEntry = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    }

    const handleWorkspaceKeyDown = (event: KeyboardEvent) => {
      const chatDrawerLayout = window.matchMedia('(max-width: 1180px)').matches
      const fileDrawerLayout = window.matchMedia('(max-width: 960px)').matches

      if (event.key === 'Escape' && chatDrawerLayout) {
        if (dockOpen) {
          event.preventDefault()
          setDockOpen(false)
          window.requestAnimationFrame(() => chatTriggerRef.current?.focus())
          return
        }
        if (explorerOpen && fileDrawerLayout) {
          event.preventDefault()
          setExplorerOpen(false)
          window.requestAnimationFrame(() => explorerTriggerRef.current?.focus())
          return
        }
      }

      if (event.defaultPrevented || isTextEntry(event.target)) return
      if (!(event.metaKey || event.ctrlKey) || !event.altKey || event.shiftKey || event.getModifierState('AltGraph')) return

      switch (event.key.toLowerCase()) {
        case 'n':
          event.preventDefault()
          createBoard()
          break
        case 'f':
          event.preventDefault()
          setDockOpen(false)
          setExplorerOpen(true)
          break
        case 'c':
          event.preventDefault()
          setExplorerOpen(false)
          setDockOpen((current) => !current)
          break
      }
    }

    window.addEventListener('keydown', handleWorkspaceKeyDown)
    return () => window.removeEventListener('keydown', handleWorkspaceKeyDown)
  }, [createBoard, dockOpen, explorerOpen])

  const openFirstBoard = useCallback(() => {
    if (boards[0]) openBoard(boards[0].id)
    else createBoard()
  }, [boards, createBoard])

  const openFirstFile = useCallback(() => {
    const first = [...files]
      .filter((file) => !file.isDirectory)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0]
    if (first) openFile(first.path)
    else setExplorerOpen(true)
  }, [files, openFile])

  return (
    <>
      <a className="workspace-skip-link" href="#workspace-content">Skip to workspace content</a>
      <div className={'workspace-shell ' + (roomId ? 'is-board-view' : selectedFile ? 'is-file-view' : 'is-dashboard') + (dockOpen ? ' is-dock-open' : ' is-dock-closed')}>
        {explorerOpen && <button className="workspace-backdrop" type="button" aria-label="Close file browser" onClick={() => setExplorerOpen(false)} />}
        <aside id="workspace-sidebar" className={'workspace-sidebar' + (explorerOpen ? ' is-open' : '')} aria-label="Workspace navigation and project files">
          <div className="sidebar-brand"><VellumBrand /></div>
          <nav className="sidebar-navigation" aria-label="Main navigation">
            <button type="button" className="sidebar-nav-item" onClick={returnToBoards}><Icon name="dashboard" />Dashboard</button>
            <button type="button" className="sidebar-nav-item" onClick={openFirstBoard}><Icon name="draw" />Canvas</button>
            <button type="button" className="sidebar-nav-item" onClick={openFirstFile}><Icon name="code" />File editor</button>
          </nav>
          <div className="sidebar-board-section">
            <div className="sidebar-section-heading">
              <span>BOARDS</span>
              <button type="button" aria-label="Create a board" title="Create a board" onClick={createBoard}><Icon name="add" /></button>
            </div>
            {boardsLoading && boards.length === 0 ? (
              <p className="sidebar-list-state">Loading boards…</p>
            ) : boardsError ? (
              <button type="button" className="sidebar-list-state sidebar-list-retry" onClick={() => void refreshBoards()}>Retry loading boards</button>
            ) : boards.length === 0 ? (
              <p className="sidebar-list-state">Your boards will appear here.</p>
            ) : (
              <div className="sidebar-board-list">
                {boards.slice(0, 40).map((board) => (
                  <button key={board.id} type="button" className={'sidebar-board-item' + (roomId === board.id ? ' is-current' : '')} onClick={() => openBoard(board.id)} title={board.name}>
                    <span className="sidebar-board-dot" aria-hidden="true" /><span>{board.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {filesLoading && files.length === 0 ? (
            <div className="explorer-loading">Loading files…</div>
          ) : filesError ? (
            <div className="explorer-load-error"><p>{filesError}</p><button type="button" onClick={() => void refreshFiles()}>Retry</button></div>
          ) : (
            <FileExplorer
              files={files}
              selectedPath={selectedFile}
              activeDirectory={activeDirectory}
              onSelect={openFile}
              onDirectoryChange={setActiveDirectory}
              onUpload={(incoming, directory) => void uploadFiles(incoming, directory)}
              onCreateFile={() => void createFile()}
              onCreateFolder={() => void createFolder()}
              onDelete={(path) => void deleteFile(path)}
              onAddToBoard={roomId ? addFileToBoard : undefined}
            />
          )}
          <div className="sidebar-user">
            <span className="user-avatar" aria-hidden="true">{user.username.slice(0, 1).toUpperCase()}</span>
            <span className="sidebar-username">{user.username}</span>
            <button type="button" onClick={() => void handleLogout()}>Sign out</button>
          </div>
        </aside>

        <div className="workspace-main">
          {!roomId && !selectedFile && (
            <header className="workspace-topbar dashboard-topbar">
              <div className="dashboard-topbar-brand"><VellumBrand /></div>
              <nav className="dashboard-topbar-nav" aria-label="Primary" ref={dashboardNavRef}>
                <button type="button" className="is-active" aria-current="page" onClick={returnToBoards}>Dashboard</button>
                <button type="button" onClick={openFirstBoard}>Canvas</button>
                <button type="button" onClick={openFirstFile}>File Editor</button>
                <NavIndicator containerRef={dashboardNavRef} />
              </nav>
              <div className="dashboard-topbar-actions">
                <label className="dashboard-search">
                  <Icon name="search" />
                  <input type="search" placeholder="Search boards, files, or notes…" value={dashboardSearch} onChange={(event) => setDashboardSearch(event.target.value)} />
                </label>
                <button className="workspace-primary-button" type="button" onClick={createBoard}><Icon name="add" />New Board</button>
                <button className="workspace-quiet-button dashboard-chat-button" type="button" aria-pressed={dockOpen} onClick={() => setDockOpen((value) => !value)}><Icon name="forum" /><span>Chat</span></button>
                <button className="dashboard-account-button" type="button" title={'Sign out ' + user.username} onClick={() => void handleLogout()}>
                  <span className="studio-avatar is-current">{user.username.slice(0, 1).toUpperCase()}</span>
                  <span className="dashboard-account-copy"><strong>{user.username}</strong><small>Workspace</small></span>
                </button>
              </div>
            </header>
          )}

          {selectedFile && !roomId && (
            <header className="workspace-topbar file-topbar">
              <button type="button" className="file-topbar-brand" onClick={returnToBoards} aria-label="Back to dashboard"><VellumBrand compact /></button>
              <nav className="file-topbar-nav" aria-label="Primary" ref={fileNavRef}>
                <button type="button" onClick={returnToBoards}>Dashboard</button>
                <button type="button" onClick={openFirstBoard}>Canvas</button>
                <button type="button" className="is-active" aria-current="page">File Editor</button>
                <NavIndicator containerRef={fileNavRef} />
              </nav>
              <div className="file-topbar-path"><span>Workspace</span><span aria-hidden="true">/</span><strong>{selectedFile}</strong></div>
              <div className="file-topbar-actions">
                <button className="workspace-quiet-button" type="button" aria-expanded={explorerOpen} onClick={() => setExplorerOpen((value) => !value)}>
                  <Icon name="dock_to_right" />Files
                </button>
                <button className="workspace-quiet-button file-chat-button" type="button" aria-pressed={dockOpen} onClick={() => setDockOpen((value) => !value)}><Icon name="forum" />Chat</button>
                <span className="studio-avatar is-current">{user.username.slice(0, 1).toUpperCase()}</span>
              </div>
            </header>
          )}

          <main id="workspace-content" tabIndex={-1} className="workspace-content">
            <div key={roomId ? `board:${roomId}` : selectedFile ? `file:${selectedFile}` : 'dashboard'} className={'workspace-surface' + (!roomId ? ' workspace-surface--' + surfaceDirection : '')}>
              {roomId ? (
                <BoardEditor
                  roomId={roomId}
                  username={user.username}
                  boards={boards}
                  files={files}
                  filesLoading={filesLoading}
                  filesError={filesError}
                  activeDirectory={activeDirectory}
                  onDirectoryChange={setActiveDirectory}
                  onOpenBoard={openBoard}
                  onRenameBoard={(id, name) => void renameBoard(id, name)}
                  onDeleteBoard={(id, name) => void deleteBoard(id, name)}
                  onOpenFile={openFile}
                  onUploadFiles={(incoming, directory) => void uploadFiles(incoming, directory)}
                  onCreateFile={() => void createFile()}
                  onCreateFolder={() => void createFolder()}
                  onDeleteFile={deleteFile}
                  onAddFileToBoard={addFileToBoard}
                  chatOpen={dockOpen}
                  onToggleChat={() => setDockOpen((value) => !value)}
                  onCopyLink={copyBoardLink}
                  onInsertFileReady={registerFileInsertHandler}
                />
              ) : selectedFile ? (
                <FileEditor key={selectedFile} path={selectedFile} onSaved={() => { void refreshFiles(); showNotice('File saved') }} />
              ) : (
                <BoardOverview
                  boards={boards}
                  files={files}
                  loading={boardsLoading}
                  error={boardsError}
                  search={dashboardSearch}
                  onSearchChange={setDashboardSearch}
                  onRefresh={() => void refreshBoards()}
                  onOpen={openBoard}
                  onCreate={createBoard}
                  onOpenFile={openFile}
                  onOpenCanvas={openFirstBoard}
                  onOpenFiles={openFirstFile}
                  onImportFiles={(incoming) => void uploadFiles(incoming, '')}
                />
              )}
            </div>
          </main>
        </div>

        {dockOpen && <button className="workspace-dock-backdrop" type="button" aria-label="Close chat" onClick={() => setDockOpen(false)} />}
        {dockOpen && <WorkspaceDock roomId={roomId ?? 'workspace'} username={user.username} onClose={() => setDockOpen(false)} />}
        {notice && <div className="workspace-toast" role="status">{notice}</div>}
      </div>
    </>
  )
}

export default function WorkspaceApp() {
  return <AuthGate />
}
