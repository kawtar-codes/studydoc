import mongoose from 'mongoose';
import Note from '../models/Note.js';
import Message from '../models/Message.js';
import { findOwnCourse } from './courseController.js';
import { readSourceLink } from '../services/sourceLink.js';
import { httpError } from '../utils/httpError.js';

// The document's name comes with each note, for "Source : chap2.pdf, p. 14"
const withDocumentName = (query) => query.populate('document', 'originalName');

async function findOwnNote(id, userId) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de note invalide.', 'INVALID_ID');
  }
  const note = await withDocumentName(Note.findOne({ _id: id, owner: userId }));
  if (!note) throw httpError(404, 'Note introuvable.', 'NOTE_NOT_FOUND');
  return note;
}

function readText(body, partial) {
  const fields = {};
  if (!partial || body.title !== undefined) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) throw httpError(400, 'Le titre est obligatoire.', 'TITLE_REQUIRED');
    fields.title = title;
  }
  if (body.body !== undefined) {
    if (typeof body.body !== 'string') {
      throw httpError(400, 'Le contenu de la note doit être du texte.', 'VALIDATION_ERROR');
    }
    fields.body = body.body;
  }
  return fields;
}

// GET /api/notes?course=ID   most recently edited first
export async function listNotes(req, res) {
  const course = await findOwnCourse(req.query.course, req.userId);
  const notes = await withDocumentName(
    Note.find({ owner: req.userId, course: course._id }).sort({ updatedAt: -1 })
  );
  res.json(notes);
}

const MAX_SOURCE_MESSAGES = 100;

// A note built from several turns of a conversation: { origin: 'conversation'
// (compiled) or 'ai' (written by the AI), documentId, messageIds: [...] }. Every message must be the student's own
// and about that document.
async function readConversationSource(body, userId, documentId) {
  if (body.origin === undefined) return {};
  if (body.origin !== 'conversation' && body.origin !== 'ai') {
    throw httpError(400, 'Origine de note inconnue.', 'VALIDATION_ERROR');
  }
  if (!documentId) {
    throw httpError(400, 'Une note de conversation doit indiquer son document.', 'DOCUMENT_REQUIRED');
  }
  const ids = body.messageIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_SOURCE_MESSAGES) {
    throw httpError(400, 'Choisissez au moins une question de la conversation.', 'MESSAGES_REQUIRED');
  }
  const unique = [...new Set(ids.map(String))];
  if (!unique.every((id) => mongoose.isValidObjectId(id))) {
    throw httpError(400, 'Identifiant de message invalide.', 'INVALID_ID');
  }
  const found = await Message.countDocuments({ _id: { $in: unique }, owner: userId, documentId });
  if (found !== unique.length) throw httpError(404, 'Question introuvable.', 'MESSAGE_NOT_FOUND');
  return { origin: body.origin, sourceMessages: unique };
}

// POST /api/notes   { courseId, title, body?, documentId?, page?, messageId? }
//               or  { courseId, title, body, documentId, origin: 'conversation', messageIds }
export async function createNote(req, res) {
  const body = req.body ?? {};
  const course = await findOwnCourse(body.courseId, req.userId);
  const fields = readText(body, false);
  const link = await readSourceLink(body, req.userId, course._id);
  const conversation = await readConversationSource(body, req.userId, link.document);
  const note = await Note.create({ owner: req.userId, course: course._id, ...fields, ...link, ...conversation });
  await note.populate('document', 'originalName');
  res.status(201).json(note);
}

// GET /api/notes/:id
export async function getNote(req, res) {
  res.json(await findOwnNote(req.params.id, req.userId));
}

// PATCH /api/notes/:id   { title?, body? }  (the source link never changes)
export async function updateNote(req, res) {
  const note = await findOwnNote(req.params.id, req.userId);
  note.set(readText(req.body ?? {}, true));
  await note.save();
  res.json(note);
}

// DELETE /api/notes/:id
export async function deleteNote(req, res) {
  const note = await findOwnNote(req.params.id, req.userId);
  await note.deleteOne();
  res.status(204).end();
}
