# 📌 Pinnwall

Self-hosted sticky-note board. One user, many boards, no database —
everything is stored as JSON on the file system.

- Boards with freely named columns, drag & drop between them
- One color per board: eight preset colors or any custom hex value
- "All boards" view that merges every board into a single board
- Password login, session cookie, no accounts to manage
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

## License

MIT — see [LICENSE](LICENSE).
