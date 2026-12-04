import mongoose from 'mongoose';
import Document from '../models/Document.js';
import Message from '../models/Message.js';
import { askQuestion, RagError } from '../services/ragClient.js';

const MAX_QUESTION_LENGTH = 1000; // same limit as the RAG service

// Builds an Error carrying an HTTP status and a stable code.
// `expose = true` lets the error handler show the message of a 5xx error.
function httpError(status, message, code, expose = false) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.expose = expose;
  return err;
}

// The RAG service lost its index while MongoDB still says "ready".
// Make MongoDB tell the truth, then report it.
async function failLostIndex(doc) {
  doc.status = 'error';
  doc.errorMessage =
    "L'index de ce document est introuvable. Supprimez le document et importez-le à nouveau.";
  await doc.save();
  return httpError(
    409,
    "L'index de ce document est introuvable. Supprimez-le et importez-le à nouveau.",
    'INDEX_NOT_FOUND'
  );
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
  let result;
  try {
    result = await askQuestion({
      documentId: doc._id.toString(),
      question,
    });
  } catch (err) {
    if (!(err instanceof RagError)) throw err;
    switch (err.code) {
      case 'LLM_UNAVAILABLE':
        throw httpError(
          503,
          "Le service d'IA est indisponible, réessayez plus tard.",
          'LLM_UNAVAILABLE',
          true
        );
      case 'ANSWER_FAILED':
        throw httpError(
          502,
          "L'IA n'a pas réussi à répondre. Réessayez.",
          'ANSWER_FAILED',
          true
        );
      case 'INDEX_NOT_FOUND':
        throw await failLostIndex(doc);
      default:
        throw err; // unknown: stays hidden behind the generic 500
    }
  }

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

// GET /api/documents/:id/messages
// Returns the whole conversation, oldest first. Works for any document
// status: reading stored messages does not need the RAG service.
export async function listMessages(req, res) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de document invalide.', 'INVALID_ID');
  }
  const exists = await Document.exists({ _id: id });
  if (!exists) {
    throw httpError(404, 'Document introuvable.', 'DOCUMENT_NOT_FOUND');
  }
  const messages = await Message.find({ documentId: id }).sort({
    createdAt: 1,
    _id: 1, // tie-breaker if two messages share the same millisecond
  });
  res.json(messages);
}
