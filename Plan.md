# Plan — Vellum UX/QoL fixes (from 2-agent storyboard run)

Source: Agent A (`shots2/A-*`, room `xfUrGdwOGyWKl1rCJ_OXE`) + Agent B (`shots2/B-*`) + local repro (`shots/A7b-drag-wall-stuck.png`).
Goal: fix the P0/P1 issues that block real collaborative storyboard use. No fake features.

## T1 — P0 Canvas blockers (Agent 1, worktree `fix/canvas-p0`)
**Owner files (only):** `src/client/WorkspaceApp.tsx`, `tests/` (new/updated smoke only if needed)
**Scope**
- Fix custom-shape crash: `vellum-*` shapes fail validation when created because `useSync()` store (`WorkspaceApp.tsx:~864`) is passed as `store=` while `shapeUtils` are only spread onto `<Tldraw>` (`:~1175`). Wire shape utils into the synced store/schema so `createShape` for vellum-markdown/code/web/file works.
- Fix drag-overlay stuck: `dropActive` only clears on stage `drop`/`dragleave-outside` (`:1094,:1169-1171`); clear also on window `dragend`/`drop` (capture) and `Escape`, and on `dragleave` with null `relatedTarget`. Repro was `DRAG-REPRO {wallAfterOver: True, wallAfterCancel: True}`.
- Fix username input pattern to be valid under JS `v` flag (console: `[a-zA-Z0-9_.-]{3,32}` invalid) — keep same allowed chars.
- Add visible error feedback when add-to-board fails (toast already exists; make sure failures surface).
**Acceptance**
- Adding a project file places a vellum cell (no tldraw validation crash).
- Cancelled drag (Esc / dragend / drop outside window) never leaves the overlay stuck.
- No console regex error on auth screen.
**Verify**
- `npm test && npm run typecheck && npm run build`
- Playwright smoke: insert a cell, confirm `.vellum-cell` count > 0; dispatch dragover+dragend, confirm overlay absent.

## T2 — P0 Icon ligature leak (Agent 2, worktree `fix/icon-ligatures`)
**Owner files (only):** `index.html`, `src/client/index.css`, `docs/vellum-ui-design.md` (note only)
**Scope**
- Material Symbols ligature names render as visible text (`folder_open Files`, `forum Chat`, `person_add Share`, `chat_bubble_outline Contribute`, `edit Create`, `play_arrow Present`, `grid_on`). 
- Fix font loading so icons don't flash as text: use font-display strategy + CSS guard in `index.css` (e.g. size/visibility gate until font ready, or `font-display: block`/swap choice consistent with existing styling) without breaking the Material Symbols axis settings.
- Do not touch WorkspaceApp.tsx.
**Acceptance**
- Buttons show icons (or empty glyph slot), never raw ligature words, on first paint / slow load.
- Existing icon sizing/variation settings preserved.
**Verify**
- `npm run build`
- Playwright: computed text of `.material-symbols-outlined` buttons is not rendered as visible label duplicates; screenshot check.

## T3 — P1 Auth/share/mobile trust (Agent 3, worktree `fix/auth-qol`)
**Owner files (only):** `src/server/index.ts`, `tests/auth.test.ts` (or new focused test), `README.md` (only if recovery copy needs doc pointer)
**Scope**
- Rate-limit 429 response must include a clear human message with retry-after seconds (server already returns 429; make body actionable: "Too many attempts. Try again in N seconds/minutes"). 
- Setup-token-missing state: keep honest error but include recovery path (which env var, restart) in API message; do not weaken auth.
- Do not touch WorkspaceApp.tsx or CSS.
**Acceptance**
- 429 body includes retry timing; client can display it (message field).
- Setup misconfig message gives concrete recovery step.
- Existing auth tests still pass.
**Verify**
- `npm test && npm run typecheck`

## T4 — P1 Presence/identity/mobile share (queued, after T1-T3)
**Owner files:** `src/client/WorkspaceApp.tsx` (after T1 merges)
**Scope**
- Surface collaborator presence (tldraw people/presence) honestly; no fake users.
- Make Share reachable on mobile viewport.
- Label/explain Contribute/Create/Present modes (tooltip/aria).
- Board rename affordance (real name persisted).
**Acceptance**
- Second user visible when actually connected; Share button reachable at 390px.
**Verify**
- two-browser Playwright session + mobile viewport screenshot.

## T5 — P2 QoL backlog (not parallel)
- Add-to-board success toast + placement preview (not center-only).
- "Refresh from file" for cells / clarify snapshot.
- Saved/syncing indicator.
- Chat timestamps/unread/send confidence.
- Dashboard empty-state guidance.
- Mobile landscape compact chrome.
- Storyboard templates/frames discoverability.
- Undo/redo controls sit behind the board name/header (z-index/layering bug) — make them reachable.

## T6 — UI matches reference (`screens/` + `images/`) (Agent, own worktree)
**Owner files:** `src/client/WorkspaceApp.tsx`, `src/client/workspace.css`, `src/client/index.css`, `index.html` (only as needed). No server/auth/API changes.
**References (source of truth):** `screens/` (HTML): `login*`, `tldr-studio*`, `dashboard/Dashboard.html`, `file-editor/FileEditor.html`; `images/` brand assets (`vellum_brand_lockup.jpg`, `vellum_logo_mark.jpg`).
**Scope**
- Audit current UI against the reference screens and make layout/spacing/type/color/component states match (desktop + tablet + mobile, portrait/landscape as provided).
- Use the Vellum mark/lockup from `images/` faithfully (optimize to SVG/appropriate web asset; don’t invent a different logo).
- Keep AGENTS.md guardrails: no fake collaborators/presence/activity/OAuth/reset, no `hideUi` on tldraw, keep real data, 44px targets, a11y labels/focus, reduced-motion respect.
- Fix T5-adjacent visible mismatch found during audit (undo/redo layering behind board header) if it appears in the references.
**Acceptance**
- Side-by-side: sign-in, dashboard, board, file editor match reference structure and visual treatment at the provided breakpoints.
- No regressions to auth, board sync, file editor, or tldraw tools.
**Verify**
- `npm test && npm run typecheck && npm run build`
- Playwright screenshots at reference viewports compared against `screens/` intent (document deltas).

## Merge order
T2 + T3 (disjoint) -> T1 -> T4. Rebase on main after each merge. Run full CI gate each time.
