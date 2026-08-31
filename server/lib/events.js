import { currentWorkspace } from './storage.js';

/**
 * One channel per workspace: a demo session must only ever see its own board
 * change, and the self-hosted case has exactly one channel.
 */
const channels = new Map(); // workspace dir -> Set<res>

// Proxies drop a stream that stays quiet; a comment line every 25s keeps it warm.
const HEARTBEAT_MS = 25_000;

function channel(key) {
  let set = channels.get(key);
  if (!set) {
    set = new Set();
    channels.set(key, set);
  }
  return set;
}

export function subscribe(req, res) {
  const key = currentWorkspace();

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // nginx: do not buffer the stream
  });
  res.write(': connected\n\n');
  res.flushHeaders?.();

  const subscribers = channel(key);
  subscribers.add(res);

  const beat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

  req.on('close', () => {
    clearInterval(beat);
    subscribers.delete(res);
    if (subscribers.size === 0) channels.delete(key);
  });
}

/** Fan a change out to every open tab of one workspace. */
export function emitTo(key, event) {
  const subscribers = channels.get(key);
  if (!subscribers?.size) return;

  const frame = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of subscribers) {
    res.write(frame);
  }
}

/**
 * Announces every successful write below the mounted path. Sitting in front of
 * the routes means a new endpoint cannot forget to notify the other tabs.
 *
 * The workspace is read up front and closed over: by the time 'finish' fires
 * the request's async context is no longer guaranteed to be active.
 */
export function broadcastWrites(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();

  const key = currentWorkspace();
  const actor = req.get('x-client-id') || null;

  res.on('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    emitTo(key, { type: 'change', actor, at: Date.now() });
  });

  next();
}
