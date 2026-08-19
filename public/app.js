'use strict';

const COLORS = ['yellow', 'pink', 'green', 'blue', 'orange', 'purple'];
const LAST_BOARD_KEY = 'postit:lastBoard';

const state = {
  boards: [],
  boardId: null,
  columns: [],
  notes: [],
};

const el = {
  boardList: document.getElementById('board-list'),
  columns: document.getElementById('columns'),
  title: document.getElementById('board-title'),
  newBoard: document.getElementById('new-board'),
  renameBoard: document.getElementById('rename-board'),
  deleteBoard: document.getElementById('delete-board'),
  logout: document.getElementById('logout'),
  sidebar: document.getElementById('sidebar'),
  toggleSidebar: document.getElementById('toggle-sidebar'),
  backdrop: document.getElementById('backdrop'),
  toast: document.getElementById('toast'),
};

/* -------------------------------- API ---------------------------------- */

async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (res.status === 401) {
    window.location.href = '/login.html';
    throw new Error('Nicht eingeloggt');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Fehler ${res.status}`);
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

/** Alles, was schiefgehen kann, landet hier: Meldung zeigen + Board neu laden. */
async function guard(fn) {
  try {
    await fn();
  } catch (err) {
    toast(err.message);
    if (state.boardId) await loadBoard(state.boardId);
  }
}

/* ------------------------------- Laden ---------------------------------- */

async function loadBoards() {
  state.boards = await api('GET', '/boards');
  renderSidebar();
}

async function loadBoard(boardId) {
  const data = await api('GET', `/boards/${boardId}`);
  state.boardId = boardId;
  state.columns = data.columns;
  state.notes = data.notes;
  localStorage.setItem(LAST_BOARD_KEY, boardId);
  renderSidebar();
  renderBoard();
}

function showEmptyState() {
  state.boardId = null;
  state.columns = [];
  state.notes = [];
  el.title.textContent = '—';
  el.renameBoard.hidden = true;
  el.deleteBoard.hidden = true;
  el.columns.innerHTML = '<p class="empty-hint">Noch kein Board. Links auf „+ Neues Board" klicken.</p>';
}

/* ------------------------------ Rendering ------------------------------- */

function renderSidebar() {
  el.boardList.replaceChildren(...state.boards.map((board) => {
    const button = document.createElement('button');
    button.setAttribute('aria-current', String(board.id === state.boardId));

    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = `var(--note-${board.color})`;

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = board.name;

    button.append(dot, name);
    button.addEventListener('click', () => {
      closeSidebar();
      guard(() => loadBoard(board.id));
    });
    return button;
  }));
}

function renderBoard() {
  const board = state.boards.find((b) => b.id === state.boardId);
  el.title.textContent = board ? board.name : '—';
  el.renameBoard.hidden = !board;
  el.deleteBoard.hidden = !board;

  const columns = state.columns.map(renderColumn);

  const addColumn = document.createElement('button');
  addColumn.className = 'ghost add-column';
  addColumn.textContent = '+ Neue Spalte';
  addColumn.addEventListener('click', () => guard(async () => {
    const name = prompt('Name der Spalte:');
    if (!name) return;
    await api('POST', `/boards/${state.boardId}/columns`, { name });
    await loadBoard(state.boardId);
  }));

  el.columns.replaceChildren(...columns, addColumn);
}

function renderColumn(column) {
  const notes = state.notes
    .filter((n) => n.column === column.id)
    .sort((a, b) => a.position - b.position);

  const wrapper = document.createElement('section');
  wrapper.className = 'column';
  wrapper.dataset.columnId = column.id;

  const head = document.createElement('div');
  head.className = 'column-head';

  const title = document.createElement('h3');
  title.textContent = column.name;
  title.title = 'Klicken zum Umbenennen';
  title.addEventListener('click', () => guard(async () => {
    const name = prompt('Spalte umbenennen:', column.name);
    if (!name || name === column.name) return;
    await api('PATCH', `/boards/${state.boardId}/columns/${column.id}`, { name });
    await loadBoard(state.boardId);
  }));

  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = notes.length || '';

  const addNote = document.createElement('button');
  addNote.className = 'icon-btn';
  addNote.textContent = '+';
  addNote.title = 'Notiz hinzufügen';
  addNote.addEventListener('click', () => guard(async () => {
    const note = await api('POST', `/boards/${state.boardId}/notes`, {
      column: column.id,
      color: COLORS[state.notes.length % COLORS.length],
      text: '',
    });
    state.notes.push(note);
    renderBoard();
    const fresh = el.columns.querySelector(`[data-note-id="${note.id}"] .note-text`);
    if (fresh) startEdit(fresh.closest('.note'), note);
  }));

  const removeColumn = document.createElement('button');
  removeColumn.className = 'icon-btn';
  removeColumn.textContent = '×';
  removeColumn.title = 'Spalte löschen';
  removeColumn.addEventListener('click', () => guard(async () => {
    if (!confirm(`Spalte „${column.name}" löschen?`)) return;
    await api('DELETE', `/boards/${state.boardId}/columns/${column.id}`);
    await loadBoard(state.boardId);
  }));

  head.append(title, count, addNote, removeColumn);

  const list = document.createElement('div');
  list.className = 'column-notes';
  list.append(...notes.map(renderNote));

  wrapper.append(head, list);
  attachDropZone(wrapper, list, column.id);
  return wrapper;
}

function renderNote(note) {
  const card = document.createElement('article');
  card.className = `note note-${note.color}`;
  card.dataset.noteId = note.id;
  card.draggable = true;

  const text = document.createElement('div');
  text.className = note.text ? 'note-text' : 'note-text empty';
  text.textContent = note.text;
  text.addEventListener('click', () => startEdit(card, note));

  const actions = document.createElement('div');
  actions.className = 'note-actions';

  const swatches = document.createElement('div');
  swatches.className = 'swatches';
  swatches.append(...COLORS.map((color) => {
    const swatch = document.createElement('button');
    swatch.className = 'swatch';
    swatch.style.background = `var(--note-${color})`;
    swatch.title = color;
    swatch.setAttribute('aria-pressed', String(color === note.color));
    swatch.addEventListener('click', () => guard(async () => {
      note.color = color;
      card.className = `note note-${color}`;
      swatches.querySelectorAll('.swatch').forEach((s, i) => {
        s.setAttribute('aria-pressed', String(COLORS[i] === color));
      });
      await api('PATCH', `/boards/${state.boardId}/notes/${note.id}`, { color });
    }));
    return swatch;
  }));

  const move = document.createElement('button');
  move.className = 'icon-btn';
  move.textContent = '⋯';
  move.title = 'Verschieben';
  move.addEventListener('click', (event) => {
    event.stopPropagation();
    openMoveMenu(card, note);
  });

  const remove = document.createElement('button');
  remove.className = 'icon-btn';
  remove.textContent = '🗑';
  remove.title = 'Löschen';
  remove.addEventListener('click', () => guard(async () => {
    if (note.text && !confirm('Notiz löschen?')) return;
    await api('DELETE', `/boards/${state.boardId}/notes/${note.id}`);
    state.notes = state.notes.filter((n) => n.id !== note.id);
    renderBoard();
  }));

  actions.append(swatches, document.createElement('span'), move, remove);
  actions.querySelector('span').style.flex = '1';

  card.append(text, actions);
  attachDragSource(card, note);
  return card;
}

/* ---------------------------- Text bearbeiten --------------------------- */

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
      guard(() => api('PATCH', `/boards/${state.boardId}/notes/${note.id}`, { text: value }));
    }
  };

  textarea.addEventListener('blur', () => finish(true));
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); finish(true); }
  });
}

/* ----------------------- Verschieben (Menü, Touch) ---------------------- */

function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
}

function openMoveMenu(card, note) {
  const wasOpen = card.querySelector('.menu');
  closeMenus();
  if (wasOpen) return;

  const menu = document.createElement('div');
  menu.className = 'menu';

  const label = document.createElement('div');
  label.className = 'menu-label';
  label.textContent = 'Verschieben nach';
  menu.append(label);

  state.columns.forEach((column) => {
    const button = document.createElement('button');
    button.textContent = column.name;
    button.disabled = column.id === note.column;
    button.addEventListener('click', () => {
      closeMenus();
      guard(() => moveNote(note.id, column.id, Number.MAX_SAFE_INTEGER));
    });
    menu.append(button);
  });

  card.append(menu);
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('.menu') && !event.target.closest('.icon-btn')) closeMenus();
});

/* ---------------------------- Drag & Drop ------------------------------- */

let dragged = null; // { id, el }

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

/** Index, an dem der Platzhalter zwischen den vorhandenen Karten liegen muss. */
function insertionIndex(list, clientY) {
  const cards = [...list.querySelectorAll('.note:not(.dragging)')];
  for (let i = 0; i < cards.length; i += 1) {
    const box = cards[i].getBoundingClientRect();
    if (clientY < box.top + box.height / 2) return i;
  }
  return cards.length;
}

function attachDropZone(columnEl, list, columnId) {
  columnEl.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    columnEl.classList.add('drop-target');

    const index = insertionIndex(list, event.clientY);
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

    // insertionIndex zaehlt nur .note-Elemente, der Platzhalter stoert dabei nicht.
    const position = insertionIndex(list, event.clientY);
    const noteId = dragged.id;
    document.querySelector('.placeholder')?.remove();
    guard(() => moveNote(noteId, columnId, position));
  });
}

/**
 * Optimistisch im lokalen State umsortieren, dann PATCH. Schlägt der PATCH fehl,
 * lädt guard() das Board neu und der Zustand ist wieder konsistent.
 */
async function moveNote(noteId, columnId, position) {
  const note = state.notes.find((n) => n.id === noteId);
  if (!note) return;

  const sameSpot = note.column === columnId && note.position === position;
  if (sameSpot) return;

  const oldColumn = note.column;
  const others = state.notes.filter((n) => n.id !== noteId);

  const target = others.filter((n) => n.column === columnId).sort((a, b) => a.position - b.position);
  note.column = columnId;
  target.splice(Math.max(0, Math.min(target.length, position)), 0, note);
  target.forEach((n, i) => { n.position = i; });

  if (oldColumn !== columnId) {
    others
      .filter((n) => n.column === oldColumn)
      .sort((a, b) => a.position - b.position)
      .forEach((n, i) => { n.position = i; });
  }

  renderBoard();
  await api('PATCH', `/boards/${state.boardId}/notes/${noteId}`, {
    column: columnId,
    position: note.position,
  });
}

/* ------------------------------- Boards --------------------------------- */

el.newBoard.addEventListener('click', () => guard(async () => {
  const name = prompt('Name des Boards:');
  if (!name) return;
  const color = COLORS[state.boards.length % COLORS.length];
  const board = await api('POST', '/boards', { name, color });
  await loadBoards();
  await loadBoard(board.id);
  closeSidebar();
}));

el.renameBoard.addEventListener('click', () => guard(async () => {
  const board = state.boards.find((b) => b.id === state.boardId);
  const name = prompt('Board umbenennen:', board?.name ?? '');
  if (!name || name === board?.name) return;
  await api('PATCH', `/boards/${state.boardId}`, { name });
  await loadBoards();
  renderBoard();
}));

el.deleteBoard.addEventListener('click', () => guard(async () => {
  const board = state.boards.find((b) => b.id === state.boardId);
  if (!confirm(`Board „${board?.name}" mit allen Notizen löschen?`)) return;
  await api('DELETE', `/boards/${state.boardId}`);
  localStorage.removeItem(LAST_BOARD_KEY);
  await loadBoards();
  if (state.boards.length) await loadBoard(state.boards[0].id);
  else showEmptyState();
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

/* -------------------------------- Start --------------------------------- */

guard(async () => {
  await loadBoards();
  const last = localStorage.getItem(LAST_BOARD_KEY);
  const start = state.boards.find((b) => b.id === last) || state.boards[0];
  if (start) await loadBoard(start.id);
  else showEmptyState();
});
