'use strict';

const COLORS = ['yellow', 'pink', 'green', 'blue', 'orange', 'purple'];
const COLOR_LABELS = {
  yellow: 'Gelb', pink: 'Pink', green: 'Grün', blue: 'Blau', orange: 'Orange', purple: 'Lila',
};
const LAST_BOARD_KEY = 'postit:lastBoard';
const OVERVIEW = '__overview__';

const state = {
  boards: [],
  view: OVERVIEW,   // OVERVIEW oder eine boardId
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

/** Alles, was schiefgehen kann, landet hier: Meldung zeigen + Ansicht neu laden. */
async function guard(fn) {
  try {
    await fn();
  } catch (err) {
    toast(err.message);
    await show(state.view).catch(() => {});
  }
}

/* ------------------------------- Laden ---------------------------------- */

async function loadBoards() {
  state.boards = await api('GET', '/boards');
}

async function show(view) {
  if (view === OVERVIEW || !state.boards.some((b) => b.id === view)) {
    state.view = OVERVIEW;
    state.overview = await api('GET', '/boards/overview');
  } else {
    state.view = view;
    const data = await api('GET', `/boards/${view}`);
    state.columns = data.columns;
    state.notes = data.notes;
  }
  localStorage.setItem(LAST_BOARD_KEY, state.view);
  renderSidebar();
  render();
}

/* ------------------------------ Sidebar --------------------------------- */

function renderSidebar() {
  const overview = document.createElement('button');
  overview.className = 'overview-link';
  overview.setAttribute('aria-current', String(state.view === OVERVIEW));
  overview.innerHTML = '<span class="dot dot-all"></span><span class="name">Alle Boards</span>';
  overview.addEventListener('click', () => {
    closeSidebar();
    guard(() => show(OVERVIEW));
  });

  const boards = state.boards.map((board) => {
    const button = document.createElement('button');
    button.setAttribute('aria-current', String(board.id === state.view));

    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = `var(--note-${board.color})`;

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

/* ------------------------------ Rendering ------------------------------- */

function render() {
  if (state.view === OVERVIEW) renderOverview();
  else renderBoard();
}

function renderOverview() {
  el.title.textContent = 'Alle Boards';
  el.editBoard.hidden = true;
  el.deleteBoard.hidden = true;
  el.columns.classList.add('overview');

  if (!state.overview.length) {
    el.columns.replaceChildren(hint('Noch kein Board. Links auf „+ Neues Board" klicken.'));
    return;
  }

  const sections = state.overview.map(({ board, columns, notes }) => {
    const section = document.createElement('section');
    section.className = 'overview-board';
    section.style.setProperty('--board-color', `var(--note-${board.color})`);

    const head = document.createElement('header');
    const open = document.createElement('button');
    open.className = 'overview-title';
    open.innerHTML = '<span class="dot"></span>';
    open.append(board.name);
    open.title = 'Board öffnen';
    open.addEventListener('click', () => guard(() => show(board.id)));

    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = `${notes.length} ${notes.length === 1 ? 'Notiz' : 'Notizen'}`;

    head.append(open, count);

    const row = document.createElement('div');
    row.className = 'overview-columns';
    row.append(...columns.map((column) => {
      const inColumn = notes
        .filter((n) => n.column === column.id)
        .sort((a, b) => a.position - b.position);

      const col = document.createElement('div');
      col.className = 'column readonly';

      const title = document.createElement('div');
      title.className = 'column-head';
      title.innerHTML = `<h3>${escapeHtml(column.name)}</h3>`
        + `<span class="count">${inColumn.length || ''}</span>`;

      const list = document.createElement('div');
      list.className = 'column-notes';
      list.append(...inColumn.map((note) => renderNote(note, board.color, { readonly: true })));

      col.append(title, list);
      return col;
    }));

    section.append(head, row);
    return section;
  });

  el.columns.replaceChildren(...sections);
}

function renderBoard() {
  const board = currentBoard();
  el.title.textContent = board.name;
  el.editBoard.hidden = false;
  el.deleteBoard.hidden = false;
  el.columns.classList.remove('overview');

  const addColumn = document.createElement('button');
  addColumn.className = 'ghost add-column';
  addColumn.textContent = '+ Neue Spalte';
  addColumn.addEventListener('click', () => guard(async () => {
    const name = prompt('Name der Spalte:');
    if (!name) return;
    await api('POST', `/boards/${board.id}/columns`, { name });
    await show(board.id);
  }));

  el.columns.replaceChildren(...state.columns.map((c) => renderColumn(c, board)), addColumn);
}

function hint(text) {
  const p = document.createElement('p');
  p.className = 'empty-hint';
  p.textContent = text;
  return p;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function renderColumn(column, board) {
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
    await api('PATCH', `/boards/${board.id}/columns/${column.id}`, { name });
    await show(board.id);
  }));

  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = notes.length || '';

  const addNote = document.createElement('button');
  addNote.className = 'icon-btn';
  addNote.textContent = '+';
  addNote.title = 'Notiz hinzufügen';
  addNote.addEventListener('click', () => guard(async () => {
    const note = await api('POST', `/boards/${board.id}/notes`, { column: column.id, text: '' });
    state.notes.push(note);
    renderBoard();
    const fresh = el.columns.querySelector(`[data-note-id="${note.id}"]`);
    if (fresh) startEdit(fresh, note);
  }));

  const removeColumn = document.createElement('button');
  removeColumn.className = 'icon-btn';
  removeColumn.textContent = '×';
  removeColumn.title = 'Spalte löschen';
  removeColumn.addEventListener('click', () => guard(async () => {
    if (!confirm(`Spalte „${column.name}" löschen?`)) return;
    await api('DELETE', `/boards/${board.id}/columns/${column.id}`);
    await show(board.id);
  }));

  head.append(title, count, addNote, removeColumn);

  const list = document.createElement('div');
  list.className = 'column-notes';
  list.append(...notes.map((note) => renderNote(note, board.color)));

  wrapper.append(head, list);
  attachDropZone(wrapper, list, column.id);
  return wrapper;
}

/** Die Farbe kommt immer vom Board, nicht von der Notiz. */
function renderNote(note, color, { readonly = false } = {}) {
  const card = document.createElement('article');
  card.className = `note note-${color}`;
  card.dataset.noteId = note.id;

  const text = document.createElement('div');
  text.className = note.text ? 'note-text' : 'note-text empty';
  text.textContent = note.text;
  card.append(text);

  if (readonly) {
    card.classList.add('readonly');
    return card;
  }

  card.draggable = true;
  text.addEventListener('click', () => startEdit(card, note));

  const actions = document.createElement('div');
  actions.className = 'note-actions';

  const spacer = document.createElement('span');
  spacer.style.flex = '1';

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
    await api('DELETE', `/boards/${state.view}/notes/${note.id}`);
    state.notes = state.notes.filter((n) => n.id !== note.id);
    renderBoard();
  }));

  actions.append(spacer, move, remove);
  card.append(actions);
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
      guard(() => api('PATCH', `/boards/${state.view}/notes/${note.id}`, { text: value }));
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
 * lädt guard() die Ansicht neu und der Zustand ist wieder konsistent.
 */
async function moveNote(noteId, columnId, position) {
  const note = state.notes.find((n) => n.id === noteId);
  if (!note) return;
  if (note.column === columnId && note.position === position) return;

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
  await api('PATCH', `/boards/${state.view}/notes/${noteId}`, {
    column: columnId,
    position: note.position,
  });
}

/* --------------------------- Board-Dialog ------------------------------- */

/** Kleiner Modal-Dialog fuer Name + Farbe. Liefert {name, color} oder null. */
function boardDialog({ heading, name = '', color = COLORS[0], submit = 'Speichern' }) {
  const form = el.dialog.querySelector('form');
  el.dialog.querySelector('h2').textContent = heading;
  el.dialog.querySelector('.submit').textContent = submit;

  const input = el.dialog.querySelector('input[name="name"]');
  input.value = name;

  let picked = color;
  const swatches = el.dialog.querySelector('.swatches');
  swatches.replaceChildren(...COLORS.map((c) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.style.background = `var(--note-${c})`;
    swatch.title = COLOR_LABELS[c];
    swatch.setAttribute('aria-pressed', String(c === picked));
    swatch.addEventListener('click', () => {
      picked = c;
      swatches.querySelectorAll('.swatch').forEach((s, i) => {
        s.setAttribute('aria-pressed', String(COLORS[i] === picked));
      });
      el.dialog.style.setProperty('--preview', `var(--note-${picked})`);
    });
    return swatch;
  }));
  el.dialog.style.setProperty('--preview', `var(--note-${picked})`);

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
    heading: 'Neues Board',
    color: COLORS[state.boards.length % COLORS.length],
    submit: 'Anlegen',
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
    heading: 'Board bearbeiten',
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
  if (!confirm(`Board „${board.name}" mit allen Notizen löschen?`)) return;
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

/* -------------------------------- Start --------------------------------- */

guard(async () => {
  await loadBoards();
  await show(localStorage.getItem(LAST_BOARD_KEY) || OVERVIEW);
});
