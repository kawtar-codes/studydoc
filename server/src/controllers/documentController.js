import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import Message from '../models/Message.js';
import { UPLOADS_DIR } from '../middleware/upload.js';
import { indexDocument, deleteIndex, RagError } from '../services/ragClient.js';
import { httpError } from '../utils/httpError.js';

// Finds one of the student's own documents. Someone else's document answers
// 404 exactly like a missing one: its existence is not revealed.
export async function findOwnDocument(id, userId) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de document invalide.', 'INVALID_ID');
  }
  const doc = await Document.findOne({ _id: id, owner: userId });
  if (!doc) throw httpError(404, 'Document introuvable.', 'DOCUMENT_NOT_FOUND');
  return doc;
}

// Real PDFs start with the bytes "%PDF-" (the client-sent mimetype can be faked)
async function isPdf(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(5);
    await handle.read(buf, 0, 5, 0);
    return buf.toString('latin1') === '%PDF-';
  } finally {
    await handle.close();
  }
}

const removeFile = (storedName) =>
  fs.rm(path.join(UPLOADS_DIR, storedName), { force: true });

// RAG errors after which no index can exist on the RAG side
const NO_INDEX_LEFT = ['INVALID_FILE', 'EMPTY_PDF', 'ALREADY_INDEXED'];

// Sends the PDF to the RAG service and saves the final status (ready or error).
// Express waits for the answer (synchronous indexing, 120 s timeout in ragClient).
async function indexOrFail(doc, filePath) {
  try {
    const result = await indexDocument({
      documentId: doc._id,
      filePath,
      originalName: doc.originalName,
    });
    doc.status = 'ready';
    doc.nbPages = result.nbPages;
    doc.nbChunks = result.nbChunks;
    doc.errorMessage = undefined;
  } catch (err) {
    doc.status = 'error';
    if (err instanceof RagError) {
      doc.errorMessage = err.message;
      if (!NO_INDEX_LEFT.includes(err.code)) {
        // The RAG service may have kept a partial or late index: best-effort cleanup,
        // not awaited (a frozen service would delay the response), failures ignored
        deleteIndex(doc._id).catch(() => {});
      }
    } else {
      console.error('Unexpected error while indexing:', err);
      doc.errorMessage = "Erreur interne pendant l'indexation";
    }
  }
  await doc.save();
}

export async function listDocuments(req, res) {
  const docs = await Document.find({ owner: req.userId }).sort({ createdAt: -1 });
  res.json(docs);
}

export async function getDocument(req, res) {
  res.json(await findOwnDocument(req.params.id, req.userId));
}

// Runs after the uploadPdf middleware: the file is already saved on disk
export async function uploadDocument(req, res) {
  if (!req.file) {
    throw httpError(
      400,
      'Aucun fichier reçu (le champ doit s’appeler "file").',
      'NO_FILE'
    );
  }
  const { filename, originalname, size, path: filePath } = req.file;

  let doc;
  try {
    if (!(await isPdf(filePath))) {
      throw httpError(
        400,
        "Le fichier n'est pas un PDF valide.",
        'INVALID_FILE_CONTENT'
      );
    }
    doc = await Document.create({
      owner: req.userId,
      originalName: originalname,
      storedName: filename,
      size,
    });
  } catch (err) {
    await removeFile(filename); // no orphan file if validation or saving failed
    throw err;
  }

  // status is "indexing" in MongoDB while we wait; becomes "ready" or "error"
  await indexOrFail(doc, filePath);
  res.status(201).json(doc);
}

// Order: RAG index, PDF file, the document's messages, then the MongoDB record.
// The RAG step is best effort: the student can always delete a document,
// even when the AI service is down (an orphan index only wastes space).
// Messages go before the record: the record is what makes them reachable,
// so a failure here leaves a document the student can simply delete again.
export async function deleteDocument(req, res) {
  const doc = await findOwnDocument(req.params.id, req.userId);

  try {
    await deleteIndex(doc._id);
  } catch (err) {
    const alreadyGone = err instanceof RagError && err.code === 'INDEX_NOT_FOUND';
    if (!alreadyGone) {
      console.error(`Could not delete RAG index of ${doc._id}: ${err.message}`);
    }
  }

  if (doc.storedName) await removeFile(doc.storedName);
  await Message.deleteMany({ documentId: doc._id });
  await doc.deleteOne();
  res.status(204).end();
}
