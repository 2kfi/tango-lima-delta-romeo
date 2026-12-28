import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSync } from '@tldraw/sync'
import { Tldraw, uniqueId, type Editor, type TLAssetStore } from 'tldraw'
import { getPluginProps, mountPlugins } from '../plugins/registry'

type SavedBoard = {
  id: string
  name: string
  updatedAt: string
}

function getRoomId(): string | null {
  const current = new URL(window.location.href).searchParams.get('room')
  return current && /^[a-zA-Z0-9_-]{1,80}$/.test(current) ? current : null
}

function openBoard(roomId: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('room', roomId)
  window.location.assign(url.toString())
}

function BoardLibrary() {
  const [boards, setBoards] = useState<SavedBoard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/boards')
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
        <button className="primary-button" type="button" onClick={createBoard}>
          <span aria-hidden="true">＋</span> New board
        </button>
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
        Self-hosted · Your boards are stored on your server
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

function BoardEditor({ roomId }: { roomId: string }) {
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

    fetch('/api/config')
      .then(async (response) => {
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

  const createBoard = useCallback(() => openBoard(uniqueId()), [])
  const goToLibrary = useCallback(() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('room')
    window.location.assign(url.toString())
  }, [])

  if (licenseKey === null) {
    return <main className="loading-screen">Starting your board…</main>
  }

  if (configFailed && import.meta.env.PROD) {
    return (
      <main className="setup-screen">
        <section className="setup-card">
          <h1>Server configuration unavailable</h1>
          <p>Check that the Node server is running, then reload this page.</p>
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
        <button type="button" onClick={goToLibrary}>All boards</button>
        <button type="button" onClick={() => void copyBoardLink()}>
          {copied ? 'Link copied' : 'Copy board link'}
        </button>
        <button type="button" onClick={createBoard}>New board</button>
      </nav>
    </main>
  )
}

export default function App() {
  const roomId = getRoomId()
  return roomId ? <BoardEditor roomId={roomId} /> : <BoardLibrary />
}
