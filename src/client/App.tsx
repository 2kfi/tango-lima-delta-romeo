import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSync } from '@tldraw/sync'
import { Tldraw, uniqueId, type Editor, type TLAssetStore } from 'tldraw'
import { getPluginProps, mountPlugins } from '../plugins/registry'

function getRoomId(): string {
  const url = new URL(window.location.href)
  const current = url.searchParams.get('room')

  if (current && /^[a-zA-Z0-9_-]{1,80}$/.test(current)) {
    return current
  }

  const roomId = crypto.randomUUID()
  url.searchParams.set('room', roomId)
  window.history.replaceState(null, '', url.toString())
  return roomId
}

const roomId = getRoomId()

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

export default function App() {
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

  const createBoard = useCallback(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('room', crypto.randomUUID())
    window.location.assign(url.toString())
  }, [])

  if (licenseKey === null) {
    return <main className="loading-screen">Starting your board…</main>
  }

  if (!licenseKey && import.meta.env.PROD) {
    return <LicenseSetup />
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

  return (
    <main className="app-shell">
      <Tldraw
        {...pluginProps}
        store={store}
        onMount={onMount}
        licenseKey={licenseKey || undefined}
      />
      <nav className="board-actions" aria-label="Board actions">
        <button type="button" onClick={() => void copyBoardLink()}>
          {copied ? 'Link copied' : 'Copy board link'}
        </button>
        <button type="button" onClick={createBoard}>
          New board
        </button>
      </nav>
    </main>
  )
}
