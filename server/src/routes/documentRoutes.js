import { Router } from 'express';
import {
  listDocuments,
  getDocument,
  createDocument,
  deleteDocument,
} from '../controllers/documentController.js';

const router = Router();

router.get('/', listDocuments);
router.post('/', createDocument);
router.get('/:id', getDocument);
router.delete('/:id', deleteDocument);

export default router;
