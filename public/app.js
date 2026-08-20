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
  yellow: 'Gelb', orange: 'Orange', red: 'Rot', pink: 'Pink',
  purple: 'Lila', blue: 'Blau', teal: 'Türkis', green: 'Grün',
};
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** Board-Farbe ist entweder ein Palettenname oder ein eigener Hex-Wert. */
function colorValue(color) {
  if (HEX_RE.test(color || '')) return color;
  return PALETTE[color] || PALETTE.yellow;
}

/** Eigene Farben duerfen dunkel sein - dann braucht die Notiz helle Schrift. */
function isDark(color) {
  const hex = colorValue(color).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b) < .38;
}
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
 * Alle Boards in EIN Board zusammenfuehren: Spalten mit gleichem Namen werden
 * zu einer Spalte, jede Notiz behaelt ihr Board (Farbe + Ziel beim Verschieben).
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
        existing.byBoard[board.id] = column.id;
      } else {
        columns.set(key, {
          key,
          name: column.name,
          order: column.order,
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

/* ------------------------------ Rendering ------------------------------- */

function render() {
  const board = currentBoard();
  el.title.textContent = board ? board.name : 'Alle Boards';
  el.editBoard.hidden = !board;
  el.deleteBoard.hidden = !board;

  if (!state.columns.length) {
    el.columns.replaceChildren(hint(state.boards.length
      ? 'Dieses Board hat keine Spalten.'
      : 'Noch kein Board. Links auf „+ Neues Board" klicken.'));
    return;
  }

  const columns = state.columns.map(renderColumn);
  if (!board) {
    el.columns.replaceChildren(...columns);
    return;
  }

  const addColumn = document.createElement('button');
  addColumn.className = 'ghost add-column';
  addColumn.textContent = '+ Neue Spalte';
  addColumn.addEventListener('click', () => guard(async () => {
    const name = prompt('Name der Spalte:');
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
  head.append(title, count);

  // Spalten anlegen/umbenennen/loeschen und neue Notizen gibt es nur im einzelnen
  // Board - in der Alle-Boards-Ansicht waere das Zielboard mehrdeutig.
  if (board) {
    title.title = 'Klicken zum Umbenennen';
    title.classList.add('editable');
    title.addEventListener('click', () => guard(async () => {
      const name = prompt('Spalte umbenennen:', column.name);
      if (!name || name === column.name) return;
      await api('PATCH', `/boards/${board.id}/columns/${column.id}`, { name });
      await show(board.id);
    }));

    const addNote = document.createElement('button');
    addNote.className = 'icon-btn';
    addNote.textContent = '+';
    addNote.title = 'Notiz hinzufügen';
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
    removeColumn.title = 'Spalte löschen';
    removeColumn.addEventListener('click', () => guard(async () => {
      if (!confirm(`Spalte „${column.name}" löschen?`)) return;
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

/** Die Farbe kommt immer vom Board, nicht von der Notiz. */
function renderNote(note) {
  const card = document.createElement('article');
  card.className = isDark(note.color) ? 'note note-on-dark' : 'note';
  card.style.background = colorValue(note.color);
  card.dataset.noteId = note.id;
  card.draggable = true;

  // In der Alle-Boards-Ansicht muss sichtbar sein, wohin eine Notiz gehoert.
  if (isOverview()) {
    const badge = document.createElement('div');
    badge.className = 'note-board';
    badge.textContent = note.boardName;
    card.append(badge);
  }

  const text = document.createElement('div');
  text.className = note.text ? 'note-text' : 'note-text empty';
  text.textContent = note.text;
  text.addEventListener('click', () => startEdit(card, note));
  card.append(text);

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
    await api('DELETE', `/boards/${note.boardId}/notes/${note.id}`);
    state.notes = state.notes.filter((n) => n.id !== note.id);
    render();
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
      guard(() => api('PATCH', `/boards/${note.boardId}/notes/${note.id}`, { text: value }));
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
    button.disabled = column.key === note.key || !targetColumnId(column, note);
    button.addEventListener('click', () => {
      closeMenus();
      guard(() => moveNote(note.id, column.key, Number.MAX_SAFE_INTEGER));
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

/** Die Spalten-ID im Board der Notiz - in der Alle-Boards-Ansicht je Board anders. */
function targetColumnId(column, note) {
  return isOverview() ? column.byBoard[note.boardId] : column.id;
}

/**
 * `position` ist der Index in der angezeigten Spalte. Der Server kennt aber nur
 * Positionen innerhalb eines Boards, also zaehlen wir nur die Notizen desselben
 * Boards, die davor liegen. Danach Ansicht neu laden - billiger als den
 * gemischten Zustand lokal korrekt nachzuziehen.
 */
async function moveNote(noteId, columnKey, position) {
  const note = state.notes.find((n) => n.id === noteId);
  const column = state.columns.find((c) => c.key === columnKey);
  if (!note || !column) return;

  const columnId = targetColumnId(column, note);
  if (!columnId) {
    throw new Error(`Board „${note.boardName}" hat keine Spalte „${column.name}"`);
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

  // Eigene Farbe: nativer Color-Picker, liegt unsichtbar ueber dem letzten Swatch.
  const custom = document.createElement('span');
  custom.className = 'swatch swatch-custom';
  custom.title = 'Eigene Farbe';
  const pen = document.createElement('span');
  pen.className = 'pen';
  pen.textContent = '🎨';
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.setAttribute('aria-label', 'Eigene Farbe');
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
