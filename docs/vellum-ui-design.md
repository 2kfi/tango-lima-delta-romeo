# Vellum UI design implementation

## Source of truth

This implementation uses the user-supplied `stitch_ui_redesign_project.zip` backup. The archive includes responsive screen renders, HTML exports, a design-system document, a UI craft and motion guide, and Vellum logo assets.

The key screens used during implementation are:

- `tldr_studio_brand_canvas_16_9` and `tldr_studio_brand_canvas_16_10`
- `tldr_studio_brand_canvas_tablet` and `tldr_studio_brand_canvas_tablet_landscape`
- `tldr_studio_brand_canvas_mobile` and `tldr_studio_brand_canvas_mobile_landscape`
- `tldr_studio_sign_in_16_9` and responsive sign-in exports
- `vellum_dashboard` and `vellum_dashboard_mobile`
- `vellum_file_editor_browser` and `vellum_file_editor_browser_mobile`

The archive's user-facing product name is **Vellum**. The repository, deployment image, installer and server storage remain **TLDR**.

## Implemented screen structure

### Canvas

The canvas uses three floating top control groups: board and file controls; Contribute / Create / Present; and the current user, chat and share actions. The main tool rail is vertical on desktop and tablet, and becomes a horizontal dock on portrait mobile.

The floating **Pen & Style** inspector exposes pen / marker / laser modes, ink colors, stroke patterns, hand / mono font choice, size, and cursor visibility. The file browser is an independent floating panel, and Team chat remains an independent right-side dock. The zoom control is positioned at the lower-left to keep the main canvas clear.

The background picker offers plain, dotted and grid variants. Dots use a 20px rhythm and grid uses 24px. Preferences are stored locally per board.

### Dashboard

The dashboard uses the Vellum top navigation, search, workspace and recent-file sidebar, board cards, import action, and a responsive bottom navigation on mobile. Board counts, cards, and file lists are populated from the existing API.

### Project file editor

The editor retains the project-file browser and CodeMirror editor. Markdown files support Edit, Split and Preview modes. The mobile layout keeps file navigation accessible through a drawer and preserves a focused editing surface.

### Sign-in

The sign-in card follows the Vellum paper-and-dot visual language. Authentication deliberately continues to use the repository's real username/password endpoints and first-run setup flow.

### Icon loading

Material Symbols Outlined uses `display=block` and a small CSS size guard so icon ligature names (for example `folder_open`) do not flash as visible text before the font loads.

## Backend capabilities kept intact

- Username/password authentication, optional registration, first-run administrator setup and session-cookie verification.
- Persistent board rooms and multiplayer sync through the existing tldraw store.
- Project file listing, upload, folder creation, deletion, downloads and CodeMirror save.
- Room and workspace chat through the existing chat API.
- Native tldraw editing, drawing tools, undo/redo, external file drops and license behavior.

## Intentional deviations from the design exports

These remain deliberately unimplemented because the server/API does not provide the data — they must not be faked in markup without backend work first:

- **Starred / Shared collections and board badges/descriptions:** the boards API returns only `id`, `name` and `updatedAt`. Dashboard cards show the real name and Edited time only; the Collections row (“All boards”) is the sole, honest collection filter.
- **File tabs (multiple open files):** deferred follow-up. Only one file is open in the editor at a time; the file browser remains reachable from canvas and dashboard.
- **Presence stack / live collaborator avatars and “online” counts:** not shown. The canvas header shows only the signed-in user’s own avatar.
- **Activity table, invite popover, pinned comments, email/passkey/OAuth sign-in, forgot-password:** not simulated; see below.

## Explicitly not simulated

Some elements in static design exports are not backed by the current server. This UI does not fabricate Google/GitHub sign-in, password reset, email verification, collaborator invitation, live online counts, comment threads, board permissions, private workspaces, or activity history. Those require real API and data-model work before they can be presented as working features.

## Responsive behavior

The layout is tuned against the archive's target widths: desktop 1600×900 and 1440×900; tablet 768×1024 and 1024×768; mobile 390×884 and 884×390. The canvas retains access to tools, files and chat at all widths; controls reorganize into drawers and the bottom rail rather than removing capabilities.

## Validation status

The PR's GitHub Actions workflow runs the repository's existing tests, type-check/build, installer syntax check and production Docker build. A green workflow is required before merge. A manual visual comparison at the target viewport sizes is still recommended before accepting the PR.
