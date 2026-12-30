import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Icon } from './Icon'
import { fileExtension, formatFileSize } from './workspace-utils'
import { SegmentedIndicator } from './workspace-ui'

function MarkdownPreview({ content }: { content: string }) {
  return (
    <article className="markdown-preview">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </article>
  )
}

export default function FileEditor({
  path,
  onSaved,
}: {
  path: string
  onSaved: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [languageSupport, setLanguageSupport] = useState<LanguageSupport | null>(null)
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('split')
  const isMarkdown = fileExtension(path) === 'md' || fileExtension(path) === 'markdown'
  const isDirty = content !== savedContent
  const contentRef = useRef(content)
  const modeSwitchRef = useRef<HTMLDivElement>(null)

  useEffect(() => { contentRef.current = content }, [content])

  useEffect(() => {
    let active = true
    const name = path.split('/').at(-1) ?? path
    const description = LanguageDescription.matchFilename(languages, name)
    if (!description) { setLanguageSupport(null); return () => { active = false } }
    description.load().then((support: LanguageSupport) => { if (active) setLanguageSupport(support) }).catch(() => { if (active) setLanguageSupport(null) })
    return () => { active = false }
  }, [path])

  useEffect(() => {
    const controller = new AbortController()
    const currentPath = path
    setLoading(true)
    setError('')
    fetch('/api/files/content?path=' + encodeURIComponent(currentPath), { signal: controller.signal })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { content?: string; error?: string }
        if (!response.ok) throw new Error(data.error || 'Unable to load this file.')
        setContent(typeof data.content === 'string' ? data.content : '')
        setSavedContent(typeof data.content === 'string' ? data.content : '')
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return
        setError(cause instanceof Error ? cause.message : 'Unable to load this file.')
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [path])

  useEffect(() => { setMode(isMarkdown ? 'split' : 'edit') }, [path, isMarkdown])

  const save = useCallback(async () => {
    if (saving || contentRef.current === savedContent) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/files/content?path=' + encodeURIComponent(path), {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: contentRef.current,
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'Unable to save this file.')
      setSavedContent(contentRef.current)
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save this file.')
    } finally {
      setSaving(false)
    }
  }, [onSaved, path, savedContent, saving])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [save])

  const header = useMemo(() => path.split('/').at(-1) ?? path, [path])

  return (
    <section className="file-workspace">
      <header className="file-workspace-header">
        <div className="file-title-group">
          <span className="file-title-icon" aria-hidden="true"><Icon name={isMarkdown ? 'description' : 'insert_drive_file'} /></span>
          <div>
            <p className="dashboard-section-label">PROJECT FILE</p>
            <h2>{header}</h2>
            <p className="file-path">{path}</p>
          </div>
        </div>
        <div className="file-editor-actions">
          {isMarkdown && (
            <div className="file-mode-switch" role="group" aria-label="Markdown view" ref={modeSwitchRef}>
              <SegmentedIndicator containerRef={modeSwitchRef} activeSelector=".is-active" className="is-soft" inset={2} activeKey={mode} />
              <button type="button" className={mode === 'edit' ? 'is-active' : ''} aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Edit</button>
              <button type="button" className={mode === 'split' ? 'is-active' : ''} aria-pressed={mode === 'split'} onClick={() => setMode('split')}>Split</button>
              <button type="button" className={mode === 'preview' ? 'is-active' : ''} aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
            </div>
          )}
          <button type="button" className="file-save-button" disabled={saving || loading || !isDirty} onClick={() => void save()}>
            {saving ? 'Saving…' : isDirty ? 'Save' : 'Saved'}
          </button>
        </div>
      </header>
      {error && <p className="workspace-error">{error}</p>}
      <div className={'file-editor-body' + (isMarkdown && mode === 'split' ? ' is-split' : '') + (mode === 'preview' ? ' is-preview' : '')}>
        {loading ? <p className="workspace-loading">Loading file…</p> : isMarkdown && mode === 'preview'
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
