import fs from 'node:fs/promises';
import path from 'node:path';

import {
  DATA_DIR,
  createBoard,
  createNote,
  ensureDataDir,
  runInWorkspace,
} from './storage.js';

const WORKSPACES_DIR = path.join(DATA_DIR, 'ws');

/**
 * Something for the agent to actually work on: a few notes that are vague,
 * oversized or duplicated, so "tidy this board up" has a visible result.
 */
const SEED = {
  name: 'Launch week',
  color: 'yellow',
  notes: [
    ['todo', 'Write the launch announcement'],
    ['todo', 'Ship pricing page, update the FAQ, brief support, and schedule the newsletter'],
    ['todo', 'Announcement post for launch'],
    ['todo', 'Check analytics'],
    ['todo', 'Renew the TLS certificate before it expires'],
    ['doing', 'Migrate the staging database'],
    ['doing', 'Record the demo video'],
    ['done', 'Freeze the release branch'],
  ],
};

export function workspaceDir(id) {
  return path.join(WORKSPACES_DIR, id);
}

/** Fresh directory + seeded board. Safe to call twice - existing data wins. */
async function seed() {
  await ensureDataDir();
  const board = await createBoard({ name: SEED.name, color: SEED.color });
  for (const [column, text] of SEED.notes) {
    await createNote(board.id, { column, text });
  }
}

/**
 * Runs `fn` with the workspace active, seeding it the first time it is used.
 * The marker file - not the directory - decides, so a crash mid-seed retries.
 */
export async function withWorkspace(id, fn) {
  const dir = workspaceDir(id);
  const marker = path.join(dir, '.seeded');

  return runInWorkspace(dir, async () => {
    try {
      await fs.access(marker);
    } catch {
      await fs.mkdir(dir, { recursive: true });
      await seed();
      await fs.writeFile(marker, new Date().toISOString(), 'utf8');
    }
    return fn();
  });
}
