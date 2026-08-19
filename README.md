# 📌 Post-it-Board

Selbstgehostetes Post-it-/Kanban-Board. Ein Nutzer, mehrere Boards, keine
Datenbank — alles liegt als JSON im Dateisystem.

## Lokal starten

```bash
APP_PASSWORD=geheim npm start
```

Dann http://localhost:3000 öffnen und mit dem Passwort anmelden.

## Konfiguration

| Variable | Pflicht | Bedeutung |
|---|---|---|
| `APP_PASSWORD` | ja | Passwort für den Login. Fehlt es, startet der Server nicht. |
| `SESSION_SECRET` | nein | Signiert die Session-Cookies. Ohne Angabe wird `data/.session-secret` erzeugt und wiederverwendet. |
| `PORT` | nein | Standard `3000`. |
| `DATA_DIR` | nein | Standard `./data`. |
| `NODE_ENV` | nein | Bei `production` bekommt das Cookie das `Secure`-Flag (setzt HTTPS voraus). |

## Zugriffsschutz

- Login-Seite mit einem gemeinsamen Passwort, Session als signiertes
  `httpOnly`-Cookie (HMAC-SHA256), 30 Tage gültig.
- Nach 5 Fehlversuchen ist die IP 15 Minuten gesperrt.
- Alle Routen außer `/api/login`, `/login.html` und `/style.css` sind geschützt.
- Schreibende Requests müssen vom eigenen Origin kommen (CSRF).

Das Session-Secret liegt im `data/`-Volume, damit Anmeldungen einen Redeploy
überleben. Wird das Volume gelöscht (oder `SESSION_SECRET` geändert), müssen sich
alle Geräte neu anmelden.

## Docker

```bash
echo "APP_PASSWORD=geheim" > .env && docker compose up --build
```

## Coolify

1. Neue Anwendung vom Typ **Dockerfile**, Repo verbinden.
2. Environment Variable `APP_PASSWORD` setzen (und optional `SESSION_SECRET`,
   z.B. `openssl rand -hex 32`).
3. **Persistent Volume** auf `/app/data` mounten — ohne das sind nach jedem
   Redeploy alle Notizen weg.
4. `NODE_ENV=production` setzen, sobald die Domain per HTTPS läuft.

## Datenablage

```
data/
  boards.json                  [{ id, name, color, order, createdAt }]
  board-<boardId>/
    columns.json               [{ id, name, order }]
    notes/
      note-<uuid>.json         { id, column, text, position, createdAt, updatedAt }
```

Ein Backup ist ein Kopieren des `data/`-Ordners. Wer Historie will, kann darin
ein `git init` machen und regelmäßig committen.

## API

Alles unter `/api`, JSON, Session-Cookie nötig.

| Methode | Pfad |
|---|---|
| POST | `/api/login`, `/api/logout` |
| GET | `/api/me` |
| GET, POST | `/api/boards` |
| GET | `/api/boards/overview` (alle Boards samt Spalten und Notizen) |
| GET, PATCH, DELETE | `/api/boards/:boardId` |
| POST | `/api/boards/:boardId/columns` |
| PATCH, DELETE | `/api/boards/:boardId/columns/:columnId` |
| GET, POST | `/api/boards/:boardId/notes` |
| PATCH, DELETE | `/api/boards/:boardId/notes/:noteId` |

Eine Spalte lässt sich nur löschen, wenn sie leer ist (sonst `409`).

## Bedienung

- **Alle Boards**: erster Eintrag in der Sidebar — sieht aus wie ein normales
  Board, enthält aber die Notizen aller Boards. Spalten mit gleichem Namen
  werden zu einer zusammengelegt, jede Notiz trägt die Farbe ihres Boards und
  dessen Namen als kleines Label. Text bearbeiten, verschieben und löschen geht
  dort genauso; Spalten anlegen/umbenennen/löschen und neue Notizen nur im
  einzelnen Board (sonst wäre das Zielboard mehrdeutig). Verschiebt man eine
  Notiz in eine Spalte, die ihr Board nicht hat, ist der Eintrag gesperrt.
- Notiz anlegen: `+` in der Spaltenkopfzeile.
- Text bearbeiten: auf die Notiz klicken; `Cmd/Ctrl+Enter` oder Klick daneben
  speichert, `Esc` verwirft.
- Farbe: gehört zum **Board**, nicht zur einzelnen Notiz. Beim Anlegen wählen
  oder später über „Bearbeiten" ändern — alle Notizen des Boards ziehen mit.
- Verschieben: Drag & Drop am Desktop, `⋯` → Zielspalte auf dem Handy
  (HTML5-Drag & Drop funktioniert auf iOS nicht).
- Spalte umbenennen: auf den Spaltennamen klicken.
