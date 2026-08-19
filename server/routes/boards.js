import { Router } from 'express';

import {
  assertId,
  createBoard,
  createColumn,
  deleteBoard,
  deleteColumn,
  getBoard,
  listBoards,
  listColumns,
  listNotes,
  updateBoard,
  updateColumn,
} from '../lib/storage.js';

const router = Router();

router.get('/', async (req, res) => {
  res.json(await listBoards());
});

router.post('/', async (req, res) => {
  res.status(201).json(await createBoard(req.body ?? {}));
});

// Alle Boards samt Spalten und Notizen - fuer die Uebersicht.
// Muss vor '/:boardId' stehen, sonst frisst der Parameter die Route.
router.get('/overview', async (req, res) => {
  const boards = await listBoards();
  const full = await Promise.all(boards.map(async (board) => ({
    board,
    columns: await listColumns(board.id),
    notes: await listNotes(board.id),
  })));
  res.json(full);
});

// Spalten + Notizen fuers initiale Rendering in einem Rutsch
router.get('/:boardId', async (req, res) => {
  const { boardId } = req.params;
  assertId(boardId, 'boardId');
  const [board, columns, notes] = await Promise.all([
    getBoard(boardId),
    listColumns(boardId),
    listNotes(boardId),
  ]);
  res.json({ board, columns, notes });
});

router.patch('/:boardId', async (req, res) => {
  assertId(req.params.boardId, 'boardId');
  res.json(await updateBoard(req.params.boardId, req.body ?? {}));
});

router.delete('/:boardId', async (req, res) => {
  assertId(req.params.boardId, 'boardId');
  await deleteBoard(req.params.boardId);
  res.status(204).end();
});

/* ------------------------------- Spalten ------------------------------- */

router.post('/:boardId/columns', async (req, res) => {
  assertId(req.params.boardId, 'boardId');
  res.status(201).json(await createColumn(req.params.boardId, req.body ?? {}));
});

router.patch('/:boardId/columns/:columnId', async (req, res) => {
  const { boardId, columnId } = req.params;
  res.json(await updateColumn(boardId, columnId, req.body ?? {}));
});

router.delete('/:boardId/columns/:columnId', async (req, res) => {
  const { boardId, columnId } = req.params;
  await deleteColumn(boardId, columnId);
  res.status(204).end();
});

export default router;
