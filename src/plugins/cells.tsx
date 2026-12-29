import { BaseBoxShapeUtil, HTMLContainer, T, type TLBaseShape } from 'tldraw'
import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { BoardPlugin } from './types'

export type CellProps = {
  w: number
  h: number
  /** Project-relative path; the server copy is the source of truth. */
  filePath: string
  /** Snapshot taken at insert time (markdown/code cells only). */
  content: string
  title: string
}

// tldraw v5: registering the props in TLGlobalShapePropsMap makes these part
// of TLShape, so BaseBoxShapeUtil and editor.createShape accept them typed.
declare module 'tldraw' {
  interface TLGlobalShapePropsMap {
    'vellum-markdown-cell': CellProps
    'vellum-code-cell': CellProps
    'vellum-web-cell': CellProps
    'vellum-file-cell': CellProps
  }
}

export type MarkdownCellShape = TLBaseShape<'vellum-markdown-cell', CellProps>
export type CodeCellShape = TLBaseShape<'vellum-code-cell', CellProps>
export type WebCellShape = TLBaseShape<'vellum-web-cell', CellProps>
export type FileCellShape = TLBaseShape<'vellum-file-cell', CellProps>

const cellProps = {
  w: T.number,
  h: T.number,
  filePath: T.string,
  content: T.string,
  title: T.string,
}

/** BoardEditor listens for this and routes it to its existing onOpenFile prop. */
export const OPEN_PROJECT_FILE_EVENT = 'vellum:open-project-file'

export function openProjectFile(filePath: string) {
  window.dispatchEvent(new CustomEvent<string>(OPEN_PROJECT_FILE_EVENT, { detail: filePath }))
}

export function previewUrl(filePath: string): string {
  return '/api/files/preview/' + filePath.split('/').map(encodeURIComponent).join('/')
}

function CellShell({
  shape,
  badge,
  actions,
  children,
}: {
  shape: { props: CellProps }
  badge?: string
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  const { filePath, title } = shape.props
  return (
    <HTMLContainer>
      <div className="vellum-cell" onDoubleClick={() => openProjectFile(filePath)}>
        <div className="vellum-cell-header">
          <div className="vellum-cell-title-wrap">
            <span className="vellum-cell-title" title={filePath}>{title}</span>
            {badge && <span className="vellum-cell-badge">{badge}</span>}
          </div>
          <div className="vellum-cell-header-actions">
            {actions}
            <button
              type="button"
              className="vellum-cell-open"
              aria-label={'Open ' + title + ' in the file editor'}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => openProjectFile(filePath)}
            >
              Open
            </button>
          </div>
        </div>
        {children}
      </div>
    </HTMLContainer>
  )
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function highlightCode(source: string): string {
  // Small, honest tokenizer: comments, strings, numbers, keywords.
  const token = /(\/\*[\s\S]*?\*\/|\/\/.*$|#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(0x[\da-fA-F]+|\d+(?:\.\d+)?)\b|\b(const|let|var|function|return|if|else|for|while|switch|case|break|continue|import|from|export|default|class|extends|new|try|catch|finally|throw|async|await|type|interface|enum|public|private|protected|static|readonly|def|self|None|True|False|fn|pub|use|mut|impl|struct|match|where|package|func|go|defer|select|chan|map)\b/gm
  let out = ''
  let last = 0
  for (const match of source.matchAll(token)) {
    const index = match.index ?? 0
    out += escapeHtml(source.slice(last, index))
    const raw = match[0]
    if (match[1]) out += `<span class="tok-comment">${escapeHtml(raw)}</span>`
    else if (match[2]) out += `<span class="tok-string">${escapeHtml(raw)}</span>`
    else if (match[3]) out += `<span class="tok-number">${escapeHtml(raw)}</span>`
    else if (match[4]) out += `<span class="tok-keyword">${escapeHtml(raw)}</span>`
    else out += escapeHtml(raw)
    last = index + raw.length
  }
  out += escapeHtml(source.slice(last))
  return out
}

function highlightMarkdown(source: string): string {
  return source.split('\n').map((line) => {
    const escaped = escapeHtml(line)
    if (/^#{1,6}\s/.test(line)) return `<span class="tok-keyword">${escaped}</span>`
    if (/^\s*([-*+]|\d+\.)\s/.test(line)) return escaped.replace(/^(\s*(?:[-*+]|\d+\.)\s+)/, '<span class="tok-number">$1</span>')
    if (/^&gt;\s?/.test(escaped)) return `<span class="tok-comment">${escaped}</span>`
    return escaped
      .replace(/`([^`]+)`/g, '<span class="tok-string">`$1`</span>')
      .replace(/\*\*([^*]+)\*\*/g, '<span class="tok-keyword">**$1**</span>')
  }).join('\n')
}

function CellToggleIndicator({ containerRef, activeSelector, activeKey }: { containerRef: { current: HTMLElement | null }; activeSelector: string; activeKey: string }) {
  const [style, setStyle] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const update = () => {
      const active = container.querySelector<HTMLElement>(activeSelector)
      if (!active) { setStyle(null); return }
      const c = container.getBoundingClientRect()
      const a = active.getBoundingClientRect()
      setStyle({ x: a.left - c.left + 2, y: a.top - c.top + 2, w: Math.max(0, a.width - 4), h: Math.max(0, a.height - 4) })
    }
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(container)
    for (const child of Array.from(container.children)) if (child instanceof HTMLElement) ro?.observe(child)
    window.addEventListener('resize', update)
    return () => { ro?.disconnect(); window.removeEventListener('resize', update) }
  }, [containerRef, activeSelector, activeKey])
  if (!style) return null
  return <span className="segmented-indicator is-soft" style={{ width: style.w, height: style.h, transform: `translate(${style.x}px, ${style.y}px)` }} aria-hidden="true" />
}

function CodeCard({ shape }: { shape: CodeCellShape }) {
  const lines = useMemo(() => shape.props.content.replace(/\n$/, '').split('\n'), [shape.props.content])
  const highlighted = useMemo(() => highlightCode(shape.props.content), [shape.props.content])
  const ext = shape.props.title.includes('.') ? shape.props.title.split('.').pop()?.toUpperCase() : 'TEXT'
  return (
    <CellShell shape={shape} badge={ext || 'TEXT'}>
      <div className="vellum-cell-body vellum-code-card" tabIndex={0} aria-label={shape.props.title}>
        <div className="vellum-code-lines" aria-hidden="true">
          {lines.map((_, index) => <span key={index} className="tabular-nums">{index + 1}</span>)}
        </div>
        <pre className="vellum-code-source"><code dangerouslySetInnerHTML={{ __html: highlighted }} /></pre>
      </div>
    </CellShell>
  )
}

function MarkdownCard({ shape }: { shape: MarkdownCellShape }) {
  const [mode, setMode] = useState<'view' | 'edit'>('view')
  const lines = useMemo(() => shape.props.content.replace(/\n$/, '').split('\n'), [shape.props.content])
  const highlighted = useMemo(() => highlightMarkdown(shape.props.content), [shape.props.content])
  const toggleRef = useRef<HTMLDivElement | null>(null)
  return (
    <CellShell
      shape={shape}
      badge="MD"
      actions={(
        <div className="vellum-cell-toggle" role="group" aria-label="Markdown view" ref={toggleRef}>
          <CellToggleIndicator containerRef={toggleRef} activeSelector=".is-active" activeKey={mode} />
          <button type="button" className={mode === 'edit' ? 'is-active' : ''} aria-pressed={mode === 'edit'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setMode('edit')}>Edit</button>
          <button type="button" className={mode === 'view' ? 'is-active' : ''} aria-pressed={mode === 'view'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setMode('view')}>View</button>
        </div>
      )}
    >
      {mode === 'view' ? (
        <div className="vellum-cell-body vellum-cell-markdown vellum-markdown-view" tabIndex={0} aria-label={shape.props.title}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{shape.props.content}</ReactMarkdown>
        </div>
      ) : (
        <div className="vellum-cell-body vellum-code-card vellum-markdown-edit" tabIndex={0} aria-label={shape.props.title + ' source'}>
          <div className="vellum-code-lines" aria-hidden="true">
            {lines.map((_, index) => <span key={index} className="tabular-nums">{index + 1}</span>)}
          </div>
          <pre className="vellum-code-source"><code dangerouslySetInnerHTML={{ __html: highlighted }} /></pre>
        </div>
      )}
    </CellShell>
  )
}

function WebCell({ shape }: { shape: WebCellShape }) {
  return (
    <CellShell shape={shape} badge="HTML">
      {/* sandbox without allow-same-origin: opaque origin, no cookies/DOM access to the app */}
      <iframe
        className="vellum-cell-body vellum-cell-web"
        title={shape.props.title}
        sandbox="allow-scripts"
        src={previewUrl(shape.props.filePath)}
      />
    </CellShell>
  )
}

function FileCell({ shape }: { shape: FileCellShape }) {
  return (
    <CellShell shape={shape}>
      <div className="vellum-cell-body vellum-cell-file">
        <span title={shape.props.filePath}>{shape.props.filePath}</span>
      </div>
    </CellShell>
  )
}

function cellIndicator(shape: { props: CellProps }) {
  const path = new Path2D()
  path.rect(0, 0, shape.props.w, shape.props.h)
  return path
}

export class MarkdownCellUtil extends BaseBoxShapeUtil<MarkdownCellShape> {
  static override type = 'vellum-markdown-cell' as const
  static override props = cellProps
  override canEdit() { return false }
  override getDefaultProps(): CellProps {
    return { w: 520, h: 420, filePath: '', content: '', title: '' }
  }
  override component(shape: MarkdownCellShape) {
    return <MarkdownCard shape={shape} />
  }
  override getIndicatorPath(shape: MarkdownCellShape) { return cellIndicator(shape) }
}

export class CodeCellUtil extends BaseBoxShapeUtil<CodeCellShape> {
  static override type = 'vellum-code-cell' as const
  static override props = cellProps
  override canEdit() { return false }
  override getDefaultProps(): CellProps {
    return { w: 560, h: 360, filePath: '', content: '', title: '' }
  }
  override component(shape: CodeCellShape) {
    return <CodeCard shape={shape} />
  }
  override getIndicatorPath(shape: CodeCellShape) { return cellIndicator(shape) }
}

export class WebCellUtil extends BaseBoxShapeUtil<WebCellShape> {
  static override type = 'vellum-web-cell' as const
  static override props = cellProps
  override canEdit() { return false }
  override getDefaultProps(): CellProps {
    return { w: 520, h: 360, filePath: '', content: '', title: '' }
  }
  override component(shape: WebCellShape) {
    return <WebCell shape={shape} />
  }
  override getIndicatorPath(shape: WebCellShape) { return cellIndicator(shape) }
}

export class FileCellUtil extends BaseBoxShapeUtil<FileCellShape> {
  static override type = 'vellum-file-cell' as const
  static override props = cellProps
  override canEdit() { return false }
  override getDefaultProps(): CellProps {
    return { w: 260, h: 96, filePath: '', content: '', title: '' }
  }
  override component(shape: FileCellShape) {
    return <FileCell shape={shape} />
  }
  override getIndicatorPath(shape: FileCellShape) { return cellIndicator(shape) }
}

export const cellsPlugin: BoardPlugin = {
  id: 'vellum-cells',
  name: 'Project file cells',
  description: 'Markdown, code, web-preview and file cells bound to project files.',
  tldraw: {
    shapeUtils: [MarkdownCellUtil, CodeCellUtil, WebCellUtil, FileCellUtil],
  },
}
