import type { Editor } from 'tldraw'
import { activePlugins } from './index'
import type { PluginTldrawProps } from './types'

export function getPluginProps(): PluginTldrawProps {
  const result: PluginTldrawProps = {}

  for (const plugin of activePlugins) {
    const props = plugin.tldraw
    if (!props) continue

    result.shapeUtils = [...(result.shapeUtils ?? []), ...(props.shapeUtils ?? [])]
    result.bindingUtils = [...(result.bindingUtils ?? []), ...(props.bindingUtils ?? [])]
    result.assetUtils = [...(result.assetUtils ?? []), ...(props.assetUtils ?? [])]
    result.overlayUtils = [...(result.overlayUtils ?? []), ...(props.overlayUtils ?? [])]
    result.tools = [...(result.tools ?? []), ...(props.tools ?? [])]
    result.components = { ...(result.components ?? {}), ...(props.components ?? {}) }
  }

  return result
}

export function mountPlugins(editor: Editor): () => void {
  const cleanups: Array<() => void> = []

  for (const plugin of activePlugins) {
    const cleanup = plugin.onMount?.(editor)
    if (cleanup) cleanups.push(cleanup)
  }

  return () => {
    for (const cleanup of cleanups.reverse()) cleanup()
  }
}
