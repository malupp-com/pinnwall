# WebMCP hackathon: prior work vs. submission-period work

Pinnwall existed before this hackathon. This file records exactly what was
already there and what was added with WebMCP, as the rules require for
pre-existing projects. Everything below is verifiable with `git log`.

## Prior work — through 2026-08-21

The sticky-note board itself: boards, columns, notes, drag and drop, board
colors, the all-boards view, the password login, and the Docker/Coolify
deployment. Nothing in this list is part of the submission.

| Commit | Date | Subject |
|---|---|---|
| `6c21016` | 2026-08-21 | feat: lay notes out in 1-5 per row, stored per column |
| `b3867f1` | 2026-08-20 | feat: resizable column width stored per board |
| `cc9cd0f` | 2026-08-20 | Merge remote-tracking branch 'origin/main' |
| `1ec75f8` | 2026-08-20 | chore: point package metadata at the malupp-com/pinnwall repository |
| `4de96f1` | 2026-08-20 | Initial commit |
| `918484a` | 2026-08-20 | chore: rename the project to Pinnwall |
| `6672d2e` | 2026-08-20 | docs: prepare repository for an open-source release |
| `05476bb` | 2026-08-20 | feat: saturated 8-color palette with custom board colors |
| `4105e2c` | 2026-08-19 | feat: merge all boards into one board view |
| `7fff64c` | 2026-08-19 | feat: board-level colors and an all-boards overview |
| `eb50694` | 2026-08-19 | feat: post-it board with password login |

The last commit of the pre-existing project is `6c21016` (2026-08-21).

## Submission-period work — from 2026-08-31

Everything after `6c21016` was written for this hackathon. It turns a
single-player board into a surface a human and an agent share.

**WebMCP tool layer**

- `public/mcp.js` *(new)* — all 13 tools, registered with
  `document.modelContext.registerTool`. Resolves boards, columns and notes by
  name or by a fragment of their text, and reports the candidates when a
  reference is ambiguous.
- `public/app.js` — a `window.Pinnwall` bridge so the tools go through the same
  `fetch` helper the UI uses, inheriting the session cookie and the CSRF check.
- `public/index.html` — loads `mcp.js`.

**Human/agent attribution (so collaboration is visible on the board)**

- `server/lib/storage.js` — notes gained `author`, `agentName`, `claim` and
  `comments`; new `claimNote`, `releaseNote` and `addComment`. Notes written
  before these fields existed are normalised on read, so no data migration runs.
- `server/routes/notes.js` — `POST .../claim`, `.../release`, `.../comments`.
- `public/app.js`, `public/style.css` — agent badges, claim markers and the
  comment thread on each note, including the human's reply box.

**Live updates**

- `server/lib/events.js` *(new)* — one SSE channel per workspace, a heartbeat to
  survive proxies, and a middleware that broadcasts every successful write so a
  new endpoint cannot forget to.
- `server/index.js` — `GET /api/events`.
- `public/app.js` — `EventSource` client that coalesces bursts and defers a
  refresh while the human is typing, retrying until they stop.

**Demo mode (so judges can test concurrently)**

- `server/lib/storage.js` — `AsyncLocalStorage` workspace scoping. Without an
  active workspace every path resolves to `DATA_DIR` exactly as before, so
  existing self-hosted installs are unaffected and need no migration.
- `server/lib/demo.js` *(new)* — per-session directory, seeded with a sample board.
- `server/lib/auth.js` — the session token carries a workspace id; `DEMO_MODE`.
- `server/index.js`, `server/routes/auth.js`, `public/login.html` — the workspace
  middleware, `/api/demo`, and the prefilled password on the login page.

## Why the login was kept

The point of WebMCP here is that the agent works *inside the visitor's own
session*: no API key, no OAuth, no separate MCP server, and no credential ever
reaches the model. Dropping the login for the demo would have hidden exactly the
property the project is meant to show. Instead the demo password is published and
each visitor gets a private workspace.
