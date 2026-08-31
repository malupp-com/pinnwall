# 📌 Pinnwall

Self-hosted sticky-note board. One user, many boards, no database —
everything is stored as JSON on the file system.

- Boards with freely named columns, drag & drop between them
- One color per board: eight preset colors or any custom hex value
- "All boards" view that merges every board into a single board
- Password login, session cookie, no accounts to manage
- **WebMCP tools**: an AI agent in the browser can read and rearrange the
  board through the same session as the person using it - see [WebMCP](#webmcp)
- Notes record whether a human or an agent wrote them, can be claimed while
  someone works on them, and carry a comment thread
- Live updates over SSE - every open tab follows along
- Runs from a single container, data lives in one mounted directory

## Quick start

```bash
APP_PASSWORD=secret npm start
```

Open http://localhost:3000 and sign in with that password.

## Configuration

| Variable | Required | Meaning |
|---|---|---|
| `APP_PASSWORD` | yes | Login password. Without it the server refuses to start. |
| `SESSION_SECRET` | no | Signs the session cookies. If unset, `data/.session-secret` is generated and reused. |
| `PORT` | no | Defaults to `3000`. |
| `DATA_DIR` | no | Defaults to `./data`. |
| `NODE_ENV` | no | With `production` the cookie gets the `Secure` flag (requires HTTPS). |
| `DEMO_MODE` | no | `1` turns the instance into a public demo: every login gets its own workspace below `DATA_DIR/ws/`, seeded with a sample board, and the login page prefills `APP_PASSWORD`. **Only set this on a throwaway instance** - it publishes the password at `/api/demo`. |

## Docker

```bash
echo "APP_PASSWORD=secret" > .env && docker compose up --build
```

The compose file mounts `./data` into the container, so notes survive a
rebuild.

## Coolify

1. New application of type **Dockerfile**, connect this repository.
2. Set the environment variable `APP_PASSWORD` (and optionally
   `SESSION_SECRET`, e.g. `openssl rand -hex 32`).
3. Mount a **persistent volume** at `/app/data` — without it every redeploy
   wipes all notes.
4. Set `NODE_ENV=production` once the domain is served over HTTPS.

Port `3000` is exposed and the image ships a `HEALTHCHECK` against
`/login.html`, which Coolify picks up as the container health status. The
server trusts one proxy hop, so the rate limit sees the real client IP behind
Traefik.

## Security

- Login page with a single shared password, session stored in a signed
  `httpOnly` cookie (HMAC-SHA256), valid for 30 days.
- After 5 failed attempts an IP is locked out for 15 minutes.
- Every route except `/api/login`, `/login.html` and `/style.css` requires a
  session.
- Writing requests must come from the same origin (CSRF).

The session secret lives in the `data/` volume so logins survive a redeploy.
Deleting the volume (or changing `SESSION_SECRET`) signs every device out.

## Data layout

```
data/
  boards.json                  [{ id, name, color, order, createdAt }]
  board-<boardId>/
    columns.json               [{ id, name, order, noteColumns }]
    notes/
      note-<uuid>.json         { id, column, text, position, createdAt, updatedAt }
```

A backup is a copy of the `data/` directory. For history, run `git init`
inside it and commit regularly.

## API

Everything lives under `/api`, speaks JSON and needs the session cookie.

| Method | Path |
|---|---|
| POST | `/api/login`, `/api/logout` |
| GET | `/api/me` |
| GET, POST | `/api/boards` |
| GET | `/api/boards/overview` (all boards including columns and notes) |
| GET, PATCH, DELETE | `/api/boards/:boardId` |
| POST | `/api/boards/:boardId/columns` |
| PATCH, DELETE | `/api/boards/:boardId/columns/:columnId` |
| GET, POST | `/api/boards/:boardId/notes` |
| PATCH, DELETE | `/api/boards/:boardId/notes/:noteId` |
| POST | `/api/boards/:boardId/notes/:noteId/claim`, `.../release` |
| POST | `/api/boards/:boardId/notes/:noteId/comments` |
| GET | `/api/events` (Server-Sent Events: one `change` frame per write) |

A column can only be deleted while it is empty (otherwise `409`).

## Usage

- **All boards**: first entry in the sidebar — looks like a normal board but
  contains the notes of every board. Columns with the same name are merged,
  each note carries its board's color and shows the board name as a small
  label. Editing text, moving and deleting work there as well; creating,
  renaming and deleting columns and adding notes only work inside a single
  board (otherwise the target board would be ambiguous). Moving a note into a
  column its board does not have is blocked.
- Add a note: `+` in the column header.
- Edit text: click the note; `Cmd/Ctrl+Enter` or a click outside saves, `Esc`
  discards.
- Color: belongs to the **board**, not to a single note. Pick one of the eight
  presets or a custom color via the 🎨 swatch when creating the board, or
  change it later through "Edit" — every note of that board follows. Dark
  custom colors automatically switch the note to light text.
- Move: drag & drop on desktop, `⋯` → target column on mobile (HTML5 drag &
  drop does not work on iOS).
- Rename a column: click its name.
- Notes per row: the `1×` … `5×` picker in the column header lays the notes of
  that column out next to each other instead of below one another; the column
  grows with it. The setting is stored per column in `columns.json`. In the
  all-boards view a merged column starts with the widest layout of its boards
  and changes are kept in the browser's localStorage (its columns belong to
  several boards at once).

## WebMCP

Pinnwall registers a set of [WebMCP](https://github.com/webmachinelearning/webmcp)
tools on the board page, so an AI agent running in the browser can work on the
board directly instead of guessing at the UI from a screenshot.

Open the board in a browser that supports WebMCP - the ChatGPT desktop app's
in-app browser, or Google Chrome 149+ with `chrome://flags/#enable-webmcp-testing`
enabled - and the agent can use them. In any other browser nothing changes:
[public/mcp.js](public/mcp.js) feature-detects and stays out of the way.

Every tool is registered the same way:

```js
document.modelContext.registerTool({
  name: "create_note",
  description: "Add a sticky note to a column. The note is marked as written by an agent.",
  inputSchema: {
    type: "object",
    properties: {
      text:   { type: "string", description: "The note text." },
      column: { type: "string", description: "Column name or id." },
    },
    required: ["text"],
  },
  execute: async ({ text, column }) => { /* calls the same /api/... the UI calls */ },
});
```

### The tools

| Tool | What it does |
|---|---|
| `list_boards`, `get_board` | Read the board, including who wrote, claimed or commented on each note |
| `create_note`, `update_note`, `move_note`, `delete_note` | Edit notes; anything the agent creates is stamped as agent-written |
| `claim_note`, `release_note` | Announce which note is being worked on right now |
| `comment_on_note` | Report back on a note, where the human can answer |
| `create_board`, `create_column`, `rename_column` | Change the structure of the board |
| `focus_board` | Switch the board on the human's screen - no write, just their view |

Tools take names, not just ids: `move_note({ note: "brief support", column: "Done" })`
resolves the note by a fragment of its text and the column by its name, and says
which candidates it found when a reference is ambiguous.

### How it works

`execute` runs **inside the page**, and calls the same `/api/...` endpoints the
buttons do, through the same `fetch` helper. Three things follow from that:

- **No second credential.** The agent inherits the visitor's session cookie. There
  is no API key to issue, no OAuth flow, no MCP server to deploy and connect. The
  agent can do exactly what the signed-in person can do, and nothing more.
- **Server-side rules still apply.** The same-origin CSRF check, the id
  validation and every `409`/`400` from [server/lib/storage.js](server/lib/storage.js)
  apply to an agent exactly as they do to a click.
- **Access ends with the tab.** Nothing is granted permanently. Close the page and
  the tools are gone.

Because writes are broadcast over `/api/events`, a person watching the board on a
phone sees the agent's changes appear as they happen.

## License

MIT — see [LICENSE](LICENSE).
