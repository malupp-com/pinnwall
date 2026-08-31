'use strict';

/**
 * WebMCP tools for Pinnwall.
 *
 * Every tool goes through window.Pinnwall.api - the same call the buttons in
 * the UI make - so an agent runs inside the visitor's own session, under the
 * same cookie, the same CSRF check and the same server-side validation. There
 * is no API key, no second backend and nothing to connect: close the tab and
 * the agent loses the tools again.
 */
(function () {
  const DEFAULT_AGENT = 'assistant';

  function ready(fn) {
    if (window.Pinnwall) return fn();
    window.addEventListener('pinnwall:ready', fn, { once: true });
  }

  ready(() => {
    const P = window.Pinnwall;

    if (!document.modelContext?.registerTool) {
      console.info('[pinnwall] WebMCP not available in this browser - tools not registered.');
      return;
    }

    /* ------------------------------ Helpers ------------------------------ */

    const text = (value) => ({ content: [{ type: 'text', text: String(value) }] });

    const fail = (message) => {
      throw new Error(message);
    };

    /** Agents name things the way a human would, so accept names as well as ids. */
    function resolveBoard(ref) {
      const boards = P.state.boards;
      if (!boards.length) fail('There are no boards yet. Use create_board first.');
      if (!ref) {
        const current = boards.find((b) => b.id === P.state.view);
        return current || fail('No board is open. Pass a board name or id.');
      }

      const needle = String(ref).trim().toLowerCase();
      return boards.find((b) => b.id === ref)
        || boards.find((b) => b.name.toLowerCase() === needle)
        || boards.find((b) => b.name.toLowerCase().includes(needle))
        || fail(`No board matches "${ref}". Available: ${boards.map((b) => b.name).join(', ')}`);
    }

    async function loadBoard(ref) {
      const board = resolveBoard(ref);
      const data = await P.api('GET', `/boards/${board.id}`);
      return { board, columns: data.columns, notes: data.notes };
    }

    function resolveColumn(columns, ref) {
      if (!ref) return columns[0] || fail('This board has no columns.');
      const needle = String(ref).trim().toLowerCase();
      return columns.find((c) => c.id === ref)
        || columns.find((c) => c.name.toLowerCase() === needle)
        || columns.find((c) => c.name.toLowerCase().includes(needle))
        || fail(`No column matches "${ref}". Available: ${columns.map((c) => c.name).join(', ')}`);
    }

    function resolveNote(notes, ref) {
      if (!ref) fail('A note id or a distinctive piece of its text is required.');
      const needle = String(ref).trim().toLowerCase();
      const byId = notes.find((n) => n.id === ref);
      if (byId) return byId;

      const matches = notes.filter((n) => n.text.toLowerCase().includes(needle));
      if (matches.length === 1) return matches[0];
      if (matches.length > 1) {
        fail(`"${ref}" matches ${matches.length} notes. Use the note id instead: `
          + matches.map((n) => `${n.id} (${n.text.slice(0, 40)})`).join('; '));
      }
      return fail(`No note matches "${ref}".`);
    }

    /** Keeps the human's screen in step with what the agent just did. */
    async function refresh() {
      await P.loadBoards();
      await P.show(P.state.view);
    }

    function describe(board, columns, notes) {
      const lines = [`Board "${board.name}" (${board.id})`];
      columns.forEach((column) => {
        const inColumn = notes.filter((n) => n.column === column.id);
        lines.push(`\n## ${column.name} (${inColumn.length})`);
        inColumn.forEach((note) => {
          const marks = [];
          if (note.author === 'agent') marks.push(`by ${note.agentName || 'agent'}`);
          if (note.claim) marks.push(`claimed by ${note.claim.agentName || note.claim.by}`);
          if (note.comments?.length) marks.push(`${note.comments.length} comment(s)`);
          lines.push(`- [${note.id}] ${note.text}${marks.length ? `  (${marks.join(', ')})` : ''}`);
        });
      });
      return lines.join('\n');
    }

    const BOARD_PROP = { type: 'string', description: 'Board name or id. Defaults to the board currently open.' };
    const AGENT_PROP = { type: 'string', description: 'Your name, shown on the note so the human can see who acted.' };

    const tool = (definition) => document.modelContext.registerTool(definition);

    /* ------------------------------- Reading ----------------------------- */

    tool({
      name: 'list_boards',
      description: 'List every board on this Pinnwall, with the name and id of each.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => {
        await P.loadBoards();
        if (!P.state.boards.length) return text('No boards yet.');
        return text(P.state.boards.map((b) => `- ${b.name} (${b.id})`).join('\n'));
      },
    });

    tool({
      name: 'get_board',
      description: 'Read a whole board: its columns, every note in order, and who created, '
        + 'claimed or commented on each one. Call this before changing anything.',
      inputSchema: { type: 'object', properties: { board: BOARD_PROP } },
      execute: async ({ board: ref }) => {
        const { board, columns, notes } = await loadBoard(ref);
        return text(describe(board, columns, notes));
      },
    });

    /* -------------------------------- Notes ------------------------------ */

    tool({
      name: 'create_note',
      description: 'Add a sticky note to a column. The note is marked as written by an agent.',
      inputSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'The note text.' },
          column: { type: 'string', description: 'Column name or id. Defaults to the first column.' },
          board: BOARD_PROP,
          agent: AGENT_PROP,
        },
        required: ['text'],
      },
      execute: async ({ text: body, column: columnRef, board: ref, agent }) => {
        const { board, columns } = await loadBoard(ref);
        const column = resolveColumn(columns, columnRef);
        const note = await P.api('POST', `/boards/${board.id}/notes`, {
          column: column.id,
          text: body,
          author: 'agent',
          agentName: agent || DEFAULT_AGENT,
        });
        await refresh();
        return text(`Added "${body}" to ${column.name}. Note id ${note.id}.`);
      },
    });

    tool({
      name: 'update_note',
      description: 'Rewrite the text of an existing note.',
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Note id, or a distinctive piece of its current text.' },
          text: { type: 'string', description: 'The new text.' },
          board: BOARD_PROP,
        },
        required: ['note', 'text'],
      },
      execute: async ({ note: noteRef, text: body, board: ref }) => {
        const { board, notes } = await loadBoard(ref);
        const note = resolveNote(notes, noteRef);
        await P.api('PATCH', `/boards/${board.id}/notes/${note.id}`, { text: body });
        await refresh();
        return text(`Note ${note.id} now reads "${body}".`);
      },
    });

    tool({
      name: 'move_note',
      description: 'Move a note to another column, optionally to a specific position in it.',
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Note id, or a distinctive piece of its text.' },
          column: { type: 'string', description: 'Target column name or id.' },
          position: { type: 'integer', description: 'Zero-based position in the target column. Defaults to the top.' },
          board: BOARD_PROP,
        },
        required: ['note', 'column'],
      },
      execute: async ({ note: noteRef, column: columnRef, position, board: ref }) => {
        const { board, columns, notes } = await loadBoard(ref);
        const note = resolveNote(notes, noteRef);
        const column = resolveColumn(columns, columnRef);
        await P.api('PATCH', `/boards/${board.id}/notes/${note.id}`, {
          column: column.id,
          position: position ?? 0,
        });
        await refresh();
        return text(`Moved "${note.text.slice(0, 40)}" to ${column.name}.`);
      },
    });

    tool({
      name: 'delete_note',
      description: 'Delete a note. Prefer moving it to a Done column unless the human asked for deletion.',
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Note id, or a distinctive piece of its text.' },
          board: BOARD_PROP,
        },
        required: ['note'],
      },
      execute: async ({ note: noteRef, board: ref }) => {
        const { board, notes } = await loadBoard(ref);
        const note = resolveNote(notes, noteRef);
        await P.api('DELETE', `/boards/${board.id}/notes/${note.id}`);
        await refresh();
        return text(`Deleted "${note.text.slice(0, 40)}".`);
      },
    });

    /* --------------------- Working out loud on the board ------------------ */

    tool({
      name: 'claim_note',
      description: 'Mark a note as the one you are working on right now. The claim shows on the '
        + 'board immediately, so the human can see what you picked up. Release it when done.',
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Note id, or a distinctive piece of its text.' },
          board: BOARD_PROP,
          agent: AGENT_PROP,
        },
        required: ['note'],
      },
      execute: async ({ note: noteRef, board: ref, agent }) => {
        const { board, notes } = await loadBoard(ref);
        const note = resolveNote(notes, noteRef);
        await P.api('POST', `/boards/${board.id}/notes/${note.id}/claim`, {
          by: 'agent',
          agentName: agent || DEFAULT_AGENT,
        });
        await refresh();
        return text(`Claimed "${note.text.slice(0, 40)}".`);
      },
    });

    tool({
      name: 'release_note',
      description: 'Give up your claim on a note, whether or not you finished it.',
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Note id, or a distinctive piece of its text.' },
          board: BOARD_PROP,
        },
        required: ['note'],
      },
      execute: async ({ note: noteRef, board: ref }) => {
        const { board, notes } = await loadBoard(ref);
        const note = resolveNote(notes, noteRef);
        await P.api('POST', `/boards/${board.id}/notes/${note.id}/release`);
        await refresh();
        return text(`Released "${note.text.slice(0, 40)}".`);
      },
    });

    tool({
      name: 'comment_on_note',
      description: 'Leave a comment on a note - what you did, what you need, what you decided. '
        + 'The human reads and answers it on the note itself.',
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Note id, or a distinctive piece of its text.' },
          text: { type: 'string', description: 'The comment.' },
          board: BOARD_PROP,
          agent: AGENT_PROP,
        },
        required: ['note', 'text'],
      },
      execute: async ({ note: noteRef, text: body, board: ref, agent }) => {
        const { board, notes } = await loadBoard(ref);
        const note = resolveNote(notes, noteRef);
        await P.api('POST', `/boards/${board.id}/notes/${note.id}/comments`, {
          text: body,
          author: 'agent',
          agentName: agent || DEFAULT_AGENT,
        });
        await refresh();
        return text(`Commented on "${note.text.slice(0, 40)}".`);
      },
    });

    /* ------------------------- Boards and columns ------------------------ */

    tool({
      name: 'create_board',
      description: 'Create a new board. It starts with the columns To do, In progress and Done.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Board name.' },
          color: {
            type: 'string',
            description: 'One of yellow, orange, red, pink, purple, blue, teal, green, or a #rrggbb value.',
          },
        },
        required: ['name'],
      },
      execute: async ({ name, color }) => {
        const board = await P.api('POST', '/boards', { name, color });
        await P.loadBoards();
        await P.show(board.id);
        return text(`Created board "${board.name}" (${board.id}) and opened it.`);
      },
    });

    tool({
      name: 'create_column',
      description: 'Add a column to a board.',
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string' }, board: BOARD_PROP },
        required: ['name'],
      },
      execute: async ({ name, board: ref }) => {
        const board = resolveBoard(ref);
        const column = await P.api('POST', `/boards/${board.id}/columns`, { name });
        await refresh();
        return text(`Added column "${column.name}" to ${board.name}.`);
      },
    });

    tool({
      name: 'rename_column',
      description: 'Rename a column.',
      inputSchema: {
        type: 'object',
        properties: {
          column: { type: 'string', description: 'Current column name or id.' },
          name: { type: 'string', description: 'The new name.' },
          board: BOARD_PROP,
        },
        required: ['column', 'name'],
      },
      execute: async ({ column: columnRef, name, board: ref }) => {
        const { board, columns } = await loadBoard(ref);
        const column = resolveColumn(columns, columnRef);
        await P.api('PATCH', `/boards/${board.id}/columns/${column.id}`, { name });
        await refresh();
        return text(`Renamed "${column.name}" to "${name}".`);
      },
    });

    /* ------------------------------ The screen --------------------------- */

    tool({
      name: 'focus_board',
      description: 'Switch the board the human is looking at. Nothing is written - this only '
        + 'changes what is on their screen, so they can follow along while you work.',
      inputSchema: {
        type: 'object',
        properties: {
          board: { type: 'string', description: 'Board name or id, or "all" for the merged all-boards view.' },
        },
        required: ['board'],
      },
      execute: async ({ board: ref }) => {
        if (String(ref).trim().toLowerCase() === 'all') {
          await P.show(P.OVERVIEW);
          return text('Showing the all-boards view.');
        }
        const board = resolveBoard(ref);
        await P.show(board.id);
        return text(`Now showing "${board.name}".`);
      },
    });

    console.info('[pinnwall] WebMCP tools registered.');
  });
}());
