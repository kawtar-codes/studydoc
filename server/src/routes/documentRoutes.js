import { Router } from 'express';
import {
  listDocuments,
  getDocument,
  uploadDocument,
  deleteDocument,
} from '../controllers/documentController.js';
import { uploadPdf } from '../middleware/upload.js';

const router = Router();

router.get('/', listDocuments);
router.post('/', uploadPdf, uploadDocument);
router.get('/:id', getDocument);
router.delete('/:id', deleteDocument);

export default router;
