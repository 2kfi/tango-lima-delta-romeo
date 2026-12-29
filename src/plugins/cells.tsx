import {
  BaseBoxShapeUtil,
  HTMLContainer,
  T,
  type TLBaseShape,
} from 'tldraw'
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
  children,
}: {
  shape: { props: CellProps }
  children: React.ReactNode
}) {
  const { filePath, title } = shape.props
  return (
    <HTMLContainer>
      <div
        className="vellum-cell"
        onDoubleClick={() => openProjectFile(filePath)}
      >
        <div className="vellum-cell-header">
          <span className="vellum-cell-title" title={filePath}>{title}</span>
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
        {children}
      </div>
    </HTMLContainer>
  )
}

// shortcut: markdown/code content is an insert-time snapshot, not live-synced;
// reopen/reinsert the file to refresh. Web/file cells always read the server copy.
function MarkdownCell({ shape }: { shape: MarkdownCellShape }) {
  return (
    <CellShell shape={shape}>
      <div className="vellum-cell-body vellum-cell-markdown" tabIndex={0} aria-label={shape.props.title}>
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{shape.props.content}</ReactMarkdown>
      </div>
    </CellShell>
  )
}

function CodeCell({ shape }: { shape: CodeCellShape }) {
  return (
    <CellShell shape={shape}>
      <pre className="vellum-cell-body vellum-cell-code" tabIndex={0} aria-label={shape.props.title}>
        <code>{shape.props.content}</code>
      </pre>
    </CellShell>
  )
}

function WebCell({ shape }: { shape: WebCellShape }) {
  return (
    <CellShell shape={shape}>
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
    return { w: 360, h: 260, filePath: '', content: '', title: '' }
  }
  override component(shape: MarkdownCellShape) {
    return <MarkdownCell shape={shape} />
  }
  override getIndicatorPath(shape: MarkdownCellShape) { return cellIndicator(shape) }
}

export class CodeCellUtil extends BaseBoxShapeUtil<CodeCellShape> {
  static override type = 'vellum-code-cell' as const
  static override props = cellProps
  override canEdit() { return false }
  override getDefaultProps(): CellProps {
    return { w: 420, h: 280, filePath: '', content: '', title: '' }
  }
  override component(shape: CodeCellShape) {
    return <CodeCell shape={shape} />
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
