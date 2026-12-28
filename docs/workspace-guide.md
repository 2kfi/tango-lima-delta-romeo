# Workspace guide

TLDR Board combines a shared whiteboard, a room-based team chat, and a shared project file area in one visual workspace.

## Boards

The home view lists boards found by the server. Choose **New board** to create
one, or select an existing board to open it. Each board has its own persistent
SQLite-backed room.

Use the board's **Copy board link** action to share its URL with another
authenticated user on the same instance. Anyone who can sign in can currently
open any board; the URL is not a private invite or permission token.

Boards remain stored when users close their browsers or disconnect. They are
not deleted when the container restarts.

## Working on the canvas

The tldraw editor provides drawing tools, shapes, text, and canvas interaction.
The workshop toolbar adds one-tap sticky notes, named section frames, reusable
Brainstorm / Retrospective / Sprint planning layouts, Fit board, and a session
timer. Templates are created as ordinary tldraw shapes, so their contents are
saved with the board and remain editable by collaborators.

The timer currently runs locally in the facilitator's browser; it is not yet
synchronized to other participants. The background control offers three
display choices:

- **Plain** — a clean whiteboard.
- **Dots** — a dot pattern that scales with canvas zoom.
- **Grid** — a square grid with stronger major lines.

Background preferences are local to the browser and saved per board. They are
not synced as part of the shared board document, so collaborators can choose
different backgrounds while editing the same board.

## Side-by-side collaboration panels

The project file browser stays open on the left of the canvas, and the chat
stays open on the right on wide screens. On tablets and phones, both panels
become independent drawers so the canvas keeps the available screen space.
Controls use larger touch targets and the workshop toolbar can scroll
horizontally on narrow screens.

Chat is scoped to the current board, so each board has its own conversation.
The boards home has a separate **Workspace chat** for general team messages.
Messages are stored in `chat.sqlite` inside the persistent data volume and
remain available after a restart. The client checks for new messages every few
seconds; chat does not require a separate WebSocket service.

## Project explorer

The Explorer is shared across the instance's authenticated users and lives in
the left sidebar. When a board is open, each file also has an **Add to board**
action so touch users can place assets on the canvas without drag-and-drop. It supports:

- Nested folders and file browsing.
- Uploading files and creating folders.
- Deleting files and folders.
- Opening text files in the editor.
- Editing Markdown with a rendered preview.
- Dragging supported media and text files from the Explorer onto the canvas.

Changes to project files are saved on the server and remain available after
restarts. All signed-in users currently see the same project files; there are
no per-user folders or file permissions.

## Editing files

Select a text file to open it in CodeMirror. The editor loads language support
on demand for recognized file types. Markdown files offer Edit and Preview
modes, with GitHub-flavored Markdown support.

The text editor opens files up to 2 MB. Larger files can still be stored and
downloaded, but they cannot be opened in the in-browser editor.

## Accounts

The first account created through the setup flow is the administrator account.
Later accounts are members. Registration is disabled by default and can be
enabled with `ALLOW_SIGNUP=true`.

The current application does not yet include an account-management screen,
team or organization management, private workspaces, or role-based board
permissions. Treat accounts as sign-in gates for one shared workspace, not as
separate private tenants.

## Practical team workflow

A simple way to use the current feature set:

1. Create one board per topic, scene, flow, or planning area.
2. Keep reference images, notes, and project files in the Explorer.
3. Drag useful assets onto the relevant board.
4. Share the board URL with collaborators who already have accounts.
5. Use the board chat for decisions and quick feedback; use Workspace chat for general updates.
6. Use Markdown files for longer notes and the code editor for text-based project assets.

For backup and retention details, see [Data and backups](data-and-backups.md).
