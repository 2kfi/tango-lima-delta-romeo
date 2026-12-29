# AGENTS.md — Vellum (TLDR) UI, Design & Interaction Guidelines

## Product and repository identity

- **User-facing product name:** **Vellum**. The supplied design backup uses Vellum wordmark and paper-and-pen brand mark across the sign-in, dashboard, editor, and canvas screens.
- **Repository / deployment identity:** **TLDR** (*Tango Lima Delta Romeo*). Keep existing repository name, Docker image, installer directory (`~/TLDR`), server routes, environment variables, and persistent-volume identifiers unless a task explicitly changes them.
- **Brand mark:** folded sheet with a pen stroke and a small terracotta accent, on a deep botanical-green rounded tile. Wordmark uses **Doto**.
- **Product feel:** thoughtful, crafted, quiet, paper-first creative workspace. Do not turn it into a generic SaaS dashboard or add decorative gradients/glassmorphism.

## Design source and screens

The current UI is implemented from the user-supplied `stitch_ui_redesign_project.zip` backup. Its HTML screen exports and `tldr_workspace_design_system.md` plus `agents.md_ui_craft_motion_guidelines.md` are the visual source of truth for this pass.

Target screen set:

- Desktop canvas: 16:9 at 1600×900 and 16:10 at 1440×900.
- Tablet canvas: portrait 768×1024 and landscape 1024×768.
- Mobile canvas: portrait 390×884 and landscape 884×390.
- Desktop sign-in, dashboard, and project file editor; responsive sign-in and dashboard layouts.

The app's UI should follow the Vellum designs, but implementation must remain honest about backend capabilities. Do not render fake online counts, activity feed events, comment threads, OAuth providers, password reset, invitations, or access controls unless real server functionality is added. Existing authentication is username/password (plus first-run setup token); do not replace it with email or social login without implementing the server flow.

## Color tokens

| Token | Value | Use |
| --- | --- | --- |
| Primary / botanical | `#143D2B` | Primary actions, wordmark, selected states |
| Primary hover | `#0B281B` | Hover / pressed state |
| Terracotta accent | `#D95D39` | Small identity accent and restrained highlights |
| Vellum / canvas | `#FAF9F6` | Main canvas and paper background |
| Paper | `#FFFFFF` | Panels, pills, inspectors, cards |
| Paper low | `#F5F3F0` | Inputs and recessed surfaces |
| Paper container | `#EFEEEB` | Quiet hover / segmented surface |
| Secondary ink | `#576158` | Supporting labels and secondary controls |
| Secondary container | `#D8E2D7` | Selected surfaces and muted emphasis |
| Outline | `#C2C8C1` | Hairline borders and separators |
| Inverse / toolbar | `#30312F` | Floating dark tool rail |
| Inverse text | `#F2F1ED` | Icons and labels on the dark rail |

Keep the interface light-mode first. Avoid glass, backdrop blur, gradients, harsh shadows, and generic purple accents. Maintain WCAG AA contrast for text and icon controls.

## Typography

- **Inter:** navigation, controls, input labels, file/chat content, and body copy.
- **Doto:** Vellum wordmark, section labels and small tabular/technical readouts.
- **Shantell Sans:** handwritten canvas notes and selected sketch annotations.
- **Material Symbols Outlined:** consistent interface icons. Keep labels available for assistive technology and keyboard focus.

Use a compact intentional type scale. The 8px spacing rhythm is the default; a 4px sub-grid is acceptable for dense icon groups.

## Canvas shell and interaction

- Three floating header groups: board switcher / files / undo-redo / background controls; Contribute / Create / Present; signed-in user / Chat / Share.
- Keep tldraw's native UI enabled in `BoardEditor` (do not pass `hideUi`). Its SDK `Toolbar` owns the responsive tool rail and built-in overflow menu; its `StylePanel` owns color, opacity, fill, stroke, font, and size controls; its `QuickActions` owns contextual selection actions.
- Do not recreate tldraw's built-in tool, style, or selection controls with parallel React components. Use `components` slots to hide only SDK panels replaced by the Vellum header or custom zoom controls.
- Keep the Vellum-specific Section / Templates / Timer actions separate from the SDK toolbar.
- Canvas background modes: plain, 20px dots, and 24px grid; the preference is per board and stored locally.
- Desktop file browser and Team chat are independent floating side panels. Chat may become a drawer on tablet/mobile. File browser remains reachable on all viewports.
- Keep the zoom controls reachable without obscuring canvas content.
- Preserve actual tldraw undo/redo, drawing tools, selection, drop-to-canvas, board persistence, multiplayer sync, and license behavior.
- Do not introduce drag handles where no reorder action exists. Buttons should provide visible focus and press/hover feedback without reducing precision.

## Dashboard and file editor

- Dashboard: Vellum top navigation, search, a left workspace/collection/recent-file column, board cards, recent project files, and mobile bottom navigation.
- Use actual board and file records for counts and lists. Do not fabricate activity, collaborator presence, favorites, or online status when the backend does not provide that data.
- File editor: project-file browser, breadcrumb/path, file mode controls, editor, and save state. Markdown supports Edit / Split / Preview. Keep CodeMirror and file APIs; do not fake successful saves.
- Mobile layouts should prioritize the file content and use touch-friendly drawers for navigation.

## Authentication and product boundaries

- Preserve existing username/password login and registration behavior, first-run administrator setup, setup token, and post-login cookie verification.
- Do not display Google/GitHub sign-in, forgotten-password actions, email verification, or recovery links until server endpoints and policies exist.
- Keep the tldraw license disclosure behavior for local/keyless development and production HTTPS.

## Accessibility, responsiveness and motion

- Test at 320, 390, 560, 699, 768, 884, 961, 1024, 1180, 1440, and 1600 CSS pixels, including portrait/landscape and narrow split-view layouts.
- Touch targets should be at least 44 CSS pixels on coarse pointers. Hover is supplementary, never the only way to reveal or operate a control.
- Provide semantic landmarks, labels, `aria-pressed` / `aria-expanded` state, visible keyboard focus, and Escape behavior for drawers/popovers.
- Respect reduced-motion and increased-contrast settings.
- Use short, origin-aware, interruptible transitions. Do not add bouncy motion, cursor-tracking spotlights, or magnetic movement around artwork.
- Animate reflow only for real sorting/filtering/reordering. Preserve stable keys and allow transitions to reverse cleanly.
