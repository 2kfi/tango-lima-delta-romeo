# Plugins

The app has a small, compile-time plugin system. Plugins can add tldraw shape
utilities, binding utilities, asset utilities, overlay utilities, tools, UI
component overrides, and editor lifecycle handlers.

## Add a plugin

1. Create a folder or module under `src/plugins/`.
2. Export a `BoardPlugin` from that module.
3. Add it to `activePlugins` in `src/plugins/index.ts`.
4. Run the app again, or rebuild the Docker image.

Example:

```ts
import type { BoardPlugin } from './types'

export const examplePlugin: BoardPlugin = {
  id: 'example',
  name: 'Example plugin',
  description: 'An example extension point.',

  // Add tldraw extensions here:
  // tldraw: {
  //   tools: [MyTool],
  //   shapeUtils: [MyShapeUtil],
  // },

  onMount(editor) {
    // Register editor listeners or commands here.
    // Return a cleanup function when you add listeners.
    return () => {
      // Unregister listeners here.
    }
  },
}
```

Then register it:

```ts
import { examplePlugin } from './example/plugin'
import type { BoardPlugin } from './types'

export const activePlugins: BoardPlugin[] = [examplePlugin]
```

Plugins are trusted application code bundled at build time. This is intentionally
not a system for uploading and executing arbitrary JavaScript in a running server.
