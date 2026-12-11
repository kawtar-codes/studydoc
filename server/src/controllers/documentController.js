import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import { indexDocument, deleteIndex, RagError } from '../services/ragClient.js';
import { removeDocument, removeFile } from '../services/documentRemoval.js';
import { findOwnCourse } from './courseController.js';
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

  // status is "indexing" in MongoDB while we wait; becomes "ready" or "error"
  await indexOrFail(doc, filePath);
  res.status(201).json(doc);
}

// DELETE /api/documents/:id   (order and reasons: services/documentRemoval.js)
export async function deleteDocument(req, res) {
  const doc = await findOwnDocument(req.params.id, req.userId);
  await removeDocument(doc);
  res.status(204).end();
}
