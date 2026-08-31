import { Router } from 'express';

import {
  addComment,
  assertId,
  claimNote,
  createNote,
  deleteNote,
  listNotes,
  releaseNote,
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

/* ---------------- Claims and comments: who is working on what --------------- */

router.post('/:boardId/notes/:noteId/claim', async (req, res) => {
  const { boardId, noteId } = req.params;
  assertId(boardId, 'boardId');
  assertId(noteId, 'noteId');
  res.json(await claimNote(boardId, noteId, req.body ?? {}));
});

router.post('/:boardId/notes/:noteId/release', async (req, res) => {
  const { boardId, noteId } = req.params;
  assertId(boardId, 'boardId');
  assertId(noteId, 'noteId');
  res.json(await releaseNote(boardId, noteId));
});

router.post('/:boardId/notes/:noteId/comments', async (req, res) => {
  const { boardId, noteId } = req.params;
  assertId(boardId, 'boardId');
  assertId(noteId, 'noteId');
  res.status(201).json(await addComment(boardId, noteId, req.body ?? {}));
});

export default router;
