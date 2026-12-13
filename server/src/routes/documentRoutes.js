import { Router } from 'express';
import {
  listDocuments,
  getDocument,
  uploadDocument,
  deleteDocument,
  getDocumentFile,
} from '../controllers/documentController.js';
import {
  askInDocument,
  listMessages,
} from '../controllers/messageController.js';
import { noteDraft, quizDraft } from '../controllers/draftController.js';
import { uploadPdf } from '../middleware/upload.js';

const router = Router();

router.get('/', listDocuments);
router.post('/', uploadPdf, uploadDocument);
router.get('/:id', getDocument);
router.get('/:id/file', getDocumentFile);
router.delete('/:id', deleteDocument);

// Chat: a message belongs to a document
router.post('/:id/messages', askInDocument);
router.get('/:id/messages', listMessages);

// AI drafts from the conversation (reviewed by the student before saving)
router.post('/:id/note-draft', noteDraft);
router.post('/:id/quiz-draft', quizDraft);

export default router;
