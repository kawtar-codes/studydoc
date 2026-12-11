import { Router } from 'express';
import {
  listNotes,
  createNote,
  getNote,
  updateNote,
  deleteNote,
} from '../controllers/noteController.js';

const router = Router();

router.get('/', listNotes);
router.post('/', createNote);
router.get('/:id', getNote);
router.patch('/:id', updateNote);
router.delete('/:id', deleteNote);

export default router;
