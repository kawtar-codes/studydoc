import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import { indexDocument, deleteIndex, RagError } from '../services/ragClient.js';
import { removeDocument, removeFile } from '../services/documentRemoval.js';
import { findOwnCourse } from './courseController.js';
import { UPLOADS_DIR } from '../middleware/upload.js';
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

// RAG errors after which no index can exist on the RAG side
const NO_INDEX_LEFT = ['INVALID_FILE', 'EMPTY_PDF', 'ALREADY_INDEXED'];

// Background indexing: sends the PDF to the RAG service and saves the final
// status (ready or error). The upload request has already been answered;
// the browser polls GET /documents/:id until the status changes.
// The request sent to /index is exactly the same as before: only *when*
// Express waits for it changed.
async function indexInBackground(doc, filePath) {
  let update;
  try {
    const result = await indexDocument({
      documentId: doc._id,
      filePath,
      originalName: doc.originalName,
    });
    update = {
      $set: { status: 'ready', nbPages: result.nbPages, nbChunks: result.nbChunks },
      $unset: { errorMessage: 1 },
    };
  } catch (err) {
    let errorMessage;
    if (err instanceof RagError) {
      errorMessage = err.message;
      if (!NO_INDEX_LEFT.includes(err.code)) {
        // The RAG service may have kept a partial or late index: best-effort cleanup
        deleteIndex(doc._id).catch(() => {});
      }
    } else {
      console.error('Unexpected error while indexing:', err);
      errorMessage = "Erreur interne pendant l'indexation";
    }
    update = { $set: { status: 'error', errorMessage } };
  }

  // updateOne with status "indexing" in the filter, not doc.save(): if the
  // student deleted the document while it was indexing, nothing matches and
  // we must not bring it back. The RAG index it just built is then an
  // orphan, so it is removed.
  const { matchedCount } = await Document.updateOne(
    { _id: doc._id, status: 'indexing' },
    update
  );
  if (matchedCount === 0 && update.$set.status === 'ready') {
    deleteIndex(doc._id).catch(() => {});
  }
}

// GET /api/documents            all the student's documents
// GET /api/documents?course=ID   only those of one course
export async function listDocuments(req, res) {
  const filter = { owner: req.userId };
  if (req.query.course !== undefined) {
    if (!mongoose.isValidObjectId(req.query.course)) {
      throw httpError(400, 'Identifiant de cours invalide.', 'INVALID_ID');
    }
    filter.course = req.query.course;
  }
  const docs = await Document.find(filter).sort({ createdAt: -1 });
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
    // Multer has parsed the text fields too: courseId must be one of the
    // student's courses
    const course = await findOwnCourse(req.body?.courseId, req.userId);
    doc = await Document.create({
      owner: req.userId,
      course: course._id,
      originalName: originalname,
      storedName: filename,
      size,
    });
  } catch (err) {
    await removeFile(filename); // no orphan file if validation or saving failed
    throw err;
  }

  // Answer at once with status "indexing"; it becomes "ready" or "error" later.
  res.status(201).json(doc);
  // Not awaited, so every error must be caught here: an unhandled rejection
  // would stop the whole server.
  indexInBackground(doc, filePath).catch((err) =>
    console.error(`Indexing of ${doc._id} could not be saved:`, err)
  );
}

// DELETE /api/documents/:id   (order and reasons: services/documentRemoval.js)
export async function deleteDocument(req, res) {
  const doc = await findOwnDocument(req.params.id, req.userId);
  await removeDocument(doc);
  res.status(204).end();
}

// GET /api/documents/:id/file   the stored PDF, for the viewer in the study page
export async function getDocumentFile(req, res) {
  const doc = await findOwnDocument(req.params.id, req.userId);
  if (!doc.storedName) {
    throw httpError(404, 'Fichier introuvable.', 'FILE_NOT_FOUND');
  }
  // inline: the browser shows it instead of downloading it.
  // filename*: RFC 5987 encoding, so accents survive.
  const filename = encodeURIComponent(doc.originalName);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename*=UTF-8''${filename}`,
    'Cache-Control': 'private, max-age=3600', // only this browser may cache it
    'X-Content-Type-Options': 'nosniff',
  });
  // sendFile streams the file (no full copy in memory) and handles Range
  // requests, which PDF viewers use to load big files page by page.
  await new Promise((resolve, reject) => {
    res.sendFile(doc.storedName, { root: UPLOADS_DIR }, (err) => {
      if (!err) return resolve();
      if (err.code === 'ENOENT') {
        return reject(httpError(404, 'Fichier introuvable.', 'FILE_NOT_FOUND'));
      }
      reject(err);
    });
  });
}
