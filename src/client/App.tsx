import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react'
import { useSync } from '@tldraw/sync'
import { Tldraw, uniqueId, type Editor, type TLAssetStore } from 'tldraw'
import { getPluginProps, mountPlugins } from '../plugins/registry'

type AuthUser = {
  id: string
  username: string
  role: 'admin' | 'member'
}

type AuthStatus = {
  setupRequired: boolean
  authenticated: boolean
  user: AuthUser | null
  registrationEnabled: boolean
  setupTokenConfigured: boolean
}

type SavedBoard = {
  id: string
  name: string
  updatedAt: string
}

type AuthMode = 'setup' | 'login' | 'register'

function openBoard(roomId: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('room', roomId)
  window.location.assign(url.toString())
}

function AuthScreen({
  status,
  onAuthenticated,
}: {
  status: AuthStatus
  onAuthenticated: () => Promise<void>
}) {
  const [mode, setMode] = useState<AuthMode>(status.setupRequired ? 'setup' : 'login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [setupToken, setSetupToken] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    const endpoint =
      mode === 'setup'
        ? '/api/auth/setup'
        : mode === 'register'
          ? '/api/auth/register'
          : '/api/auth/login'

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          ...(mode === 'setup' ? { setupToken } : {}),
        }),
      })

      const result = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        throw new Error(result.error || 'Authentication failed. Please try again.')
      }

      await onAuthenticated()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Authentication failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    mode === 'setup'
      ? 'Create your admin account'
      : mode === 'register'
        ? 'Create an account'
        : 'Welcome back'

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="auth-brand">TLDR</div>
        <h1>{title}</h1>
        <p className="auth-description">
          {mode === 'setup'
            ? 'Set up the owner account for this self-hosted workspace.'
            : mode === 'register'
              ? 'Create an account to collaborate in this workspace.'
              : 'Sign in to access your saved boards.'}
        </p>

        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <label htmlFor="auth-username">Username</label>
          <input
            id="auth-username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={32}
            pattern="[A-Za-z0-9_.-]{3,32}"
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="your-username"
          />

          {mode === 'setup' && (
            <>
              <label htmlFor="auth-setup-token">Initial setup token</label>
              <input
                id="auth-setup-token"
                name="setupToken"
                type="password"
                autoComplete="off"
                required
                value={setupToken}
                onChange={(event) => setSetupToken(event.target.value)}
                placeholder="Token from your server .env file"
              />
              {!status.setupTokenConfigured && (
                <p className="auth-error" role="alert">
                  The server owner must set SETUP_TOKEN to a random value of at least 32 characters
                  before first-run setup can continue.
                </p>
              )}
            </>
          )}

          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            name="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={mode === 'login' ? 1 : 12}
            maxLength={128}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={mode === 'login' ? 'Your password' : 'At least 12 characters'}
          />

          {mode !== 'login' && (
            <p className="auth-hint">Use at least 12 characters. Passwords are stored as scrypt hashes.</p>
          )}

          {error && <p className="auth-error" role="alert">{error}</p>}

          <button
            className="primary-button auth-submit"
            type="submit"
            disabled={submitting || (mode === 'setup' && !status.setupTokenConfigured)}
          >
            {submitting
              ? 'Please wait…'
              : mode === 'setup'
                ? 'Create admin account'
                : mode === 'register'
                  ? 'Create account'
                  : 'Sign in'}
          </button>
        </form>

        {status.registrationEnabled && !status.setupRequired && (
          <div className="auth-switch">
            {mode === 'register' ? 'Already have an account?' : 'New to this workspace?'}
            <button
              type="button"
              onClick={() => {
                setError('')
                setMode(mode === 'register' ? 'login' : 'register')
              }}
            >
              {mode === 'register' ? 'Sign in' : 'Create account'}
            </button>
          </div>
        )}

        <p className="auth-footnote">Self-hosted workspace · Your data stays on your server</p>
      </section>
    </main>
  )
}

function AuthGate() {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [loadError, setLoadError] = useState('')

  const refresh = useCallback(async () => {
    setLoadError('')
    const response = await fetch('/api/auth/status', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!response.ok) throw new Error('Unable to reach the authentication service.')
    setStatus((await response.json()) as AuthStatus)
  }, [])

  useEffect(() => {
    void refresh().catch((cause) => {
      setLoadError(cause instanceof Error ? cause.message : 'Unable to load authentication status.')
    })
  }, [refresh])

  const signOut = useCallback(async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    }).catch(() => undefined)
    await refresh()
  }, [refresh])

  if (loadError) {
    return (
      <main className="setup-screen">
        <section className="setup-card">
          <h1>Workspace unavailable</h1>
          <p>{loadError}</p>
          <button className="primary-button" type="button" onClick={() => void refresh()}>
            Try again
          </button>
        </section>
      </main>
    )
  }

  if (!status) {
    return <main className="loading-screen">Loading workspace…</main>
  }

  if (!status.authenticated || !status.user) {
    return <AuthScreen status={status} onAuthenticated={refresh} />
  }

  return <Workspace user={status.user} onSignOut={() => void signOut()} />
}

function BoardLibrary({
  user,
  onSignOut,
}: {
  user: AuthUser
  onSignOut: () => void
}) {
  const [boards, setBoards] = useState<SavedBoard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/boards', { credentials: 'same-origin' })
      if (response.status === 401) {
        throw new Error('Your session expired. Refresh the page and sign in again.')
      }
      if (!response.ok) throw new Error('Unable to load saved boards')
      const data = (await response.json()) as SavedBoard[]
      setBoards(data)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load saved boards')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const createBoard = useCallback(() => openBoard(uniqueId()), [])

  return (
    <main className="library-screen">
      <header className="library-header">
        <div>
          <div className="brand-mark">TLDR</div>
          <h1>Your boards</h1>
          <p>Your ideas, saved on your own server.</p>
        </div>
        <div className="library-header-actions">
          <span className="account-label">{user.username}</span>
          <button className="quiet-button" type="button" onClick={onSignOut}>Sign out</button>
          <button className="primary-button" type="button" onClick={createBoard}>
            <span aria-hidden="true">＋</span> New board
          </button>
        </div>
      </header>

      <section className="library-content" aria-label="Saved boards">
        <div className="library-section-heading">
          <h2>Saved boards</h2>
          <button className="quiet-button" type="button" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>

        {loading && <p className="library-message">Loading your boards…</p>}
        {!loading && error && (
          <div className="library-message library-error">
            <p>{error}</p>
            <button className="quiet-button" type="button" onClick={() => void refresh()}>
              Try again
            </button>
          </div>
        )}
        {!loading && !error && boards.length === 0 && (
          <div className="empty-boards">
            <div className="empty-board-icon" aria-hidden="true">▧</div>
            <h3>No boards yet</h3>
            <p>Create a board and it will stay here, even after you close the browser.</p>
            <button className="primary-button" type="button" onClick={createBoard}>
              Create your first board
            </button>
          </div>
        )}
        {!loading && !error && boards.length > 0 && (
          <div className="board-grid">
            {boards.map((board) => (
              <button
                className="board-card"
                key={board.id}
                type="button"
                onClick={() => openBoard(board.id)}
              >
                <span className="board-card-preview" aria-hidden="true">
                  <span className="preview-line preview-line-one" />
                  <span className="preview-line preview-line-two" />
                  <span className="preview-circle" />
                  <span className="preview-note">Aa</span>
                </span>
                <span className="board-card-info">
                  <strong>{board.name}</strong>
                  <span>Edited {new Date(board.updatedAt).toLocaleString()}</span>
                </span>
                <span className="board-card-arrow" aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <footer className="library-footer">
        Signed in as {user.username} · Self-hosted · Your boards are stored on your server
      </footer>
    </main>
  )
}

const multiplayerAssets: TLAssetStore = {
  async upload(_asset, file) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)
    const assetId = `${uniqueId()}-${safeName || 'asset'}`
    const url = `${window.location.origin}/uploads/${encodeURIComponent(assetId)}`

    const response = await fetch(url, {
      method: 'PUT',
      credentials: 'same-origin',
      body: file,
    })

    if (!response.ok) {
      throw new Error(`Asset upload failed: ${response.status} ${response.statusText}`)
    }

    return { src: url }
  },

  resolve(asset) {
    return asset.props.src
  },
}

type RuntimeConfig = {
  licenseKey: string
}

function LicenseSetup() {
  return (
    <main className="setup-screen">
      <section className="setup-card">
        <h1>tldraw license key required</h1>
        <p>
          The tldraw SDK needs an active license key when running in production.
          Add your key to the server environment and restart the container.
        </p>
        <code>TLDRAW_LICENSE_KEY=your-key</code>
        <a href="https://tldraw.dev/community/license" target="_blank" rel="noreferrer">
          Read the tldraw license information
        </a>
      </section>
    </main>
  )
}

function BoardEditor({
  roomId,
  user,
  onSignOut,
}: {
  roomId: string
  user: AuthUser
  onSignOut: () => void
}) {
  const store = useSync({
    uri: `${window.location.origin}/connect/${roomId}`,
    assets: multiplayerAssets,
  })

  const [licenseKey, setLicenseKey] = useState<string | null>(null)
  const [configFailed, setConfigFailed] = useState(false)
  const [copied, setCopied] = useState(false)

  const pluginProps = useMemo(() => getPluginProps(), [])
  const onMount = useCallback((editor: Editor) => mountPlugins(editor), [])

  useEffect(() => {
    let cancelled = false

    fetch('/api/config', { credentials: 'same-origin' })
      .then(async (response) => {
        if (response.status === 401) throw new Error('Your session expired. Sign in again.')
        if (!response.ok) throw new Error('Unable to load server configuration')
        return (await response.json()) as RuntimeConfig
      })
      .then((config) => {
        if (!cancelled) setLicenseKey(config.licenseKey ?? '')
      })
      .catch(() => {
        if (!cancelled) {
          setLicenseKey('')
          setConfigFailed(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const copyBoardLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }, [])

  const goToLibrary = useCallback(() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('room')
    window.location.assign(url.toString())
  }, [])

  const createBoard = useCallback(() => openBoard(uniqueId()), [])

  if (licenseKey === null) {
    return <main className="loading-screen">Starting your board…</main>
  }

  if (configFailed && import.meta.env.PROD) {
    return (
      <main className="setup-screen">
        <section className="setup-card">
          <h1>Session or server error</h1>
          <p>Your session may have expired. Return to sign in and try again.</p>
          <button className="primary-button" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </section>
      </main>
    )
  }

  if (!licenseKey && import.meta.env.PROD) {
    return <LicenseSetup />
  }

  return (
    <main className="app-shell">
      <Tldraw
        {...pluginProps}
        store={store}
        onMount={onMount}
        licenseKey={licenseKey || undefined}
      />
      <nav className="board-actions" aria-label="Board actions">
        <span className="account-label">{user.username}</span>
        <button type="button" onClick={goToLibrary}>All boards</button>
        <button type="button" onClick={() => void copyBoardLink()}>
          {copied ? 'Link copied' : 'Copy board link'}
        </button>
        <button type="button" onClick={createBoard}>New board</button>
        <button type="button" onClick={onSignOut}>Sign out</button>
      </nav>
    </main>
  )
}

function Workspace({
  user,
  onSignOut,
}: {
  user: AuthUser
  onSignOut: () => void
}) {
  const roomId = new URL(window.location.href).searchParams.get('room')
  if (roomId && /^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) {
    return <BoardEditor roomId={roomId} user={user} onSignOut={onSignOut} />
  }
  return <BoardLibrary user={user} onSignOut={onSignOut} />
}

export default function App() {
  return <AuthGate />
}
