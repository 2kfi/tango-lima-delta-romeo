# Plugin development

TLDR Board has a small **compile-time** plugin registry. A plugin is trusted
TypeScript/React application code that is bundled into the client build. It is
not a runtime marketplace and it does not execute uploaded scripts.

## Extension points

A `BoardPlugin` can contribute:

- tldraw shape utilities.
- Binding utilities.
- Asset utilities.
- Overlay utilities.
- Custom tools.
- tldraw component overrides.
- An editor `onMount` hook with optional cleanup.

The plugin interface is defined in `src/plugins/types.ts`.

## Add a plugin

Create a module under `src/plugins/`:

```ts
import type { BoardPlugin } from './types'

export const welcomePlugin: BoardPlugin = {
  id: 'welcome',
  name: 'Welcome helpers',
  description: 'A small example plugin.',

  onMount(editor) {
    // Use the tldraw Editor API to register your plugin behavior.
    // Return a function to remove listeners or other resources.
    return () => {
      // Clean up anything created by this plugin.
    }
  },
}
```

Register it in `src/plugins/index.ts`:

```ts
import { welcomePlugin } from './welcome-plugin'
import type { BoardPlugin } from './types'

export const activePlugins: BoardPlugin[] = [welcomePlugin]
```

A plugin can also add tldraw extensions through the `tldraw` property:

```ts
export const drawingPlugin: BoardPlugin = {
  id: 'drawing-tools',
  name: 'Drawing tools',
  tldraw: {
    shapeUtils: [MyShapeUtil],
    tools: [MyTool],
  },
}
```

Replace `MyShapeUtil` and `MyTool` with actual classes implementing the
tldraw APIs. The accepted extension properties follow the corresponding
`TldrawProps` types from the installed tldraw package.

## Build and test

The plugin registry is imported by the browser workspace. After changing
`activePlugins`, run the normal checks and rebuild the app:

```bash
npm run typecheck
npm run build
```

For Docker deployments, rebuild the image using
`docker compose -f compose.yaml -f compose.build.yaml up --build -d`, or
publish a new image through the GitHub Actions release workflow.

## Trust and cleanup

Plugins execute as part of the trusted application. Review plugin code as you
would review any application change. Do not add arbitrary user uploads to this
registry or evaluate untrusted code.

If `onMount` registers listeners, subscriptions, or other resources, return a
cleanup function so the workspace can dispose of them when the editor unmounts.
