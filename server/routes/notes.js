import { Router } from 'express';

import {
  assertId,
  createNote,
  deleteNote,
  listNotes,
  updateNote,
} from '../lib/storage.js';

const router = Router();

router.get('/:boardId/notes', async (req, res) => {
  assertId(req.params.boardId, 'boardId');
  res.json(await listNotes(req.params.boardId));
});

router.post('/:boardId/notes', async (req, res) => {
  assertId(req.params.boardId, 'boardId');
  res.status(201).json(await createNote(req.params.boardId, req.body ?? {}));
});

router.patch('/:boardId/notes/:noteId', async (req, res) => {
  const { boardId, noteId } = req.params;
  assertId(boardId, 'boardId');
  assertId(noteId, 'noteId');
  res.json(await updateNote(boardId, noteId, req.body ?? {}));
});

router.delete('/:boardId/notes/:noteId', async (req, res) => {
  const { boardId, noteId } = req.params;
  assertId(boardId, 'boardId');
  assertId(noteId, 'noteId');
  await deleteNote(boardId, noteId);
  res.status(204).end();
});

export default router;
