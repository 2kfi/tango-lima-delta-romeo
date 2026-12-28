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
