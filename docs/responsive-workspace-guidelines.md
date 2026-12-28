# Responsive workspace and interaction guidelines

TLDR Board applies the web and iPadOS-oriented guidance from
[ehmo/platform-design-skills](https://github.com/ehmo/platform-design-skills)
(MIT) to a browser-based collaborative canvas. The native iPadOS rules are used
as interaction references; web semantics, HTML controls, and WCAG guidance
remain authoritative for this web app.

## Layout behavior

- **Wide workspaces:** keep board navigation and project files in a persistent
  left sidebar, the canvas in the center, and team chat in a right dock.
- **Tablet landscape and wide split views (961–1180 CSS px):** retain a compact
  file/board sidebar and let chat slide in from the right. This preserves the
  canvas as the primary surface without forcing a phone-style, all-drawer UI.
- **Compact and portrait widths:** retain access to files and chat through
  touch-friendly drawers and top-bar controls. No capability is removed when
  columns no longer fit.
- **Resizing:** use fluid columns and content-driven breakpoints. The workspace
  must not assume a fixed full-screen window.

## Input and accessibility

- Keep primary controls usable with touch, pointer, keyboard, and assistive
  technology. Coarse-pointer controls use 48 CSS px minimum targets.
- Provide visible keyboard focus, a skip link, labelled landmarks, and
  disclosure state for the file and chat panels.
- Ctrl/⌘ + Alt + N creates a board, Ctrl/⌘ + Alt + F opens files, and
  Ctrl/⌘ + Alt + C toggles chat. Shortcuts do not intercept typing in form
  fields or editable content.
- Escape closes chat in tablet/compact layouts and restores focus to its
  trigger; at compact widths it also closes the file drawer and restores focus.
- Project files can be dragged onto the canvas, and native file drops are
  accepted by the canvas as well as the file explorer.
- Hover is supplemental, never the only way to reveal or operate a control.
- Honor reduced-motion and increased-contrast preferences already supported
  by the workspace stylesheet.

## Review dimensions

Check the interface at 320, 560, 768, 834, 961, 1024, 1180, and 1440 CSS px,
in portrait and landscape where applicable. Also test a narrow split-view
window, touch input, keyboard-only navigation, zoomed text, reduced motion,
high contrast, and RTL direction.
