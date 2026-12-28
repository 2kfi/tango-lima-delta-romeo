import type { Editor, TldrawProps } from 'tldraw'

export type PluginTldrawProps = Pick<
  TldrawProps,
  'shapeUtils' | 'bindingUtils' | 'assetUtils' | 'overlayUtils' | 'tools' | 'components'
>

export interface BoardPlugin {
  id: string
  name: string
  description?: string
  tldraw?: PluginTldrawProps
  onMount?: (editor: Editor) => void | (() => void)
}
