import { cellsPlugin } from './cells'
import type { BoardPlugin } from './types'

// Add first-party or locally developed plugins to this list.
// Plugins are bundled with the app; restart/rebuild after changing it.
export const activePlugins: BoardPlugin[] = [cellsPlugin]
