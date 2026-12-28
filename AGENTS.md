# AGENTS.md — TLDR Studio Brand, Design & Motion Guidelines

## Brand Identity & Product Context
- **Product Name:** **TLDR Studio** (*Tango Lima Delta Romeo*) — a calm, high-craft collaborative whiteboard and project hub for product and design teams.
- **Brand Mark:** `TL` monogram set in **Doto** dot-matrix inside a deep forest-green (`#1F3626`) rounded badge.
- **Workspace Metaphor:** Warm stone paper canvas (`#FAF9F6`) with switchable dot (`20px`) and grid (`24px`) backgrounds, paired with floating Mural-inspired control pills, a dark vertical/bottom tool rail (`#30312F`), and a tldraw-inspired contextual `Pen & Style` inspector.
- **Core Entities:** Active workspace user `arkan`, collaborators `maya` and `sam` (live multiplayer cursors + `Invite people` popover), boards `Board N6zJ2k` and `Board Z91dAy`, project file `whisker_hearth_boutique_catalog.pdf`, pinned comment threads, and collapsible `Team chat`.
- **Supported Viewports:** Desktop (`16:9` `1600×900`, `16:10` `1440×900`), Tablet (`768×1024` portrait, `1024×768` landscape), and Mobile (`390×884` portrait, `884×390` landscape).

## Color System & Surface Polarity
- **Aesthetic Polarity:** Light-mode first on warm stone paper neutrals (`#FAF9F6`), anchored by deep forest green. No glassmorphism, backdrop blur, or decorative gradients.
- **Primary & Accent Tokens (Light):**
  - `light-primary`: `#092112` (`on-primary`: `#FFFFFF`) — Primary hover/pressed emphasis.
  - `light-primary-container`: `#1F3626` (`on-primary-container`: `#CEE9D2`) — Primary CTAs, active mode pill, active tool highlight, and forest ink.
  - `light-secondary`: `#576158` (`secondary-container`: `#D8E2D7`, `on-secondary-container`: `#29332B`) — Sticky notes, active toggles, and secondary badges.
  - `light-tertiary-container`: `#47292D` (`on-tertiary-container`: `#FFD9DD`) — Secondary collaborator cursor (`sam`).
  - `light-error`: `#BA1A1A` (`error-container`: `#FFDAD6`) — Destructive actions and coral ink swatch.
- **Neutral Surface Ladder (Light):**
  - `light-surface` / `light-background`: `#FAF9F6` — Main canvas ground.
  - `light-surface-container-lowest`: `#FFFFFF` — Floating pills, inspectors, modals, and auth cards.
  - `light-surface-container-low`: `#F5F3F0` — Segmented control wells and input backgrounds.
  - `light-surface-container`: `#EFEEEB` — Subtle hover fills.
  - `light-surface-container-highest`: `#E3E2DF` — Grid lines and recessed dividers.
  - `light-inverse-surface`: `#30312F` (`inverse-on-surface`: `#F2F1ED`) — Dark floating tool rail and expanding tooltip labels.
- **Text & Border Tokens (Light):**
  - `light-on-surface`: `#1B1C1A` — Primary text.
  - `light-on-surface-variant`: `#424843` — Secondary/muted labels (always use instead of `outline` on light surfaces to maintain WCAG AA contrast).
  - `light-outline-variant`: `#C2C8C1` — Hairline pill/card borders and canvas dots.
- **Dark Mode Tokens (Reserved for Dark Theme Pass):**
  - `dark-surface`: `#121412`, `dark-surface-container-lowest`: `#0D0F0D`, `dark-primary`: `#B2CDB7`, `dark-on-surface`: `#E3E2DF`.

## Typography & Canvas Voice
- **UI Chrome (`Inter`):** Apple-inspired neo-grotesque clarity for navigation pills, buttons, inputs, and team chat (`title-md`, `title-sm`, `body-md`, `body-sm`, `label-lg`, `label-md`, `label-sm`).
- **Dot-Matrix Identity (`Doto`):** Signature technical display font for frame headers (`01 / WHISKER & HEARTH`), `TL` monogram, `LIVE` / `2 ONLINE` badges, and tabular zoom readouts (`81%`).
- **Handwritten Canvas (`Shantell Sans`):** Expressive hand-drawn script (Google Fonts match for *Excalifont*) used for canvas sticky notes, sketch callouts, and subtle footer annotations.

## UI Craft, Layout & Anti-Slop Rules
- **Visual hierarchy first:** Surface the single primary metric, title, or state before secondary metadata.
- **8-point spacing grid:** Use consistent 8px spacing multiples across sections, cards, and toolbars. Never mix arbitrary gaps (e.g., 32px in one panel and 8px in an adjacent panel).
- **Constrained type scale:** Limit views to ~4 intentional font sizes rather than scattering ad-hoc sizes, weights, and colors.
- **Restrained color & depth:** Avoid default/generic purple gradients and loud chrome. Use neutral surfaces with intentional accents, subtle ambient lighting, full-bleed hero media where appropriate, and translucent layered surfaces for overlaid details. The current native identity still prohibits glass, blur and decorative gradients.
- **No filler or duplicated chrome:** Omit oversized welcome banners and cut redundant KPI rows when the same metric is already prominently visible in the main view.
- **Action placement & clarity:** Keep primary actions accessible near the top of the view. Use hover labels to clarify context where helpful (e.g., specifying which month/item an action applies to).
- **Grouping & navigation:** Group related cards together and give distinct categories their own breathing room. Prefer lighter top navigation over heavy sidebars where it simplifies hierarchy and reclaims space.
- **Data polish:** Include meaningful detail in charts/graphs, visually stack grouped cards when helpful, and use recognizable logos/icons instead of generic placeholders.

## Motion & Micro-Interaction Guidelines
- **Button press feedback:** Scale buttons down slightly on press and return smoothly on release. Use Rune's native `.press_scale` and a short non-overshooting `.press_motion`.
- **Sliding tab indicator:** Animate the active tab highlight across tabs with one stable `.matched(...).matched_in_place()` element.
- **Animated number counters:** Count values smoothly when they change. Use keyed digit transitions and animate the counter's layout width; retain tabular alignment.
- **Origin-anchored expansion:** Expand cards and panels from their original position so users retain spatial context. Use Rune's `.origin`, anchored overlays and short transitions.
- **Pointer polish (subtle, desktop):** Use small hover feedback on actionable cards where it improves affordance. Do not add cursor-tracking spotlights or magnetic movement where it competes with artwork or reduces precision.
- **Icon morphing:** Transition disclosure icons and toggle glyphs between states instead of hard-swapping them.
- **Expanding icon buttons:** Reveal a readable label on hover or keyboard focus for compact icon-only controls.
- **Directional slide transitions:** Move forward navigation in from the right and backward navigation in from the left. Keep the scroll viewport stable and animate only the route surface.
- **Animated sorting & reflow:** Animate existing items into their new positions when sorting or filtering. Keep stable keys so motion can be interrupted and retargeted.
- **Fluid drag-and-drop:** If a real drag-reorder operation exists, move surrounding items smoothly out of the way while dragging. Do not invent drag controls for a collection that has no reorder interaction.
- **Interruptible animations:** Ensure transitions reverse cleanly mid-flight when user input changes direction. Prefer proportional tweens or retargetable springs.
- **Animated undo:** If an operation has a real undo action, animate the removed item out and restore it to its exact previous position. Do not present undo UI for operations that cannot be reversed.
