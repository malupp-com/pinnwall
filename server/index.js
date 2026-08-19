import path from 'node:path';
import { fileURLToPath } from 'node:url';

import cookieParser from 'cookie-parser';
import express from 'express';

import { initAuth, requireAuth, sameOriginOnly } from './lib/auth.js';
import { HttpError, ensureDataDir } from './lib/storage.js';
import authRoutes from './routes/auth.js';
import boardRoutes from './routes/boards.js';
import noteRoutes from './routes/notes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;

await ensureDataDir();
initAuth(); // wirft, wenn APP_PASSWORD fehlt

const app = express();
app.set('trust proxy', 1); // hinter Coolify/Traefik: echte Client-IP fuers Rate-Limit
app.disable('x-powered-by');

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(sameOriginOnly);

// --- oeffentlich: Login-Seite und was sie zum Rendern braucht ---
app.use('/api', authRoutes);
app.get('/login.html', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'login.html')));
app.get('/style.css', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'style.css')));

// --- ab hier ist alles geschuetzt ---
app.use(requireAuth);

app.get('/api/me', (req, res) => res.json({ ok: true }));
app.use('/api/boards', boardRoutes);
app.use('/api/boards', noteRoutes);

app.use(express.static(PUBLIC_DIR));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Nicht gefunden' });
  return res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// eslint-disable-next-line no-unused-vars -- Express erkennt Error-Handler an 4 Argumenten
app.use((err, req, res, next) => {
  const status = err instanceof HttpError ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Serverfehler' : err.message });
});

app.listen(PORT, () => {
  console.log(`Post-it-Board laeuft auf http://localhost:${PORT}`);
});
