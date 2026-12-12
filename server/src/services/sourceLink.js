import mongoose from 'mongoose';
import Document from '../models/Document.js';
import Message from '../models/Message.js';
import { httpError } from '../utils/httpError.js';

// Notes and cards can point back to a document, a page and the question
// they come from. This checks that link before saving it: the document must
// be the student's own and in the same course, the message must be about
// that document, and the page must exist in it.
export async function readSourceLink(body, userId, courseId) {
  const link = { document: null, page: null, sourceMessage: null };
  if (body.documentId == null || body.documentId === '') return link;

  if (!mongoose.isValidObjectId(body.documentId)) {
    throw httpError(400, 'Identifiant de document invalide.', 'INVALID_ID');
  }
  const doc = await Document.findOne({ _id: body.documentId, owner: userId, course: courseId });
  if (!doc) throw httpError(404, 'Document introuvable dans ce cours.', 'DOCUMENT_NOT_FOUND');
  link.document = doc._id;

  if (body.page != null) {
    const page = Number(body.page);
    const tooFar = Number.isInteger(doc.nbPages) && page > doc.nbPages;
    if (!Number.isInteger(page) || page < 1 || tooFar) {
      throw httpError(400, 'Numéro de page invalide.', 'INVALID_PAGE');
    }
    link.page = page;
  }

  if (body.messageId != null) {
    if (!mongoose.isValidObjectId(body.messageId)) {
      throw httpError(400, 'Identifiant de message invalide.', 'INVALID_ID');
    }
    const exists = await Message.exists({ _id: body.messageId, owner: userId, documentId: doc._id });
    if (!exists) throw httpError(404, 'Question introuvable.', 'MESSAGE_NOT_FOUND');
    link.sourceMessage = body.messageId;
  }
  return link;
}
