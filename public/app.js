'use strict';

const PALETTE = {
  yellow: '#ffd84a',
  orange: '#ff9f45',
  red:    '#ff7d6d',
  pink:   '#ff8ec4',
  purple: '#bd8cf5',
  blue:   '#6fb2ff',
  teal:   '#45d3bd',
  green:  '#a3e05a',
};
const COLORS = Object.keys(PALETTE);
const COLOR_LABELS = {
  yellow: 'Yellow', orange: 'Orange', red: 'Red', pink: 'Pink',
  purple: 'Purple', blue: 'Blue', teal: 'Teal', green: 'Green',
};
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** A board color is either a palette name or a custom hex value. */
function colorValue(color) {
  if (HEX_RE.test(color || '')) return color;
  return PALETTE[color] || PALETTE.yellow;
}

/** Custom colors may be dark - the note then needs light text. */
function isDark(color) {
  const hex = colorValue(color).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b) < .38;
}
const LAST_BOARD_KEY = 'pinnwall:lastBoard';
const OVERVIEW = '__overview__';

// Identifies this tab on the live-update stream so it can skip the echo of its
// own writes - it has already rendered them.
const CLIENT_ID = Math.random().toString(36).slice(2);

// How many notes sit next to each other in a column. Chosen in the column
// header and stored per column; the columns of the all-boards view belong to
// no single board, so their setting lives in localStorage.
const OVERVIEW_NOTE_COLUMNS_KEY = 'pinnwall:overviewNoteColumns';
const DEFAULT_NOTE_COLUMNS = 1;
const MAX_NOTE_COLUMNS = 5;

const state = {
  boards: [],
  view: OVERVIEW,   // OVERVIEW or a boardId
  columns: [],
  notes: [],
  overview: [],
};

const el = {
  boardList: document.getElementById('board-list'),
  columns: document.getElementById('columns'),
  title: document.getElementById('board-title'),
  newBoard: document.getElementById('new-board'),
  editBoard: document.getElementById('edit-board'),
  deleteBoard: document.getElementById('delete-board'),
  logout: document.getElementById('logout'),
  sidebar: document.getElementById('sidebar'),
  toggleSidebar: document.getElementById('toggle-sidebar'),
  backdrop: document.getElementById('backdrop'),
  toast: document.getElementById('toast'),
  dialog: document.getElementById('board-dialog'),
};

const currentBoard = () => state.boards.find((b) => b.id === state.view);

/* -------------------------------- API ---------------------------------- */

async function api(method, path, body) {
  const headers = { 'X-Client-Id': CLIENT_ID };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (res.status === 401) {
    window.location.href = '/login.html';
    throw new Error('Not signed in');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Error ${res.status}`);
  }
  return res.status === 204 ? null : res.json();
}

let toastTimer;
function toast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 3000);
}

/** Everything that can go wrong ends up here: show a message + reload the view. */
async function guard(fn) {
  try {
    await fn();
  } catch (err) {
    toast(err.message);
    await show(state.view).catch(() => {});
  }
}

/* ------------------------------- Loading -------------------------------- */

async function loadBoards() {
  state.boards = await api('GET', '/boards');
}

async function show(view) {
  if (view === OVERVIEW || !state.boards.some((b) => b.id === view)) {
    state.view = OVERVIEW;
    const overview = await api('GET', '/boards/overview');
    const merged = mergeColumns(overview);
    state.columns = merged.columns;
    state.notes = merged.notes;
  } else {
    state.view = view;
    const board = state.boards.find((b) => b.id === view);
    const data = await api('GET', `/boards/${view}`);
    state.columns = data.columns.map((c) => ({ ...c, key: c.id }));
    state.notes = data.notes.map((n) => ({
      ...n, boardId: board.id, boardName: board.name, color: board.color, key: n.column,
    }));
  }
  localStorage.setItem(LAST_BOARD_KEY, state.view);
  renderSidebar();
  render();
}

const isOverview = () => state.view === OVERVIEW;

/**
 * Merge all boards into ONE board: columns sharing a name become a single
 * column, every note keeps its board (color + target when moving).
 */
function mergeColumns(overview) {
  const columns = new Map(); // key -> { key, name, order, byBoard }
  const notes = [];

  overview.forEach(({ board, columns: boardColumns, notes: boardNotes }) => {
    const keyOf = new Map();

    boardColumns.forEach((column) => {
      const key = column.name.trim().toLowerCase();
      keyOf.set(column.id, key);

      const existing = columns.get(key);
      if (existing) {
        existing.order = Math.min(existing.order, column.order);
        existing.noteColumns = Math.max(existing.noteColumns, column.noteColumns || 1);
        existing.byBoard[board.id] = column.id;
      } else {
        columns.set(key, {
          key,
          name: column.name,
          order: column.order,
          noteColumns: column.noteColumns || 1,
          byBoard: { [board.id]: column.id },
        });
      }
    });

    boardNotes.forEach((note) => {
      notes.push({
        ...note,
        boardId: board.id,
        boardName: board.name,
        color: board.color,
        key: keyOf.get(note.column),
      });
    });
  });

  return {
    columns: [...columns.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
    notes,
  };
}

/* ------------------------------ Sidebar --------------------------------- */

function renderSidebar() {
  const overview = document.createElement('button');
  overview.className = 'overview-link';
  overview.setAttribute('aria-current', String(state.view === OVERVIEW));
  overview.innerHTML = '<span class="dot dot-all"></span><span class="name">All boards</span>';
  overview.addEventListener('click', () => {
    closeSidebar();
    guard(() => show(OVERVIEW));
  });

  const boards = state.boards.map((board) => {
    const button = document.createElement('button');
    button.setAttribute('aria-current', String(board.id === state.view));

    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = colorValue(board.color);

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = board.name;

    button.append(dot, name);
    button.addEventListener('click', () => {
      closeSidebar();
      guard(() => show(board.id));
    });
    return button;
  });

  el.boardList.replaceChildren(overview, ...boards);
}

/* --------------------------- Notes per row ------------------------------ */

const clampNoteColumns = (count) =>
  Math.max(1, Math.min(MAX_NOTE_COLUMNS, Math.round(Number(count)) || DEFAULT_NOTE_COLUMNS));

/** How many notes this column puts next to each other. */
function noteColumnsOf(column) {
  const stored = isOverview()
    ? localStorage.getItem(`${OVERVIEW_NOTE_COLUMNS_KEY}:${column.key}`)
    : column.noteColumns;
  return clampNoteColumns(stored ?? column.noteColumns ?? DEFAULT_NOTE_COLUMNS);
}

async function saveNoteColumns(column, count) {
  column.noteColumns = count;
  if (isOverview()) {
    localStorage.setItem(`${OVERVIEW_NOTE_COLUMNS_KEY}:${column.key}`, String(count));
    return;
  }
  const board = currentBoard();
  if (!board) return;
  await api('PATCH', `/boards/${board.id}/columns/${column.id}`, { noteColumns: count });
}

/**
 * Picker in the column header. The column itself grows with the number of
 * notes per row - the stylesheet does that math from --note-columns.
 */
function renderNoteColumnsPicker(wrapper, column) {
  const select = document.createElement('select');
  select.className = 'per-row';
  select.title = 'How many notes sit next to each other';
  select.setAttribute('aria-label', 'Notes per row');

  for (let count = 1; count <= MAX_NOTE_COLUMNS; count += 1) {
    const option = document.createElement('option');
    option.value = String(count);
    option.textContent = `${count}\u00d7`;
    select.append(option);
  }
  select.value = String(noteColumnsOf(column));
  wrapper.style.setProperty('--note-columns', select.value);

  select.addEventListener('change', () => guard(async () => {
    const count = clampNoteColumns(select.value);
    wrapper.style.setProperty('--note-columns', String(count));
    await saveNoteColumns(column, count);
  }));

  return select;
}

/* ------------------------------ Rendering ------------------------------- */

function render() {
  // Every card is rebuilt below, so a menu left open would float free of its note.
  closeMenus();

  const board = currentBoard();
  el.title.textContent = board ? board.name : 'All boards';
  el.editBoard.hidden = !board;
  el.deleteBoard.hidden = !board;

  if (!state.columns.length) {
    el.columns.replaceChildren(hint(state.boards.length
      ? 'This board has no columns.'
      : 'No board yet. Click "+ New board" on the left.'));
    return;
  }

  const columns = state.columns.map(renderColumn);
  if (!board) {
    el.columns.replaceChildren(...columns);
    return;
  }

  const addColumn = document.createElement('button');
  addColumn.className = 'ghost add-column';
  addColumn.textContent = '+ New column';
  addColumn.addEventListener('click', () => guard(async () => {
    const name = prompt('Column name:');
    if (!name) return;
    await api('POST', `/boards/${board.id}/columns`, { name });
    await show(board.id);
  }));

  el.columns.replaceChildren(...columns, addColumn);
}

function hint(text) {
  const p = document.createElement('p');
  p.className = 'empty-hint';
  p.textContent = text;
  return p;
}

function renderColumn(column) {
  const board = currentBoard();
  const notes = state.notes
    .filter((n) => n.key === column.key)
    .sort((a, b) => a.position - b.position || a.boardName.localeCompare(b.boardName));

  const wrapper = document.createElement('section');
  wrapper.className = 'column';
  wrapper.dataset.columnKey = column.key;

  const head = document.createElement('div');
  head.className = 'column-head';

  const title = document.createElement('h3');
  title.textContent = column.name;

  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = notes.length || '';
  head.append(title, count, renderNoteColumnsPicker(wrapper, column));

  // Creating/renaming/deleting columns and adding notes only works inside a
  // single board - in the all-boards view the target board would be ambiguous.
  if (board) {
    title.title = 'Click to rename';
    title.classList.add('editable');
    title.addEventListener('click', () => guard(async () => {
      const name = prompt('Rename column:', column.name);
      if (!name || name === column.name) return;
      await api('PATCH', `/boards/${board.id}/columns/${column.id}`, { name });
      await show(board.id);
    }));

    const addNote = document.createElement('button');
    addNote.className = 'icon-btn';
    addNote.textContent = '+';
    addNote.title = 'Add note';
    addNote.addEventListener('click', () => guard(async () => {
      const created = await api('POST', `/boards/${board.id}/notes`, { column: column.id, text: '' });
      state.notes.push({
        ...created, boardId: board.id, boardName: board.name, color: board.color, key: created.column,
      });
      render();
      const fresh = el.columns.querySelector(`[data-note-id="${created.id}"]`);
      if (fresh) startEdit(fresh, state.notes.find((n) => n.id === created.id));
    }));

    const removeColumn = document.createElement('button');
    removeColumn.className = 'icon-btn';
    removeColumn.textContent = '×';
    removeColumn.title = 'Delete column';
    removeColumn.addEventListener('click', () => guard(async () => {
      if (!confirm(`Delete column "${column.name}"?`)) return;
      await api('DELETE', `/boards/${board.id}/columns/${column.id}`);
      await show(board.id);
    }));

    head.append(addNote, removeColumn);
  }

  const list = document.createElement('div');
  list.className = 'column-notes';
  list.append(...notes.map(renderNote));

  wrapper.append(head, list);
  attachDropZone(wrapper, list, column.key);
  return wrapper;
}

/** The color always comes from the board, never from the note. */
function renderNote(note) {
  const card = document.createElement('article');
  card.className = isDark(note.color) ? 'note note-on-dark' : 'note';
  card.style.background = colorValue(note.color);
  card.dataset.noteId = note.id;
  card.draggable = true;

  // In the all-boards view it has to be visible which board a note belongs to.
  if (isOverview()) {
    const badge = document.createElement('div');
    badge.className = 'note-board';
    badge.textContent = note.boardName;
    card.append(badge);
  }

  // Who touched this note. An agent working on the board has to be visible on
  // the board itself, not only in the chat transcript next to it.
  const marks = document.createElement('div');
  marks.className = 'note-marks';

  if (note.author === 'agent') {
    const badge = document.createElement('span');
    badge.className = 'mark mark-agent';
    badge.textContent = `\u{1F916} ${note.agentName || 'agent'}`;
    badge.title = 'Created by an agent';
    marks.append(badge);
  }

  if (note.claim) {
    const claim = document.createElement('span');
    claim.className = 'mark mark-claim';
    const who = note.claim.agentName || note.claim.by;
    claim.textContent = note.claim.by === 'agent' ? `\u{1F527} ${who} is on it` : `\u{1F464} ${who} is on it`;
    claim.title = `Claimed ${new Date(note.claim.at).toLocaleString()}`;
    marks.append(claim);
  }

  if (marks.children.length) card.append(marks);

  const text = document.createElement('div');
  text.className = note.text ? 'note-text' : 'note-text empty';
  text.textContent = note.text;
  text.addEventListener('click', () => startEdit(card, note));
  card.append(text);

  if (note.comments?.length) card.append(renderComments(note));

  const actions = document.createElement('div');
  actions.className = 'note-actions';

  const spacer = document.createElement('span');
  spacer.style.flex = '1';

  const move = document.createElement('button');
  move.className = 'icon-btn';
  move.textContent = '⋯';
  move.title = 'Move';
  move.addEventListener('click', (event) => {
    event.stopPropagation();
    openMoveMenu(move, note);
  });

  const remove = document.createElement('button');
  remove.className = 'icon-btn';
  remove.textContent = '🗑';
  remove.title = 'Delete';
  remove.addEventListener('click', () => guard(async () => {
    if (note.text && !confirm('Delete note?')) return;
    await api('DELETE', `/boards/${note.boardId}/notes/${note.id}`);
    state.notes = state.notes.filter((n) => n.id !== note.id);
    render();
  }));

  actions.append(spacer, move, remove);
  card.append(actions);
  attachDragSource(card, note);
  return card;
}

/**
 * The comment thread is how the agent reports back on a note and how the human
 * answers, so the conversation stays on the note instead of in a chat window.
 */
function renderComments(note) {
  const wrap = document.createElement('details');
  wrap.className = 'note-comments';

  const summary = document.createElement('summary');
  const count = note.comments.length;
  summary.textContent = `\u{1F4AC} ${count} ${count === 1 ? 'comment' : 'comments'}`;
  wrap.append(summary);

  note.comments.forEach((comment) => {
    const item = document.createElement('div');
    item.className = 'comment';

    const who = document.createElement('span');
    who.className = 'comment-who';
    who.textContent = comment.author === 'agent'
      ? `\u{1F916} ${comment.agentName || 'agent'}`
      : '\u{1F464} you';

    const body = document.createElement('span');
    body.className = 'comment-text';
    body.textContent = comment.text;

    item.append(who, body);
    wrap.append(item);
  });

  const reply = document.createElement('input');
  reply.className = 'comment-reply';
  reply.placeholder = 'Reply\u2026';
  reply.maxLength = 1000;
  reply.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !reply.value.trim()) return;
    const text = reply.value;
    reply.value = '';
    guard(async () => {
      await api('POST', `/boards/${note.boardId}/notes/${note.id}/comments`, { text, author: 'human' });
      await show(state.view);
    });
  });
  wrap.append(reply);

  return wrap;
}

/* ------------------------------ Editing text ---------------------------- */

function startEdit(card, note) {
  if (card.classList.contains('editing')) return;
  card.classList.add('editing');
  card.draggable = false;

  const textEl = card.querySelector('.note-text');
  const textarea = document.createElement('textarea');
  textarea.value = note.text;
  textEl.replaceWith(textarea);
  textarea.focus();
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);

  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    card.classList.remove('editing');
    card.draggable = true;
    const value = textarea.value;

    const restored = document.createElement('div');
    restored.className = 'note-text';
    const next = save ? value : note.text;
    if (!next) restored.classList.add('empty');
    restored.textContent = next;
    restored.addEventListener('click', () => startEdit(card, note));
    textarea.replaceWith(restored);

    if (save && value !== note.text) {
      note.text = value;
      guard(() => api('PATCH', `/boards/${note.boardId}/notes/${note.id}`, { text: value }));
    }
  };

  textarea.addEventListener('blur', () => finish(true));
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); finish(true); }
  });
}

/* ------------------------- Moving (menu, touch) ------------------------- */

let openMenuAnchor = null;

function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  openMenuAnchor = null;
}

/* The menu lives on <body> so the column's scroll container cannot clip it;
   it is positioned by hand under the button that opened it. */
function placeMenu(menu, anchor) {
  const gap = 6;
  const box = anchor.getBoundingClientRect();
  const size = menu.getBoundingClientRect();

  let left = box.right - size.width;
  left = Math.min(left, window.innerWidth - size.width - 8);
  left = Math.max(8, left);

  let top = box.bottom + gap;
  if (top + size.height > window.innerHeight - 8) {
    top = Math.max(8, box.top - gap - size.height);
  }

  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function openMoveMenu(anchor, note) {
  const wasOpen = openMenuAnchor === anchor;
  closeMenus();
  if (wasOpen) return;

  const menu = document.createElement('div');
  menu.className = 'menu';

  const label = document.createElement('div');
  label.className = 'menu-label';
  label.textContent = 'Move to';
  menu.append(label);

  state.columns.forEach((column) => {
    const button = document.createElement('button');
    button.textContent = column.name;
    button.disabled = column.key === note.key || !targetColumnId(column, note);
    button.addEventListener('click', () => {
      closeMenus();
      guard(() => moveNote(note.id, column.key, Number.MAX_SAFE_INTEGER));
    });
    menu.append(button);
  });

  document.body.append(menu);
  openMenuAnchor = anchor;
  placeMenu(menu, anchor);
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('.menu') && !event.target.closest('.icon-btn')) closeMenus();
});

/* A fixed menu does not travel with its note, so drop it when things move. */
document.addEventListener('scroll', closeMenus, true);
window.addEventListener('resize', closeMenus);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMenus();
});

/* ---------------------------- Drag & Drop ------------------------------- */

let dragged = null;

function attachDragSource(card, note) {
  card.addEventListener('dragstart', (event) => {
    dragged = { id: note.id, el: card };
    card.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', note.id);
  });

  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
    document.querySelectorAll('.placeholder').forEach((p) => p.remove());
    document.querySelectorAll('.drop-target').forEach((c) => c.classList.remove('drop-target'));
    dragged = null;
  });
}

function placeholder() {
  let node = document.querySelector('.placeholder');
  if (!node) {
    node = document.createElement('div');
    node.className = 'placeholder';
  }
  return node;
}

/**
 * Index where the placeholder has to sit between the existing cards. With one
 * note per row the vertical middle decides; in a grid the pointer first picks
 * the row and then the card within it.
 */
function insertionIndex(list, clientX, clientY) {
  const cards = [...list.querySelectorAll('.note:not(.dragging)')];
  const perRow = getComputedStyle(list).gridTemplateColumns.split(' ').length;

  for (let i = 0; i < cards.length; i += 1) {
    const box = cards[i].getBoundingClientRect();
    if (perRow < 2) {
      if (clientY < box.top + box.height / 2) return i;
    } else {
      if (clientY < box.top) return i;
      if (clientY <= box.bottom && clientX < box.left + box.width / 2) return i;
    }
  }
  return cards.length;
}

function attachDropZone(columnEl, list, columnId) {
  columnEl.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    columnEl.classList.add('drop-target');

    const index = insertionIndex(list, event.clientX, event.clientY);
    const cards = [...list.querySelectorAll('.note:not(.dragging)')];
    const marker = placeholder();
    if (index >= cards.length) list.append(marker);
    else list.insertBefore(marker, cards[index]);
  });

  columnEl.addEventListener('dragleave', (event) => {
    if (!columnEl.contains(event.relatedTarget)) columnEl.classList.remove('drop-target');
  });

  columnEl.addEventListener('drop', (event) => {
    if (!dragged) return;
    event.preventDefault();
    columnEl.classList.remove('drop-target');

    // insertionIndex only counts .note elements, so the placeholder does not interfere.
    const position = insertionIndex(list, event.clientX, event.clientY);
    const noteId = dragged.id;
    document.querySelector('.placeholder')?.remove();
    guard(() => moveNote(noteId, columnId, position));
  });
}

/** The column id inside the note's board - differs per board in the all-boards view. */
function targetColumnId(column, note) {
  return isOverview() ? column.byBoard[note.boardId] : column.id;
}

/**
 * `position` is the index within the displayed column. The server only knows
 * positions inside one board, so we count only the notes of the same board
 * that come before it. Reloading the view afterwards is cheaper than keeping
 * the merged state correct locally.
 */
async function moveNote(noteId, columnKey, position) {
  const note = state.notes.find((n) => n.id === noteId);
  const column = state.columns.find((c) => c.key === columnKey);
  if (!note || !column) return;

  const columnId = targetColumnId(column, note);
  if (!columnId) {
    throw new Error(`Board "${note.boardName}" has no column "${column.name}"`);
  }

  const before = state.notes
    .filter((n) => n.key === columnKey && n.id !== note.id)
    .sort((a, b) => a.position - b.position || a.boardName.localeCompare(b.boardName))
    .slice(0, position)
    .filter((n) => n.boardId === note.boardId).length;

  if (note.column === columnId && note.position === before) return;

  await api('PATCH', `/boards/${note.boardId}/notes/${noteId}`, {
    column: columnId,
    position: before,
  });
  await show(state.view);
}

/* ---------------------------- Board dialog ------------------------------ */

/** Small modal dialog for name + color. Resolves to {name, color} or null. */
function boardDialog({ heading, name = '', color = COLORS[0], submit = 'Save' }) {
  const form = el.dialog.querySelector('form');
  el.dialog.querySelector('h2').textContent = heading;
  el.dialog.querySelector('.submit').textContent = submit;

  const input = el.dialog.querySelector('input[name="name"]');
  input.value = name;

  let picked = color;
  const swatches = el.dialog.querySelector('.swatches');

  // Custom color: native color picker, sitting invisibly on top of the last swatch.
  const custom = document.createElement('span');
  custom.className = 'swatch swatch-custom';
  custom.title = 'Custom color';
  const pen = document.createElement('span');
  pen.className = 'pen';
  pen.textContent = '🎨';
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.setAttribute('aria-label', 'Custom color');
  custom.append(pen, picker);

  const buttons = COLORS.map((c) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.dataset.color = c;
    swatch.style.background = PALETTE[c];
    swatch.title = COLOR_LABELS[c];
    swatch.addEventListener('click', () => setPicked(c));
    return swatch;
  });
  swatches.replaceChildren(...buttons, custom);

  function setPicked(next) {
    picked = next;
    const isCustom = HEX_RE.test(picked);
    buttons.forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.color === picked)));
    custom.setAttribute('aria-pressed', String(isCustom));
    if (isCustom) {
      custom.style.background = picked;
      pen.textContent = '';
    } else {
      custom.style.background = '';
      pen.textContent = '🎨';
    }
    picker.value = colorValue(picked);
    el.dialog.style.setProperty('--preview', colorValue(picked));
  }

  picker.addEventListener('input', () => setPicked(picker.value.toLowerCase()));
  setPicked(picked);

  el.dialog.querySelector('#dialog-cancel').onclick = () => el.dialog.close();
  el.dialog.showModal();
  input.focus();
  input.select();

  return new Promise((resolve) => {
    const onSubmit = (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      cleanup();
      el.dialog.close();
      resolve({ name: value, color: picked });
    };
    const onClose = () => { cleanup(); resolve(null); };
    function cleanup() {
      form.removeEventListener('submit', onSubmit);
      el.dialog.removeEventListener('close', onClose);
    }
    form.addEventListener('submit', onSubmit);
    el.dialog.addEventListener('close', onClose);
  });
}

/* ------------------------------- Boards --------------------------------- */

el.newBoard.addEventListener('click', () => guard(async () => {
  const result = await boardDialog({
    heading: 'New board',
    color: COLORS[state.boards.length % COLORS.length],
    submit: 'Create',
  });
  if (!result) return;
  const board = await api('POST', '/boards', result);
  await loadBoards();
  await show(board.id);
  closeSidebar();
}));

el.editBoard.addEventListener('click', () => guard(async () => {
  const board = currentBoard();
  if (!board) return;
  const result = await boardDialog({
    heading: 'Edit board',
    name: board.name,
    color: board.color,
  });
  if (!result) return;
  await api('PATCH', `/boards/${board.id}`, result);
  await loadBoards();
  await show(board.id);
}));

el.deleteBoard.addEventListener('click', () => guard(async () => {
  const board = currentBoard();
  if (!board) return;
  if (!confirm(`Delete board "${board.name}" and all its notes?`)) return;
  await api('DELETE', `/boards/${board.id}`);
  await loadBoards();
  await show(OVERVIEW);
}));

el.logout.addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  window.location.href = '/login.html';
});

/* ------------------------------- Sidebar -------------------------------- */

function closeSidebar() {
  el.sidebar.classList.remove('open');
  el.backdrop.hidden = true;
}

el.toggleSidebar.addEventListener('click', () => {
  const open = el.sidebar.classList.toggle('open');
  el.backdrop.hidden = !open;
});
el.backdrop.addEventListener('click', closeSidebar);

/* ---------------------------- Live updates ------------------------------ */

/**
 * A write anywhere in this workspace - from another tab, another device or an
 * agent - reloads the current view. The render path is a full refresh already,
 * so there is nothing to diff.
 */
/** True while the human is mid-sentence somewhere on the board. */
function isTyping() {
  return Boolean(document.querySelector('.note.editing'))
    || Boolean(document.activeElement?.classList.contains('comment-reply'));
}

let retryTimer;

function refreshFromStream() {
  // Never pull the rug out from under someone who is typing - but do not drop
  // the update either, or the board stays stale until the next agent action.
  if (isTyping()) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(refreshFromStream, 1000);
    return;
  }

  guard(async () => {
    await loadBoards();
    await show(state.view);
  });
}

function connectLiveUpdates() {
  if (!('EventSource' in window)) return;

  const source = new EventSource('/api/events');
  let timer;

  source.addEventListener('message', (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload.actor === CLIENT_ID) return; // our own write, already rendered

    // Agents write in bursts - coalesce them into one re-render.
    clearTimeout(timer);
    timer = setTimeout(refreshFromStream, 150);
  });

  // EventSource reconnects on its own; nothing to do but stay quiet.
  source.addEventListener('error', () => {});
}

/* ---------------------------- Agent bridge ------------------------------ */

// mcp.js registers the WebMCP tools and drives the app through this. Keeping it
// to one object means the tools go through exactly the same calls the UI does.
window.Pinnwall = {
  api,
  show,
  loadBoards,
  toast,
  state,
  get view() { return state.view; },
  OVERVIEW,
};

/* -------------------------------- Start --------------------------------- */

localStorage.removeItem('pinnwall:overviewColumnWidth'); // dropped setting

guard(async () => {
  await loadBoards();
  await show(localStorage.getItem(LAST_BOARD_KEY) || OVERVIEW);
  connectLiveUpdates();
  window.dispatchEvent(new Event('pinnwall:ready'));
});
