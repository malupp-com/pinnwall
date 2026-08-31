import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, 'data');

/**
 * Demo deployments give every session its own directory below DATA_DIR so that
 * concurrent visitors do not share a board. Without an active workspace - the
 * normal self-hosted case - every path falls back to DATA_DIR unchanged.
 */
const workspace = new AsyncLocalStorage();

export function runInWorkspace(dir, fn) {
  return workspace.run(dir, fn);
}

export function currentWorkspace() {
  return workspace.getStore() ?? DATA_DIR;
}

function dataDir() {
  return workspace.getStore() ?? DATA_DIR;
}

function boardsFile() {
  return path.join(dataDir(), 'boards.json');
}

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export const COLORS = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green'];

// A board carries either a name from COLORS or its own hex value.
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isColor(value) {
  return typeof value === 'string' && (COLORS.includes(value) || HEX_RE.test(value));
}

function normalizeColor(value, fallback) {
  if (!isColor(value)) return fallback;
  return HEX_RE.test(value) ? value.toLowerCase() : value;
}

// How many notes sit next to each other in a column - chosen in the UI and
// stored per column.
export const DEFAULT_NOTE_COLUMNS = 1;
const MAX_NOTE_COLUMNS = 5;

function normalizeNoteColumns(value, fallback) {
  const count = Math.round(Number(value));
  if (!Number.isFinite(count)) return fallback;
  return Math.max(1, Math.min(MAX_NOTE_COLUMNS, count));
}

const DEFAULT_COLUMNS = [
  { id: 'todo', name: 'To do', order: 0, noteColumns: DEFAULT_NOTE_COLUMNS },
  { id: 'doing', name: 'In progress', order: 1, noteColumns: DEFAULT_NOTE_COLUMNS },
  { id: 'done', name: 'Done', order: 2, noteColumns: DEFAULT_NOTE_COLUMNS },
];

/** Error carrying an HTTP status so routes only have to rethrow. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * IDs end up in file paths. path.join alone does not protect against '..',
 * hence the strict allow list here.
 */
export function assertId(id, label = 'id') {
  if (typeof id !== 'string' || !ID_RE.test(id)) {
    throw new HttpError(400, `Invalid ${label}`);
  }
  return id;
}

/** Write to .tmp first, then rename - no half-written JSON on a crash. */
async function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function ensureDataDir() {
  await fs.mkdir(dataDir(), { recursive: true });
  try {
    await fs.access(boardsFile());
  } catch {
    await writeJson(boardsFile(), []);
  }
}

function boardDir(boardId) {
  return path.join(dataDir(), `board-${assertId(boardId, 'boardId')}`);
}

function notesDir(boardId) {
  return path.join(boardDir(boardId), 'notes');
}

function noteFile(boardId, noteId) {
  return path.join(notesDir(boardId), `${assertId(noteId, 'noteId')}.json`);
}

/* ------------------------------- Boards -------------------------------- */

export async function listBoards() {
  const boards = await readJson(boardsFile(), []);
  return boards.sort((a, b) => a.order - b.order);
}

async function saveBoards(boards) {
  await writeJson(boardsFile(), boards);
}

export async function getBoard(boardId) {
  const board = (await listBoards()).find((b) => b.id === boardId);
  if (!board) throw new HttpError(404, 'Board not found');
  return board;
}

export async function createBoard({ name, color }) {
  const boards = await listBoards();
  const board = {
    id: randomUUID(),
    name: String(name || 'New board').slice(0, 100),
    color: normalizeColor(color, 'yellow'),
    order: boards.length,
    createdAt: new Date().toISOString(),
  };
  boards.push(board);

  await fs.mkdir(notesDir(board.id), { recursive: true });
  await writeJson(path.join(boardDir(board.id), 'columns.json'), DEFAULT_COLUMNS);
  await saveBoards(boards);
  return board;
}

export async function updateBoard(boardId, patch) {
  const boards = await listBoards();
  const board = boards.find((b) => b.id === boardId);
  if (!board) throw new HttpError(404, 'Board not found');

  if (patch.name !== undefined) board.name = String(patch.name).slice(0, 100);
  if (patch.color !== undefined && isColor(patch.color)) board.color = normalizeColor(patch.color, board.color);
  await saveBoards(boards);
  return board;
}

export async function deleteBoard(boardId) {
  const boards = await listBoards();
  const idx = boards.findIndex((b) => b.id === boardId);
  if (idx === -1) throw new HttpError(404, 'Board not found');

  await fs.rm(boardDir(boardId), { recursive: true, force: true });
  boards.splice(idx, 1);
  boards.forEach((b, i) => { b.order = i; });
  await saveBoards(boards);
}

/* ------------------------------- Columns ------------------------------- */

export async function listColumns(boardId) {
  await getBoard(boardId);
  const columns = await readJson(path.join(boardDir(boardId), 'columns.json'), []);
  return columns.sort((a, b) => a.order - b.order);
}

async function saveColumns(boardId, columns) {
  await writeJson(path.join(boardDir(boardId), 'columns.json'), columns);
}

export async function createColumn(boardId, { name }) {
  const columns = await listColumns(boardId);
  const column = {
    id: randomUUID(),
    name: String(name || 'New column').slice(0, 60),
    order: columns.length,
    noteColumns: DEFAULT_NOTE_COLUMNS,
  };
  columns.push(column);
  await saveColumns(boardId, columns);
  return column;
}

export async function updateColumn(boardId, columnId, patch) {
  assertId(columnId, 'columnId');
  const columns = await listColumns(boardId);
  const column = columns.find((c) => c.id === columnId);
  if (!column) throw new HttpError(404, 'Column not found');

  if (patch.name !== undefined) column.name = String(patch.name).slice(0, 60);
  if (patch.noteColumns !== undefined) {
    column.noteColumns = normalizeNoteColumns(patch.noteColumns, column.noteColumns ?? DEFAULT_NOTE_COLUMNS);
  }

  if (patch.order !== undefined) {
    const target = Math.max(0, Math.min(columns.length - 1, Number(patch.order) || 0));
    const rest = columns.filter((c) => c.id !== columnId);
    rest.splice(target, 0, column);
    rest.forEach((c, i) => { c.order = i; });
    await saveColumns(boardId, rest);
    return column;
  }

  await saveColumns(boardId, columns);
  return column;
}

export async function deleteColumn(boardId, columnId) {
  assertId(columnId, 'columnId');
  const columns = await listColumns(boardId);
  const idx = columns.findIndex((c) => c.id === columnId);
  if (idx === -1) throw new HttpError(404, 'Column not found');

  const notes = await listNotes(boardId);
  if (notes.some((n) => n.column === columnId)) {
    throw new HttpError(409, 'Column is not empty - move or delete its notes first');
  }

  columns.splice(idx, 1);
  columns.forEach((c, i) => { c.order = i; });
  await saveColumns(boardId, columns);
}

/* -------------------------------- Notes -------------------------------- */

export async function listNotes(boardId) {
  const dir = notesDir(boardId);
  let files;
  try {
    files = await fs.readdir(dir);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }

  const notes = await Promise.all(
    files
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(dir, f), null)),
  );
  return notes
    .filter(Boolean)
    .map(normalizeNote)
    .sort((a, b) => a.position - b.position);
}

async function saveNote(boardId, note) {
  await writeJson(noteFile(boardId, note.id), note);
}

/* --- Who did what: notes remember whether a human or an agent touched them --- */

export const AUTHORS = ['human', 'agent'];
const MAX_COMMENTS = 50;

function normalizeAuthor(value, fallback = 'human') {
  return AUTHORS.includes(value) ? value : fallback;
}

function normalizeAgentName(value) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 60) : null;
}

/**
 * Notes written before the agent fields existed simply lack them, so every read
 * fills in the defaults instead of migrating the files on disk.
 */
function normalizeNote(note) {
  return {
    ...note,
    author: normalizeAuthor(note.author),
    agentName: normalizeAgentName(note.agentName),
    claim: note.claim && typeof note.claim.by === 'string' ? note.claim : null,
    comments: Array.isArray(note.comments) ? note.comments : [],
  };
}

// Notes carry no color of their own - the color comes from the board.
export async function createNote(boardId, { column, text, author, agentName }) {
  const columns = await listColumns(boardId);
  const target = columns.find((c) => c.id === column) || columns[0];
  if (!target) throw new HttpError(400, 'Board has no columns');

  const inColumn = (await listNotes(boardId)).filter((n) => n.column === target.id);
  const now = new Date().toISOString();
  const note = {
    id: `note-${randomUUID()}`,
    column: target.id,
    text: String(text ?? '').slice(0, 5000),
    position: inColumn.length,
    createdAt: now,
    updatedAt: now,
    author: normalizeAuthor(author),
    agentName: normalizeAgentName(agentName),
    claim: null,
    comments: [],
  };
  await fs.mkdir(notesDir(boardId), { recursive: true });
  await saveNote(boardId, note);
  return note;
}

export async function updateNote(boardId, noteId, patch) {
  const notes = await listNotes(boardId);
  const note = notes.find((n) => n.id === noteId);
  if (!note) throw new HttpError(404, 'Note not found');

  const oldColumn = note.column;

  if (patch.text !== undefined) note.text = String(patch.text).slice(0, 5000);
  delete note.color; // Legacy data: the color used to live on the note

  let moved = false;
  if (patch.column !== undefined && patch.column !== note.column) {
    const columns = await listColumns(boardId);
    if (!columns.some((c) => c.id === patch.column)) {
      throw new HttpError(400, 'Target column does not exist');
    }
    note.column = patch.column;
    moved = true;
  }
  if (patch.position !== undefined) moved = true;

  note.updatedAt = new Date().toISOString();

  if (!moved) {
    await saveNote(boardId, note);
    return note;
  }

  // Re-insert and normalize the positions of the affected columns to 0..n-1.
  const targetPos = patch.position === undefined ? note.position : Number(patch.position) || 0;
  const others = notes.filter((n) => n.id !== note.id);
  const dirty = new Map();

  const inTarget = others.filter((n) => n.column === note.column);
  inTarget.splice(Math.max(0, Math.min(inTarget.length, targetPos)), 0, note);
  inTarget.forEach((n, i) => {
    if (n.position !== i || n === note) {
      n.position = i;
      dirty.set(n.id, n);
    }
  });

  if (oldColumn !== note.column) {
    others
      .filter((n) => n.column === oldColumn)
      .forEach((n, i) => {
        if (n.position !== i) {
          n.position = i;
          dirty.set(n.id, n);
        }
      });
  }

  await Promise.all([...dirty.values()].map((n) => saveNote(boardId, n)));
  return note;
}

export async function deleteNote(boardId, noteId) {
  const notes = await listNotes(boardId);
  const note = notes.find((n) => n.id === noteId);
  if (!note) throw new HttpError(404, 'Note not found');

  await fs.rm(noteFile(boardId, noteId), { force: true });

  const rest = notes.filter((n) => n.id !== noteId && n.column === note.column);
  await Promise.all(
    rest.map((n, i) => {
      if (n.position === i) return null;
      n.position = i;
      return saveNote(boardId, n);
    }).filter(Boolean),
  );
}

/**
 * A claim is how an agent announces what it is working on, so the human sees it
 * on the board instead of finding out afterwards.
 */
export async function claimNote(boardId, noteId, { by, agentName } = {}) {
  const notes = await listNotes(boardId);
  const note = notes.find((n) => n.id === noteId);
  if (!note) throw new HttpError(404, 'Note not found');

  const claimant = normalizeAuthor(by, 'agent');
  const name = normalizeAgentName(agentName);
  if (note.claim && !(note.claim.by === claimant && note.claim.agentName === name)) {
    const holder = note.claim.agentName || note.claim.by;
    throw new HttpError(409, `Note is already claimed by ${holder}`);
  }

  note.claim = { by: claimant, agentName: name, at: new Date().toISOString() };
  note.updatedAt = note.claim.at;
  await saveNote(boardId, note);
  return note;
}

export async function releaseNote(boardId, noteId) {
  const notes = await listNotes(boardId);
  const note = notes.find((n) => n.id === noteId);
  if (!note) throw new HttpError(404, 'Note not found');

  note.claim = null;
  note.updatedAt = new Date().toISOString();
  await saveNote(boardId, note);
  return note;
}

/** Comments turn a note into a thread the human and the agent share. */
export async function addComment(boardId, noteId, { text, author, agentName } = {}) {
  const body = String(text ?? '').trim();
  if (!body) throw new HttpError(400, 'Comment text is required');

  const notes = await listNotes(boardId);
  const note = notes.find((n) => n.id === noteId);
  if (!note) throw new HttpError(404, 'Note not found');

  const comment = {
    id: randomUUID(),
    author: normalizeAuthor(author),
    agentName: normalizeAgentName(agentName),
    text: body.slice(0, 1000),
    at: new Date().toISOString(),
  };
  note.comments = [...note.comments, comment].slice(-MAX_COMMENTS);
  note.updatedAt = comment.at;
  await saveNote(boardId, note);
  return note;
}
