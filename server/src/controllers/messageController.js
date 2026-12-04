import mongoose from 'mongoose';
import Document from '../models/Document.js';
import Message from '../models/Message.js';
import { askQuestion } from '../services/ragClient.js';

const MAX_QUESTION_LENGTH = 1000; // same limit as the RAG service

// Builds an Error carrying an HTTP status and a stable code.
// The error handler in index.js will turn it into a JSON response.
function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

// POST /api/documents/:id/messages   body: { "question": "..." }
export async function askInDocument(req, res) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de document invalide.', 'INVALID_ID');
  }

  // 1. Validate the input first: it is cheap and needs no database.
  const question =
    typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question) {
    throw httpError(400, 'La question ne peut pas être vide.', 'EMPTY_QUESTION');
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    throw httpError(
      400,
      `La question est trop longue (${MAX_QUESTION_LENGTH} caractères maximum).`,
      'QUESTION_TOO_LONG'
    );
  }

  // 2. The document must exist and be ready.
  const doc = await Document.findById(id);
  if (!doc) {
    throw httpError(404, 'Document introuvable.', 'DOCUMENT_NOT_FOUND');
  }
  if (doc.status !== 'ready') {
    throw httpError(
      409,
      "Ce document n'est pas prêt pour les questions.",
      'DOCUMENT_NOT_READY'
    );
  }

  // 3. Ask the RAG service. The MongoDB _id is the shared identifier.
  const result = await askQuestion({
    documentId: doc._id.toString(),
    question,
  });

  // 4. Store the exchange (refusals included) and return it.
  const message = await Message.create({
    documentId: doc._id,
    question,
    answer: result.answer,
    refused: result.refused,
    sources: result.sources,
  });

  res.status(201).json(message);
}
