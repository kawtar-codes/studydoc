import mongoose from 'mongoose';
import Document from '../models/Document.js';
import Message from '../models/Message.js';
import { generateNote, generateQuiz, RagError } from '../services/ragClient.js';
import { httpError } from '../utils/httpError.js';

// AI drafts made from a conversation. Nothing is saved here: the student
// reviews the draft, then saves it with POST /api/notes or /api/card-sets.

const MAX_MESSAGES = 10; // same limit as the AI service (CONVERSATION_TOO_LONG)
const QUIZ_COUNTS = { min: 3, max: 15, default: 5 };

async function findReadyDocument(id, userId) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de document invalide.', 'INVALID_ID');
  }
  const doc = await Document.findOne({ _id: id, owner: userId });
  if (!doc) throw httpError(404, 'Document introuvable.', 'DOCUMENT_NOT_FOUND');
  if (doc.status !== 'ready') {
    throw httpError(409, "Ce document n'est pas prêt.", 'DOCUMENT_NOT_READY');
  }
  return doc;
}

// The picked turns, oldest first, in the format of the AI service.
// required = false: the quiz may be made from the document alone.
async function readConversation(body, userId, documentId, required) {
  const ids = body.messageIds ?? [];
  if (!Array.isArray(ids) || (required && ids.length === 0)) {
    throw httpError(400, 'Choisissez au moins une question de la conversation.', 'MESSAGES_REQUIRED');
  }
  const unique = [...new Set(ids.map(String))];
  if (unique.length > MAX_MESSAGES) {
    throw httpError(
      400,
      `L'IA accepte au plus ${MAX_MESSAGES} échanges à la fois. Retirez-en quelques-uns.`,
      'CONVERSATION_TOO_LONG'
    );
  }
  if (!unique.every((id) => mongoose.isValidObjectId(id))) {
    throw httpError(400, 'Identifiant de message invalide.', 'INVALID_ID');
  }
  const messages = await Message.find({ _id: { $in: unique }, owner: userId, documentId }).sort({
    createdAt: 1,
    _id: 1,
  });
  if (messages.length !== unique.length) {
    throw httpError(404, 'Question introuvable.', 'MESSAGE_NOT_FOUND');
  }
  const usable = messages.filter((m) => !m.refused);
  if (required && usable.length === 0) {
    throw httpError(
      400,
      'Ces questions n’ont pas de réponse dans le document : rien à rédiger.',
      'EMPTY_CONVERSATION'
    );
  }
  return {
    ids: usable.map((m) => m._id.toString()),
    conversation: usable.map((m) => ({
      question: m.question,
      answer: m.answer,
      pages: [...new Set(m.sources.map((s) => s.page))],
    })),
  };
}

async function callAi(doc, call) {
  try {
    return await call();
  } catch (err) {
    if (!(err instanceof RagError)) throw err;
    switch (err.code) {
      case 'LLM_UNAVAILABLE':
        throw httpError(
          503,
          "L'IA n'a pas répondu à temps ou est indisponible. Réessayez, ou utilisez le brouillon sans IA.",
          'LLM_UNAVAILABLE',
          true
        );
      case 'EMPTY_CONVERSATION':
      case 'CONVERSATION_TOO_LONG':
        throw httpError(400, err.message, err.code);
      case 'GENERATION_FAILED':
        throw httpError(
          502,
          "L'IA n'a rien produit de vérifiable à partir du document. Réessayez, ou utilisez le brouillon sans IA.",
          'GENERATION_FAILED',
          true
        );
      case 'INDEX_NOT_FOUND':
        // Same as the chat: make MongoDB tell the truth, then report it.
        doc.status = 'error';
        doc.errorMessage =
          "L'index de ce document est introuvable. Supprimez le document et importez-le à nouveau.";
        await doc.save();
        throw httpError(
          409,
          "L'index de ce document est introuvable. Supprimez-le et importez-le à nouveau.",
          'INDEX_NOT_FOUND'
        );
      default:
        throw err;
    }
  }
}

// POST /api/documents/:id/note-draft   { messageIds: [...] }
// -> { title, body, citedPages, messageIds, durationMs }
export async function noteDraft(req, res) {
  const doc = await findReadyDocument(req.params.id, req.userId);
  const { ids, conversation } = await readConversation(req.body ?? {}, req.userId, doc._id, true);
  const result = await callAi(doc, () => generateNote({ documentId: doc._id, conversation }));
  res.json({
    title: result.title,
    body: result.body,
    citedPages: result.citedPages,
    messageIds: ids,
    durationMs: result.durationMs,
  });
}

// POST /api/documents/:id/quiz-draft   { messageIds?: [...], count?: 3..15 }
// -> { items: [{ question, answer, pages, basis }], durationMs }
export async function quizDraft(req, res) {
  const body = req.body ?? {};
  const count = body.count ?? QUIZ_COUNTS.default;
  if (!Number.isInteger(count) || count < QUIZ_COUNTS.min || count > QUIZ_COUNTS.max) {
    throw httpError(
      400,
      `Le nombre de questions doit être entre ${QUIZ_COUNTS.min} et ${QUIZ_COUNTS.max}.`,
      'VALIDATION_ERROR'
    );
  }
  const doc = await findReadyDocument(req.params.id, req.userId);
  const { conversation } = await readConversation(body, req.userId, doc._id, false);
  const result = await callAi(doc, () => generateQuiz({ documentId: doc._id, conversation, count }));
  res.json({ items: result.items, durationMs: result.durationMs });
}
