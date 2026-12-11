import fs from 'node:fs/promises';
import path from 'node:path';
import Message from '../models/Message.js';
import Note from '../models/Note.js';
import { UPLOADS_DIR } from '../middleware/upload.js';
import { deleteIndex, RagError } from './ragClient.js';

export const removeFile = (storedName) =>
  fs.rm(path.join(UPLOADS_DIR, storedName), { force: true });

// Everything that belongs to one document, in a safe order:
// RAG index, PDF file, links from notes, the document's messages, then the record.
// The RAG step is best effort: the student can always delete a document,
// even when the AI service is down (an orphan index only wastes space).
// Messages go before the record: the record is what makes them reachable,
// so a failure here leaves a document the student can simply delete again.
export async function removeDocument(doc) {
  try {
    await deleteIndex(doc._id);
  } catch (err) {
    const alreadyGone = err instanceof RagError && err.code === 'INDEX_NOT_FOUND';
    if (!alreadyGone) {
      console.error(`Could not delete RAG index of ${doc._id}: ${err.message}`);
    }
  }

  if (doc.storedName) await removeFile(doc.storedName);
  // Notes are the student's own writing: they stay, without the link
  await Note.updateMany(
    { document: doc._id },
    { $set: { document: null, page: null, sourceMessage: null } }
  );
  await Message.deleteMany({ documentId: doc._id });
  await doc.deleteOne();
}
