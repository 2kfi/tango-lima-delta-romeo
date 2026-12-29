import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { useSync } from '@tldraw/sync'
import { Tldraw, createShapeId, startEditingShapeWithRichText, toRichText, uniqueId, useColorMode, useEditor, useValue, DefaultColorStyle, DefaultDashStyle, DefaultFillStyle, DefaultFontStyle, DefaultSizeStyle, GeoShapeGeoStyle, type Editor, type TLAssetStore } from 'tldraw'
import CodeMirror from '@uiw/react-codemirror'
import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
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
  const dotColor = isDarkMode ? 'rgba(255, 255, 255, 0.34)' : 'rgba(66, 72, 67, 0.2)'
  const minorLine = isDarkMode ? 'rgba(255, 255, 255, 0.13)' : '#E3E2DF'
  const majorLine = isDarkMode ? 'rgba(255, 255, 255, 0.2)' : 'rgba(194, 200, 193, 0.72)'

  const backgroundImage = mode === 'dots'
    ? `radial-gradient(circle, ${dotColor} 1px, transparent 1.2px)`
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
    <span className={'vellum-mark' + (large ? ' is-large' : '')} aria-hidden="true">
      <svg viewBox="0 0 32 32" focusable="false">
        <path d="M7 4.5h12l6 6v17H7z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M19 4.5v6h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="m10.5 22.5 9.2-9.2 3.1 3.1-9.2 9.2-4.1 1z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <circle cx="20.6" cy="10.1" r="2.1" fill="#D95D39" />
      </svg>
    </span>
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
          <input id="auth-username" autoComplete="username" minLength={3} maxLength={32} pattern="[a-zA-Z0-9_.-]{3,32}" required value={username} onChange={(event) => setUsername(event.target.value)} />
          <label htmlFor="auth-password">Password</label>
          <input id="auth-password" type="password" autoComplete={isSetup || isRegister ? 'new-password' : 'current-password'} minLength={isSetup || isRegister ? 12 : 1} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
          {(isSetup || isRegister) && <p className="field-hint">Use 12–128 characters. Usernames may contain letters, numbers, dots, underscores, and hyphens.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="workspace-primary-button auth-submit" type="submit" disabled={busy || (isSetup && status.setupTokenConfigured === false)}>
            {busy ? 'Please wait…' : isSetup ? 'Create administrator' : isRegister ? 'Create account' : 'Sign in to workspace'}
            {!busy && !isSetup && !isRegister && <span aria-hidden="true" className="material-symbols-outlined">arrow_forward</span>}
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
                {file.isDirectory ? (isExpanded ? '▾' : '▸') : fileExtension(file.path) === 'md' ? 'M' : '·'}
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
                ＋
              </button>
            )}
            <button
              className="explorer-delete"
              type="button"
              aria-label={'Delete ' + file.name}
              title={'Delete ' + file.name}
              onClick={() => onDelete(file.path)}
            >
              ×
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
          <button type="button" title="New file" aria-label="New file" onClick={onCreateFile}>＋</button>
          <button type="button" title="New folder" aria-label="New folder" onClick={onCreateFolder}>▱</button>
          <button type="button" title="Upload files" aria-label="Upload files" onClick={() => inputRef.current?.click()}>↑</button>
          <input ref={inputRef} type="file" multiple hidden onChange={handleUploadChange} />
        </div>
      </div>
      <label className="explorer-filter">
        <span className="material-symbols-outlined" aria-hidden="true">search</span>
        <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter files…" aria-label="Filter project files" />
      </label>
      <div className="explorer-section-label">
        <span>EXPLORER</span>
        <span>{files.filter((file) => !file.isDirectory).length} files</span>
      </div>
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
            <div className="dashboard-stat-card"><strong>{boards.length}</strong><span>Active boards</span></div>
            <div className="dashboard-stat-card"><strong>{recentFiles.length}</strong><span>Project files</span></div>
          </div>
        </section>
        <section className="dashboard-sidebar-section">
          <p className="dashboard-section-label">COLLECTIONS</p>
          <button className="dashboard-collection is-active" type="button" onClick={onRefresh}>
            <span className="material-symbols-outlined" aria-hidden="true">folder_open</span><span>All boards</span><small>{boards.length}</small>
          </button>
        </section>
        <section className="dashboard-sidebar-section dashboard-recent-files">
          <div className="dashboard-sidebar-heading"><p className="dashboard-section-label">RECENT FILES</p><button type="button" onClick={onOpenFiles}>Open editor</button></div>
          {recentFiles.length === 0 ? <p className="dashboard-muted">Project files will appear here.</p> : recentFiles.slice(0, 6).map((file) => (
            <button className="dashboard-recent-file" key={file.path} type="button" onClick={() => onOpenFile(file.path)} title={file.path}>
              <span className="material-symbols-outlined" aria-hidden="true">{fileExtension(file.path) === 'md' ? 'description' : fileExtension(file.path) === 'pdf' ? 'picture_as_pdf' : 'code'}</span>
              <span>{file.name}</span><small>{fileExtension(file.path).toUpperCase() || 'FILE'}</small>
            </button>
          ))}
        </section>
        <div className="dashboard-sidebar-user"><span className="dashboard-user-avatar">V</span><span><strong>Private workspace</strong><small>Self-hosted</small></span></div>
      </aside>
      <div className="dashboard-main">
        <header className="dashboard-page-heading">
          <div><p className="eyebrow">WORKSPACE BOARDS</p><h1>Workspace boards</h1><p className="overview-description">Jump back into a collaborative canvas or open a linked project file.</p></div>
          <div className="dashboard-heading-actions">
            <button className="workspace-quiet-button" type="button" onClick={() => importRef.current?.click()}><span className="material-symbols-outlined" aria-hidden="true">upload_file</span>Import file</button>
            <button className="workspace-primary-button" type="button" onClick={onCreate}><span className="material-symbols-outlined" aria-hidden="true">add</span>New board</button>
            <input ref={importRef} type="file" multiple hidden onChange={handleImport} />
          </div>
        </header>
        {loading && <p className="workspace-message">Loading boards…</p>}
        {!loading && error && <p className="workspace-message workspace-error" role="alert">{error}</p>}
        {!loading && !error && (
          <div className="dashboard-board-grid">
            {visibleBoards.map((board) => (
              <button className="dashboard-board-card" key={board.id} type="button" onClick={() => onOpen(board.id)}>
                <span className="dashboard-board-preview" aria-hidden="true"><span className="dashboard-preview-frame" /><span className="dashboard-preview-note" /><span className="dashboard-preview-stroke" /></span>
                <span className="dashboard-board-details">
                  <span className="dashboard-board-title">{board.name}</span>
                  <span className="dashboard-board-meta">Edited {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(board.updatedAt))}</span>
                  <span className="dashboard-board-open">Open board <span aria-hidden="true">→</span></span>
                </span>
              </button>
            ))}
            <button className="dashboard-create-card" type="button" onClick={onCreate}>
              <span className="dashboard-create-icon material-symbols-outlined" aria-hidden="true">add</span><strong>Create a blank board</strong><span>Start with a dotted paper canvas.</span>
            </button>
            {visibleBoards.length === 0 && visibleFiles.length === 0 && <div className="dashboard-empty"><h2>No matches</h2><p>Try another search, or create a new board.</p><button className="workspace-quiet-button" type="button" onClick={() => onSearchChange('')}>Clear search</button></div>}
          </div>
        )}
        {visibleFiles.length > 0 && (
          <section className="dashboard-file-section">
            <div className="dashboard-section-heading"><h2>Recent project files</h2><button className="workspace-quiet-button" type="button" onClick={onOpenFiles}>Open file editor</button></div>
            <div className="dashboard-file-list">{visibleFiles.slice(0, 4).map((file) => (
              <button className="dashboard-file-row" type="button" key={file.path} onClick={() => onOpenFile(file.path)}>
                <span className="material-symbols-outlined" aria-hidden="true">{fileExtension(file.path) === 'md' ? 'description' : fileExtension(file.path) === 'pdf' ? 'picture_as_pdf' : 'code'}</span>
                <strong>{file.name}</strong><small>{file.path}</small><span>Open →</span>
              </button>
            ))}</div>
          </section>
        )}
      </div>
      <nav className="mobile-dashboard-nav" aria-label="Workspace views">
        <button className="is-active" type="button" aria-current="page"><span className="material-symbols-outlined" aria-hidden="true">dashboard</span>Boards</button>
        <button type="button" onClick={onOpenCanvas}><span className="material-symbols-outlined" aria-hidden="true">draw</span>Canvas</button>
        <button type="button" onClick={onOpenFiles}><span className="material-symbols-outlined" aria-hidden="true">code</span>Files</button>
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
          <span className="file-title-icon" aria-hidden="true">{isMarkdown ? 'M' : '·'}</span>
          <div>
            <h1>{path.split('/').at(-1)}</h1>
            <p>{path} · {languageDescription?.name ?? 'Plain text'}{isDirty ? ' · Unsaved changes' : ' · Saved'}</p>
          </div>
        </div>
        <div className="file-editor-actions">
          {isMarkdown && (
            <div className="file-mode-switch" role="group" aria-label="Markdown view">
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
        <span>{languageDescription?.name ?? 'Plain text'}</span>
        <span>{content.split('\n').length} lines · {formatFileSize(new Blob([content]).size)}</span>
        <span>Ctrl/⌘ S to save</span>
      </footer>
    </section>
  )
}

type WorkshopTemplateId = 'brainstorm' | 'retrospective' | 'sprint'

const INK_PALETTE = [
  { value: 'black', label: 'Black' },
  { value: 'grey', label: 'Grey' },
  { value: 'light-violet', label: 'Light violet' },
  { value: 'violet', label: 'Violet' },
  { value: 'blue', label: 'Blue' },
  { value: 'light-blue', label: 'Light blue' },
  { value: 'yellow', label: 'Yellow' },
  { value: 'orange', label: 'Orange' },
  { value: 'green', label: 'Green' },
  { value: 'light-green', label: 'Light green' },
  { value: 'light-red', label: 'Light red' },
  { value: 'red', label: 'Red' },
] as const

const GEO_SHAPE_OPTIONS = [
  { value: 'rectangle', label: 'Rectangle', icon: 'rectangle' },
  { value: 'ellipse', label: 'Ellipse', icon: 'circle' },
  { value: 'triangle', label: 'Triangle', icon: 'change_history' },
  { value: 'diamond', label: 'Diamond', icon: 'diamond' },
  { value: 'pentagon', label: 'Pentagon', icon: 'pentagon' },
  { value: 'hexagon', label: 'Hexagon', icon: 'hexagon' },
  { value: 'octagon', label: 'Octagon', icon: 'octagon' },
  { value: 'star', label: 'Star', icon: 'star' },
  { value: 'rhombus', label: 'Rhombus', icon: 'rhombus' },
  { value: 'rhombus-2', label: 'Slanted rhombus', icon: 'rhombus' },
  { value: 'oval', label: 'Oval', icon: 'stadium' },
  { value: 'trapezoid', label: 'Trapezoid', icon: 'crop_16_9' },
  { value: 'arrow-up', label: 'Up arrow', icon: 'north' },
  { value: 'arrow-down', label: 'Down arrow', icon: 'south' },
  { value: 'arrow-left', label: 'Left arrow', icon: 'west' },
  { value: 'arrow-right', label: 'Right arrow', icon: 'east' },
  { value: 'cloud', label: 'Cloud', icon: 'cloud' },
  { value: 'heart', label: 'Heart', icon: 'favorite' },
  { value: 'x-box', label: 'X box', icon: 'close' },
  { value: 'check-box', label: 'Check box', icon: 'check_box' },
] as const

const WORKSHOP_TEMPLATES: Record<WorkshopTemplateId, {
  sections: Array<{ name: string; color: 'blue' | 'green' | 'orange'; prompts: Array<{ text: string; color: 'yellow' | 'blue' | 'green' | 'orange' }> }>
}> = {
  brainstorm: {
    sections: [
      { name: 'Ideas', color: 'blue', prompts: [{ text: 'What could we try?', color: 'yellow' }, { text: 'Think bigger. What if…', color: 'orange' }] },
      { name: 'Questions', color: 'green', prompts: [{ text: 'What do we need to learn?', color: 'blue' }, { text: 'What is still unclear?', color: 'yellow' }] },
      { name: 'Constraints', color: 'orange', prompts: [{ text: 'What should we keep in mind?', color: 'green' }, { text: 'What might get in the way?', color: 'orange' }] },
    ],
  },
  retrospective: {
    sections: [
      { name: 'Went well', color: 'green', prompts: [{ text: 'What should we keep doing?', color: 'green' }, { text: 'What are we proud of?', color: 'yellow' }] },
      { name: 'Could improve', color: 'orange', prompts: [{ text: 'What felt harder than it needed to?', color: 'orange' }, { text: 'What should change?', color: 'yellow' }] },
      { name: 'Actions', color: 'blue', prompts: [{ text: 'What will we try next?', color: 'blue' }, { text: 'Who will take the lead?', color: 'green' }] },
    ],
  },
  sprint: {
    sections: [
      { name: 'Goals', color: 'blue', prompts: [{ text: 'What does success look like?', color: 'blue' }, { text: 'What is the main outcome?', color: 'yellow' }] },
      { name: 'Tasks', color: 'green', prompts: [{ text: 'Break the work into small steps.', color: 'green' }, { text: 'Who is working on this?', color: 'yellow' }] },
      { name: 'Risks & questions', color: 'orange', prompts: [{ text: 'What could block us?', color: 'orange' }, { text: 'What do we need to decide?', color: 'yellow' }] },
    ],
  },
}

function StudioSelectionActions({ onChat }: { onChat: () => void }) {
  const editor = useEditor()
  const selectedIds = useValue('studio selection ids', () => editor.getSelectedShapeIds(), [editor])
  const allLocked = useValue('studio selection locked state', () => {
    const shapes = editor.getSelectedShapes()
    return shapes.length > 0 && shapes.every((shape) => shape.isLocked)
  }, [editor])
  const [moreOpen, setMoreOpen] = useState(false)

  useEffect(() => {
    if (selectedIds.length === 0) setMoreOpen(false)
  }, [selectedIds.length])

  useEffect(() => {
    if (!moreOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [moreOpen])

  if (selectedIds.length === 0) return null

  const closeMore = () => setMoreOpen(false)

  return (
    <div className="studio-selection-actions" role="toolbar" aria-label="Selection actions">
      <button type="button" aria-label="Undo" title="Undo" onClick={() => editor.undo()}>
        <span className="material-symbols-outlined" aria-hidden="true">undo</span>
      </button>
      <button type="button" aria-label="Redo" title="Redo" onClick={() => editor.redo()}>
        <span className="material-symbols-outlined" aria-hidden="true">redo</span>
      </button>
      <span className="studio-selection-divider" />
      <button type="button" aria-label="Delete selected shapes" title="Delete" onClick={() => editor.deleteShapes(selectedIds)}>
        <span className="material-symbols-outlined" aria-hidden="true">delete</span>
      </button>
      <button type="button" aria-label="Duplicate selected shapes" title="Duplicate" onClick={() => editor.duplicateShapes(selectedIds, { x: 24, y: 24 })}>
        <span className="material-symbols-outlined" aria-hidden="true">content_copy</span>
      </button>
      <button type="button" aria-label="Open team chat" title="Discuss in team chat" onClick={onChat}>
        <span className="material-symbols-outlined" aria-hidden="true">chat_bubble_outline</span>
      </button>
      <div className="studio-selection-more-anchor">
        <button type="button" aria-label="More selection actions" title="More actions" aria-expanded={moreOpen} aria-controls="studio-selection-more-menu" onClick={() => setMoreOpen((value) => !value)}>
          <span className="material-symbols-outlined" aria-hidden="true">more_vert</span>
        </button>
        {moreOpen && (
          <div id="studio-selection-more-menu" className="studio-selection-more-menu" role="menu" aria-label="More selection actions">
            <button type="button" role="menuitem" onClick={() => { editor.bringToFront(selectedIds); closeMore() }}>
              <span className="material-symbols-outlined" aria-hidden="true">flip_to_front</span>Bring to front
            </button>
            <button type="button" role="menuitem" onClick={() => { editor.sendToBack(selectedIds); closeMore() }}>
              <span className="material-symbols-outlined" aria-hidden="true">flip_to_back</span>Send to back
            </button>
            <button type="button" role="menuitem" onClick={() => { editor.toggleLock(selectedIds); closeMore() }}>
              <span className="material-symbols-outlined" aria-hidden="true">{allLocked ? 'lock_open' : 'lock'}</span>{allLocked ? 'Unlock selection' : 'Lock selection'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function StudioZoomControls() {
  const editor = useEditor()
  const zoom = useValue('studio zoom level', () => editor.getCamera().z, [editor])
  return (
    <div className="studio-zoom-control" role="toolbar" aria-label="Canvas zoom">
      <button type="button" aria-label="Zoom out" onClick={() => editor.zoomOut()}><span className="material-symbols-outlined" aria-hidden="true">remove</span></button>
      <output>{Math.round(zoom * 100)}%</output>
      <button type="button" aria-label="Zoom in" onClick={() => editor.zoomIn()}><span className="material-symbols-outlined" aria-hidden="true">add</span></button>
      <span className="studio-control-divider" />
      <button type="button" aria-label="Fit board to view" onClick={() => editor.zoomToFit({ animation: { duration: 220 } })}><span className="material-symbols-outlined" aria-hidden="true">fit_screen</span></button>
    </div>
  )
}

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
  const store = useSync({
    uri: window.location.origin + '/connect/' + roomId,
    assets: multiplayerAssets,
  })
  const editorRef = useRef<Editor | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [timerOpen, setTimerOpen] = useState(false)
  const [moreToolsOpen, setMoreToolsOpen] = useState(false)
  const toolsMenuRef = useRef<HTMLDivElement | null>(null)
  const [timerMinutes, setTimerMinutes] = useState(5)
  const [timerRemaining, setTimerRemaining] = useState(5 * 60)
  const [timerRunning, setTimerRunning] = useState(false)
  const [licenseKey, setLicenseKey] = useState<string | null>(null)
  const [configFailed, setConfigFailed] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [dropError, setDropError] = useState('')
  const [backgroundMode, setBackgroundMode] = useState<CanvasBackgroundMode>(() => readCanvasBackground(roomId))
  const [filesPanelOpen, setFilesPanelOpen] = useState(() => window.innerWidth >= 1500 && window.innerWidth / Math.max(window.innerHeight, 1) > 1.72)
  const [inspectorOpen, setInspectorOpen] = useState(() => window.matchMedia('(min-width: 768px) and (min-height: 600px)').matches)
  const [boardMenuOpen, setBoardMenuOpen] = useState(false)
  const [activeTool, setActiveTool] = useState('select')
  const [inkMode, setInkMode] = useState<'pen' | 'marker' | 'laser'>('pen')
  const [inkColor, setInkColor] = useState('green')
  const [inkDash, setInkDash] = useState('solid')
  const [inkFill, setInkFill] = useState('none')
  const [inkOpacity, setInkOpacity] = useState(100)
  const [activeGeoShape, setActiveGeoShape] = useState('rectangle')
  const [inkSize, setInkSize] = useState('m')
  const [inkFont, setInkFont] = useState('draw')
  const [cursorsVisible, setCursorsVisible] = useState(true)
  const [studioMode, setStudioMode] = useState<'contribute' | 'create' | 'present'>('create')
  const pluginProps = useMemo(() => getPluginProps(), [])
  const editorComponents = useMemo(
    () => ({ ...(pluginProps.components ?? {}), Background: CanvasBackground, Grid: null }),
    [pluginProps]
  )
  const currentBoard = boards.find((board) => board.id === roomId)
  const boardTitle = currentBoard?.name ?? ('Board ' + roomId.slice(0, 6))

  const onMount = useCallback((editor: Editor) => {
    editorRef.current = editor
    mountPlugins(editor)
    editor.setStyleForNextShapes(DefaultColorStyle, 'green')
    editor.setStyleForNextShapes(DefaultFillStyle, 'none')
    editor.setStyleForNextShapes(GeoShapeGeoStyle, 'rectangle')
    editor.setStyleForNextShapes(DefaultFontStyle, 'draw')
    editor.setOpacityForNextShapes(1)
  }, [])

  const selectTool = useCallback((tool: string) => {
    setActiveTool(tool)
    editorRef.current?.setCurrentTool(tool)
  }, [])

  const applyStyle = useCallback((style: unknown, value: string) => {
    const editor = editorRef.current
    if (!editor) return
    editor.run(() => {
      editor.setStyleForSelectedShapes(style as never, value as never)
      editor.setStyleForNextShapes(style as never, value as never)
    })
  }, [])

  const chooseColor = useCallback((value: string) => {
    setInkColor(value)
    applyStyle(DefaultColorStyle, value)
  }, [applyStyle])

  const chooseDash = useCallback((value: string) => {
    setInkDash(value)
    applyStyle(DefaultDashStyle, value)
  }, [applyStyle])

  const chooseFill = useCallback((value: string) => {
    setInkFill(value)
    applyStyle(DefaultFillStyle, value)
  }, [applyStyle])

  const chooseOpacity = useCallback((value: number) => {
    const opacity = Math.min(100, Math.max(0, value))
    setInkOpacity(opacity)
    const editor = editorRef.current
    if (!editor) return
    editor.run(() => {
      editor.setOpacityForSelectedShapes(opacity / 100)
      editor.setOpacityForNextShapes(opacity / 100)
    })
  }, [])

  const chooseGeoShape = useCallback((value: string) => {
    setActiveGeoShape(value)
    applyStyle(GeoShapeGeoStyle, value)
    selectTool('geo')
  }, [applyStyle, selectTool])

  const chooseSize = useCallback((value: string) => {
    setInkSize(value)
    applyStyle(DefaultSizeStyle, value)
  }, [applyStyle])

  const chooseFont = useCallback((value: string) => {
    setInkFont(value)
    applyStyle(DefaultFontStyle, value)
  }, [applyStyle])

  const chooseInkMode = useCallback((mode: 'pen' | 'marker' | 'laser') => {
    setInkMode(mode)
    if (mode === 'laser') {
      selectTool('laser')
      return
    }
    selectTool('draw')
    chooseSize(mode === 'marker' ? 'l' : 'm')
    chooseDash('solid')
  }, [chooseDash, chooseSize, selectTool])

  useEffect(() => {
    if (!timerRunning) return
    const interval = window.setInterval(() => setTimerRemaining((current) => Math.max(0, current - 1)), 1000)
    return () => window.clearInterval(interval)
  }, [timerRunning])

  useEffect(() => {
    if (timerRemaining === 0) setTimerRunning(false)
  }, [timerRemaining])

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

  const getCanvasCenter = useCallback((editor: Editor) => {
    const bounds = stageRef.current?.getBoundingClientRect()
    const screenPoint = bounds
      ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    return editor.screenToPage(screenPoint)
  }, [])

  const addStickyNote = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    const point = getCanvasCenter(editor)
    const noteId = createShapeId()
    editor.createShape({
      id: noteId,
      type: 'note',
      x: point.x - 100,
      y: point.y - 90,
      props: {
        color: 'yellow',
        labelColor: 'black',
        richText: toRichText('Add your idea…'),
        size: 'm',
        font: 'draw',
        align: 'middle',
        verticalAlign: 'middle',
      },
    })
    editor.select(noteId)
    startEditingShapeWithRichText(editor, noteId)
  }, [getCanvasCenter])

  const addSectionFrame = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    const point = getCanvasCenter(editor)
    const frameId = createShapeId()
    editor.createShape({
      id: frameId,
      type: 'frame',
      x: point.x - 360,
      y: point.y - 220,
      props: { w: 720, h: 440, name: 'New section', color: 'green' },
    })
    editor.select(frameId)
  }, [getCanvasCenter])

  const addWorkshopTemplate = useCallback((templateId: WorkshopTemplateId) => {
    const editor = editorRef.current
    if (!editor) return
    const template = WORKSHOP_TEMPLATES[templateId]
    const point = getCanvasCenter(editor)
    const frameWidth = 284
    const frameHeight = 430
    const frameGap = 26
    const totalWidth = template.sections.length * frameWidth + (template.sections.length - 1) * frameGap
    const startX = point.x - totalWidth / 2
    const startY = point.y - frameHeight / 2
    template.sections.forEach((section, index) => {
      const frameId = createShapeId()
      editor.createShape({
        id: frameId,
        type: 'frame',
        x: startX + index * (frameWidth + frameGap),
        y: startY,
        props: { w: frameWidth, h: frameHeight, name: section.name, color: section.color },
      })
      section.prompts.forEach((prompt, promptIndex) => {
        editor.createShape({
          id: createShapeId(),
          type: 'note',
          parentId: frameId,
          x: 22,
          y: 68 + promptIndex * 152,
          props: {
            color: prompt.color,
            labelColor: 'black',
            richText: toRichText(prompt.text),
            size: 'm',
            font: 'draw',
            align: 'middle',
            verticalAlign: 'middle',
          },
        })
      })
    })
    setTemplatesOpen(false)
    editor.zoomToFit({ animation: { duration: 240 } })
  }, [getCanvasCenter])

  const setTimerPreset = useCallback((minutes: number) => {
    setTimerMinutes(minutes)
    setTimerRemaining(minutes * 60)
    setTimerRunning(false)
  }, [])

  const formattedTimer = String(Math.floor(timerRemaining / 60)).padStart(2, '0') + ':' + String(timerRemaining % 60).padStart(2, '0')

  useEffect(() => {
    if (!moreToolsOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreToolsOpen(false)
    }
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setMoreToolsOpen(false)
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    document.addEventListener('pointerdown', closeOnOutsidePress)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      document.removeEventListener('pointerdown', closeOnOutsidePress)
    }
  }, [moreToolsOpen])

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
        const response = await fetch('/api/files/download?path=' + encodeURIComponent(path))
        if (!response.ok) throw new Error('Unable to load the project file.')
        const blob = await response.blob()
        const fileName = path.split('/').at(-1) ?? 'project-file'
        const extension = fileExtension(path)
        if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp4', 'webm', 'mov'].includes(extension)) {
          const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' })
          await editor.putExternalContent({ type: 'files', files: [file], point: dropPoint })
        } else if (isTextFile(path)) {
          await editor.putExternalContent({ type: 'text', text: fileName + '\n\n' + await blob.text(), point: dropPoint })
        } else {
          await editor.putExternalContent({ type: 'text', text: 'Project file: ' + path, point: dropPoint })
        }
        setDropError('')
      } catch (cause) {
        setDropError(cause instanceof Error ? cause.message : 'Unable to add this file to the board.')
      }
    })()
  }, [])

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
      const response = await fetch('/api/files/download?path=' + encodeURIComponent(path))
      if (!response.ok) throw new Error('Unable to load the project file.')
      const blob = await response.blob()
      const fileName = path.split('/').at(-1) ?? 'project-file'
      const extension = fileExtension(path)
      if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp4', 'webm', 'mov'].includes(extension)) {
        const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' })
        await editor.putExternalContent({ type: 'files', files: [file], point })
      } else if (isTextFile(path)) {
        await editor.putExternalContent({ type: 'text', text: fileName + '\n\n' + await blob.text(), point })
      } else {
        await editor.putExternalContent({ type: 'text', text: 'Project file: ' + path, point })
      }
      setDropError('')
    } catch (cause) {
      setDropError(cause instanceof Error ? cause.message : 'Unable to add this file to the board.')
    }
  }, [])

  useEffect(() => {
    onInsertFileReady((path) => { void addProjectFileToCanvas(path) })
    return () => onInsertFileReady(null)
  }, [addProjectFileToCanvas, onInsertFileReady])

  if (licenseKey === null) return <div className="canvas-loading">Starting your board…</div>
  if (configFailed && import.meta.env.PROD) {
    return <div className="canvas-state"><h2>Server configuration unavailable</h2><p>Check that the Node server is running, then reload this page.</p></div>
  }
  const keylessDevelopmentMode = !licenseKey && isTldrawDevelopmentContext(window.location.protocol, window.location.hostname)
  if (!licenseKey && import.meta.env.PROD && !keylessDevelopmentMode) {
    return <div className="canvas-state"><h2>tldraw license key required</h2><p>Production use over HTTPS on this hostname requires a valid tldraw license key. Add TLDRAW_LICENSE_KEY to your server environment and restart the container.</p><a href="https://tldraw.dev/community/license" target="_blank" rel="noreferrer">Read the official tldraw license information</a></div>
  }

  return (
    <div
      ref={stageRef}
      className={'canvas-stage studio-canvas' + (dropActive ? ' is-file-drop-active' : '') + (filesPanelOpen ? ' has-files-panel' : '') + (inspectorOpen ? ' has-inspector' : '') + (!cursorsVisible ? ' hide-cursors' : '')}
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).some((type) => type === FILE_DRAG_TYPE || type === 'Files')) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setDropActive(true)
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false)
      }}
      onDrop={handleCanvasDrop}
    >
      <CanvasBackgroundContext.Provider value={backgroundMode}>
        <Tldraw {...pluginProps} components={editorComponents} store={store} onMount={onMount} licenseKey={licenseKey || undefined} hideUi>
          <StudioZoomControls />
          <StudioSelectionActions onChat={onToggleChat} />
        </Tldraw>
      </CanvasBackgroundContext.Provider>
      {keylessDevelopmentMode && <div className="canvas-license-note" role="status">Local preview · production deployments require a valid tldraw license key.</div>}
      {dropActive && <div className="canvas-drop-overlay" aria-hidden="true"><span>Drop into board</span></div>}
      {dropError && <div className="workspace-toast" role="status">{dropError}</div>}

      <header className="studio-canvas-header">
        <div className="studio-header-pill studio-header-left">
          <div className="studio-board-switcher">
            <button type="button" className="studio-board-trigger" aria-expanded={boardMenuOpen} onClick={() => setBoardMenuOpen((value) => !value)}>
              <VellumMark /><span>{boardTitle}</span>
              <span className="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
            {boardMenuOpen && (
              <div className="studio-board-menu">
                <p className="dashboard-section-label">BOARDS</p>
                {boards.map((board) => (
                  <button key={board.id} type="button" className={board.id === roomId ? 'is-current' : ''} onClick={() => { setBoardMenuOpen(false); onOpenBoard(board.id) }}>
                    <span className="sidebar-board-dot" aria-hidden="true" />{board.name}
                  </button>
                ))}
                <button type="button" className="studio-board-new" onClick={() => { setBoardMenuOpen(false); onOpenBoard(uniqueId()) }}>
                  <span className="material-symbols-outlined" aria-hidden="true">add</span>New board
                </button>
              </div>
            )}
          </div>
          <span className="studio-header-separator" />
          <button type="button" className={'studio-header-action' + (filesPanelOpen ? ' is-selected' : '')} aria-pressed={filesPanelOpen} onClick={() => setFilesPanelOpen((value) => !value)}>
            <span className="material-symbols-outlined" aria-hidden="true">folder_open</span><span>Files</span>
          </button>
          <span className="studio-header-separator" />
          <button type="button" className="studio-icon-button" title="Undo · Ctrl/⌘ Z" aria-label="Undo" onClick={() => editorRef.current?.undo()}><span className="material-symbols-outlined" aria-hidden="true">undo</span></button>
          <button type="button" className="studio-icon-button" title="Redo · Ctrl/⌘ Shift Z" aria-label="Redo" onClick={() => editorRef.current?.redo()}><span className="material-symbols-outlined" aria-hidden="true">redo</span></button>
          <span className="studio-header-separator" />
          <div className="studio-background-switch" role="group" aria-label="Canvas background">
            <button type="button" aria-label="Blank canvas" aria-pressed={backgroundMode === 'plain'} onClick={() => setBackgroundMode('plain')}><span className="material-symbols-outlined" aria-hidden="true">check_box_outline_blank</span></button>
            <button type="button" aria-label="Dotted canvas" aria-pressed={backgroundMode === 'dots'} onClick={() => setBackgroundMode('dots')}><span className="material-symbols-outlined" aria-hidden="true">grain</span></button>
            <button type="button" aria-label="Grid canvas" aria-pressed={backgroundMode === 'grid'} onClick={() => setBackgroundMode('grid')}><span className="material-symbols-outlined" aria-hidden="true">grid_on</span></button>
          </div>
        </div>

        <nav className="studio-header-pill studio-mode-switch" aria-label="Canvas mode">
          <button type="button" className={studioMode === 'contribute' ? 'is-active' : ''} aria-pressed={studioMode === 'contribute'} onClick={() => { setStudioMode('contribute'); if (!chatOpen) onToggleChat() }}>
            <span className="material-symbols-outlined" aria-hidden="true">chat_bubble_outline</span>Contribute
          </button>
          <button type="button" className={studioMode === 'create' ? 'is-active' : ''} aria-pressed={studioMode === 'create'} onClick={() => { setStudioMode('create'); selectTool('select') }}>
            <span className="material-symbols-outlined" aria-hidden="true">edit</span>Create
          </button>
          <button type="button" className={studioMode === 'present' ? 'is-active' : ''} aria-pressed={studioMode === 'present'} onClick={() => { setStudioMode('present'); editorRef.current?.zoomToFit({ animation: { duration: 220 } }); selectTool('hand') }}>
            <span className="material-symbols-outlined" aria-hidden="true">play_arrow</span>Present
          </button>
        </nav>

        <div className="studio-header-pill studio-header-right">
          <div className="studio-presence" aria-label={'Signed in as ' + username}>
            <span className="studio-avatar is-current" title={username}>{username.slice(0, 1).toUpperCase()}</span>
          </div>
          <span className="studio-header-separator" />
          <button type="button" className={'studio-header-action' + (chatOpen ? ' is-selected' : '')} aria-label="Toggle team chat" aria-pressed={chatOpen} onClick={onToggleChat}>
            <span className="material-symbols-outlined" aria-hidden="true">forum</span><span>Chat</span>
          </button>
          <button type="button" id="share-btn" className="studio-share-button" onClick={onCopyLink}>
            <span className="material-symbols-outlined" aria-hidden="true">person_add</span><span>Share</span>
          </button>
        </div>
      </header>

      {filesPanelOpen && (
        <div className="studio-file-browser">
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
      )}

      <nav className="studio-tool-rail" aria-label="Canvas tools">
        <button type="button" className={activeTool === 'select' ? 'is-active' : ''} aria-label="Select tool" title="Select" onClick={() => selectTool('select')}><span className="material-symbols-outlined" aria-hidden="true">arrow_selector_tool</span></button>
        <button type="button" className={activeTool === 'hand' ? 'is-active' : ''} aria-label="Pan tool" title="Pan" onClick={() => selectTool('hand')}><span className="material-symbols-outlined" aria-hidden="true">pan_tool</span></button>
        <span className="studio-tool-divider" />
        <button type="button" className={activeTool === 'draw' ? 'is-active' : ''} aria-label="Draw tool" title="Draw" onClick={() => chooseInkMode('pen')}><span className="material-symbols-outlined" aria-hidden="true">draw</span></button>
        <button type="button" className={activeTool === 'geo' ? 'is-active' : ''} aria-label="Shapes tool" title="Shapes" onClick={() => { chooseGeoShape(activeGeoShape); setMoreToolsOpen(false) }}><span className="material-symbols-outlined" aria-hidden="true">category</span></button>
        <button type="button" className={activeTool === 'note' ? 'is-active' : ''} aria-label="Sticky note tool" title="Sticky note" onClick={() => { selectTool('note'); addStickyNote() }}><span className="material-symbols-outlined" aria-hidden="true">sticky_note_2</span></button>
        <button type="button" className={activeTool === 'text' ? 'is-active' : ''} aria-label="Text tool" title="Text" onClick={() => selectTool('text')}><span className="material-symbols-outlined" aria-hidden="true">title</span></button>
        <button type="button" className={activeTool === 'arrow' ? 'is-active' : ''} aria-label="Arrow tool" title="Arrow" onClick={() => selectTool('arrow')}><span className="material-symbols-outlined" aria-hidden="true">north_east</span></button>
        <button type="button" className={activeTool === 'frame' ? 'is-active' : ''} aria-label="Frame tool" title="Frame" onClick={() => selectTool('frame')}><span className="material-symbols-outlined" aria-hidden="true">crop_free</span></button>
        <button type="button" className={activeTool === 'asset' ? 'is-active' : ''} aria-label="Image tool" title="Insert image" onClick={() => selectTool('asset')}><span className="material-symbols-outlined" aria-hidden="true">image</span></button>
        <button type="button" className={activeTool === 'eraser' ? 'is-active' : ''} aria-label="Eraser tool" title="Eraser" onClick={() => selectTool('eraser')}><span className="material-symbols-outlined" aria-hidden="true">ink_eraser</span></button>
        <button type="button" className="studio-mobile-files-button" aria-label="Open project files" onClick={() => setFilesPanelOpen((value) => !value)}><span className="material-symbols-outlined" aria-hidden="true">folder_open</span></button>
        <button type="button" className="studio-mobile-style-button" aria-label="Toggle Pen and Style" aria-pressed={inspectorOpen} onClick={() => setInspectorOpen((value) => !value)}><span className="material-symbols-outlined" aria-hidden="true">tune</span></button>
        <div className="studio-tool-overflow-anchor" ref={toolsMenuRef}>
          <button
            type="button"
            className={'studio-tool-overflow-toggle' + (moreToolsOpen ? ' is-active' : '')}
            aria-label="More tools"
            aria-expanded={moreToolsOpen}
            aria-controls="studio-tool-overflow-menu"
            title="More tools"
            onClick={() => setMoreToolsOpen((value) => !value)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">expand_less</span>
          </button>
          {moreToolsOpen && (
            <div id="studio-tool-overflow-menu" className="studio-tool-overflow-menu" role="menu" aria-label="More canvas tools">
              <div className="studio-tool-menu-section">
                <p>DRAWING TOOLS</p>
                <div className="studio-extra-tool-list">
                  <button type="button" role="menuitem" onClick={() => { selectTool('line'); setMoreToolsOpen(false) }}>
                    <span className="material-symbols-outlined" aria-hidden="true">horizontal_rule</span>Line
                  </button>
                  <button type="button" role="menuitem" onClick={() => { selectTool('highlight'); setMoreToolsOpen(false) }}>
                    <span className="material-symbols-outlined" aria-hidden="true">ink_highlighter</span>Highlight
                  </button>
                  <button type="button" role="menuitem" onClick={() => { chooseInkMode('laser'); setMoreToolsOpen(false) }}>
                    <span className="material-symbols-outlined" aria-hidden="true">laser_pointer</span>Laser pointer
                  </button>
                </div>
              </div>
              <div className="studio-tool-menu-section">
                <p>SHAPES</p>
                <div className="studio-geo-tool-grid">
                  {GEO_SHAPE_OPTIONS.map((shape) => (
                    <button
                      key={shape.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={activeGeoShape === shape.value}
                      aria-label={shape.label + ' shape'}
                      title={shape.label}
                      className={activeGeoShape === shape.value ? 'is-selected' : ''}
                      onClick={() => { chooseGeoShape(shape.value); setMoreToolsOpen(false) }}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">{shape.icon}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </nav>

      {inspectorOpen && (
        <aside className="studio-style-panel" aria-label="Pen and style inspector">
          <div className="studio-panel-heading">
            <span>PEN &amp; STYLE</span>
            <button type="button" aria-label="Close style inspector" onClick={() => setInspectorOpen(false)}><span className="material-symbols-outlined" aria-hidden="true">close</span></button>
          </div>
          <div className="studio-segmented" role="group" aria-label="Ink mode">
            <button type="button" className={inkMode === 'pen' ? 'is-active' : ''} aria-pressed={inkMode === 'pen'} onClick={() => chooseInkMode('pen')}>Pen</button>
            <button type="button" className={inkMode === 'marker' ? 'is-active' : ''} aria-pressed={inkMode === 'marker'} onClick={() => chooseInkMode('marker')}>Marker</button>
            <button type="button" className={inkMode === 'laser' ? 'is-active' : ''} aria-pressed={inkMode === 'laser'} onClick={() => chooseInkMode('laser')}>Laser</button>
          </div>
          <div className="studio-color-swatches" role="group" aria-label="Ink color">
            {INK_PALETTE.map((color) => (
              <button
                key={color.value}
                type="button"
                className={'studio-color-swatch swatch-' + color.value + (inkColor === color.value ? ' is-selected' : '')}
                aria-label={color.label}
                title={color.label}
                aria-pressed={inkColor === color.value}
                onClick={() => chooseColor(color.value)}
              />
            ))}
          </div>
          <label className="studio-opacity-control">
            <span>Opacity</span>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={inkOpacity}
              aria-label="Shape opacity"
              onChange={(event) => chooseOpacity(Number(event.target.value))}
            />
            <output>{inkOpacity}%</output>
          </label>
          <div className="studio-style-control">
            <span>Fill</span>
            <div className="studio-segmented studio-fill-options" role="group" aria-label="Shape fill">
              {[
                { value: 'none', label: 'No fill', icon: 'fill_none' },
                { value: 'semi', label: 'Semi fill', icon: 'fill_semi' },
                { value: 'solid', label: 'Solid fill', icon: 'fill_solid' },
                { value: 'pattern', label: 'Pattern fill', icon: 'fill_pattern' },
              ].map((fill) => (
                <button key={fill.value} type="button" className={inkFill === fill.value ? 'is-active' : ''} aria-label={fill.label} aria-pressed={inkFill === fill.value} onClick={() => chooseFill(fill.value)}>
                  <span className={'studio-fill-icon is-' + fill.value} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
          <div className="studio-style-control">
            <span>Stroke</span>
            <div className="studio-segmented studio-stroke-options" role="group" aria-label="Stroke pattern">
              <button type="button" className={inkDash === 'solid' ? 'is-active' : ''} aria-label="Solid stroke" aria-pressed={inkDash === 'solid'} onClick={() => chooseDash('solid')}><span className="studio-stroke-preview is-solid" aria-hidden="true" /></button>
              <button type="button" className={inkDash === 'dashed' ? 'is-active' : ''} aria-label="Dashed stroke" aria-pressed={inkDash === 'dashed'} onClick={() => chooseDash('dashed')}><span className="studio-stroke-preview is-dashed" aria-hidden="true" /></button>
              <button type="button" className={inkDash === 'dotted' ? 'is-active' : ''} aria-label="Dotted stroke" aria-pressed={inkDash === 'dotted'} onClick={() => chooseDash('dotted')}><span className="studio-stroke-preview is-dotted" aria-hidden="true" /></button>
              <button type="button" className={inkDash === 'none' ? 'is-active' : ''} aria-label="No stroke" aria-pressed={inkDash === 'none'} onClick={() => chooseDash('none')}><span className="studio-stroke-preview is-none" aria-hidden="true" /></button>
            </div>
          </div>
          <div className="studio-style-control">
            <span>Hand / mono</span>
            <div className="studio-segmented" role="group" aria-label="Canvas type style">
              <button type="button" className={inkFont === 'draw' ? 'is-active' : ''} aria-pressed={inkFont === 'draw'} onClick={() => chooseFont('draw')}>Hand</button>
              <button type="button" className={inkFont === 'mono' ? 'is-active' : ''} aria-pressed={inkFont === 'mono'} onClick={() => chooseFont('mono')}>Doto</button>
            </div>
          </div>
          <div className="studio-style-control">
            <span>Size</span>
            <div className="studio-segmented studio-size-options" role="group" aria-label="Stroke size">
              {[{ value: 's', label: 'S' }, { value: 'm', label: 'M' }, { value: 'l', label: 'L' }, { value: 'xl', label: 'XL' }].map((item) =>
                <button key={item.value} type="button" className={inkSize === item.value ? 'is-active' : ''} aria-pressed={inkSize === item.value} onClick={() => chooseSize(item.value)}>{item.label}</button>
              )}
            </div>
          </div>
          <div className="studio-style-control studio-mobile-paper-control">
            <span>Canvas paper</span>
            <div className="studio-segmented studio-paper-options" role="group" aria-label="Canvas background">
              <button type="button" aria-label="Plain canvas" aria-pressed={backgroundMode === 'plain'} onClick={() => setBackgroundMode('plain')}>Plain</button>
              <button type="button" aria-label="Dotted canvas" aria-pressed={backgroundMode === 'dots'} onClick={() => setBackgroundMode('dots')}>Dots</button>
              <button type="button" aria-label="Grid canvas" aria-pressed={backgroundMode === 'grid'} onClick={() => setBackgroundMode('grid')}>Grid</button>
            </div>
          </div>
          <label className="studio-cursor-toggle">
            <span>Cursors</span>
            <input type="checkbox" checked={cursorsVisible} onChange={(event) => setCursorsVisible(event.target.checked)} />
            <span className="studio-toggle-track" aria-hidden="true" />
          </label>
        </aside>
      )}

      <div className="canvas-quick-actions">
        <button type="button" onClick={addSectionFrame}>Section</button>
        <button type="button" onClick={() => setTemplatesOpen((value) => !value)}>Templates</button>
        <button type="button" onClick={() => setTimerOpen((value) => !value)}>Timer {timerRunning ? formattedTimer : ''}</button>
      </div>
      {templatesOpen && (
        <div className="studio-templates-menu">
          <p className="dashboard-section-label">WORKSHOP STARTERS</p>
          <button type="button" onClick={() => addWorkshopTemplate('brainstorm')}>Brainstorm</button>
          <button type="button" onClick={() => addWorkshopTemplate('retrospective')}>Retrospective</button>
          <button type="button" onClick={() => addWorkshopTemplate('sprint')}>Sprint planning</button>
        </div>
      )}
      {timerOpen && (
        <section className="studio-timer-menu" aria-label="Session timer">
          <strong>Session timer</strong><output>{formattedTimer}</output>
          <div className="timer-presets">{[5, 10, 15].map((minutes) => <button key={minutes} type="button" aria-pressed={timerMinutes === minutes} className={timerMinutes === minutes ? 'is-selected' : ''} onClick={() => setTimerPreset(minutes)}>{minutes} min</button>)}</div>
          <div className="timer-actions">
            <button type="button" disabled={timerRemaining === 0} onClick={() => setTimerRunning((value) => !value)}>{timerRunning ? 'Pause' : 'Start'}</button>
            <button type="button" onClick={() => { setTimerRunning(false); setTimerRemaining(timerMinutes * 60) }}>Reset</button>
          </div>
        </section>
      )}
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
            <span className="chat-empty-mark" aria-hidden="true">✳</span>
            <strong>Start the conversation</strong>
            <p>Share a thought, ask a question, or leave a note for the team.</p>
          </div>
        ) : messages.map((message) => {
          const mine = message.username === username
          return (
            <article className={'chat-message' + (mine ? ' is-mine' : '')} key={message.id}>
              <div className="chat-message-meta">
                <strong>{mine ? 'You' : message.username}</strong>
                <time dateTime={message.createdAt}>
                  {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </time>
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
          <button type="submit" disabled={!draft.trim() || sending}>{sending ? 'Sending…' : 'Send ↑'}</button>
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
        <button type="button" className="dock-close" aria-label="Close chat" onClick={onClose}>×</button>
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
  const fileInsertHandler = useRef<BoardFileInsertHandler | null>(null)
  const explorerTriggerRef = useRef<HTMLButtonElement | null>(null)
  const chatTriggerRef = useRef<HTMLButtonElement | null>(null)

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
            <button type="button" className="sidebar-nav-item" onClick={returnToBoards}><span className="material-symbols-outlined" aria-hidden="true">dashboard</span>Dashboard</button>
            <button type="button" className="sidebar-nav-item" onClick={openFirstBoard}><span className="material-symbols-outlined" aria-hidden="true">draw</span>Canvas</button>
            <button type="button" className="sidebar-nav-item" onClick={openFirstFile}><span className="material-symbols-outlined" aria-hidden="true">code</span>File editor</button>
          </nav>
          <div className="sidebar-board-section">
            <div className="sidebar-section-heading">
              <span>BOARDS</span>
              <button type="button" aria-label="Create a board" title="Create a board" onClick={createBoard}>＋</button>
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
              <nav className="dashboard-topbar-nav" aria-label="Primary">
                <button type="button" className="is-active" aria-current="page" onClick={returnToBoards}>Dashboard</button>
                <button type="button" onClick={openFirstBoard}>Canvas</button>
                <button type="button" onClick={openFirstFile}>File Editor</button>
              </nav>
              <div className="dashboard-topbar-actions">
                <label className="dashboard-search">
                  <span className="material-symbols-outlined" aria-hidden="true">search</span>
                  <input type="search" placeholder="Search boards, files, or notes…" value={dashboardSearch} onChange={(event) => setDashboardSearch(event.target.value)} />
                </label>
                <button className="workspace-primary-button" type="button" onClick={createBoard}><span className="material-symbols-outlined" aria-hidden="true">add</span>New Board</button>
                <button className="workspace-quiet-button dashboard-chat-button" type="button" aria-pressed={dockOpen} onClick={() => setDockOpen((value) => !value)}><span className="material-symbols-outlined" aria-hidden="true">forum</span><span>Chat</span></button>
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
              <nav className="file-topbar-nav" aria-label="Primary">
                <button type="button" onClick={returnToBoards}>Dashboard</button>
                <button type="button" onClick={openFirstBoard}>Canvas</button>
                <button type="button" className="is-active" aria-current="page">File Editor</button>
              </nav>
              <div className="file-topbar-path"><span>Workspace</span><span aria-hidden="true">/</span><strong>{selectedFile}</strong></div>
              <div className="file-topbar-actions">
                <button className="workspace-quiet-button" type="button" aria-expanded={explorerOpen} onClick={() => setExplorerOpen((value) => !value)}>
                  <span className="material-symbols-outlined" aria-hidden="true">dock_to_right</span>Files
                </button>
                <button className="workspace-quiet-button file-chat-button" type="button" aria-pressed={dockOpen} onClick={() => setDockOpen((value) => !value)}><span className="material-symbols-outlined" aria-hidden="true">forum</span>Chat</button>
                <span className="studio-avatar is-current">{user.username.slice(0, 1).toUpperCase()}</span>
              </div>
            </header>
          )}

          <main id="workspace-content" tabIndex={-1} className="workspace-content">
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
