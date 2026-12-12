import mongoose from 'mongoose';
import Note from '../models/Note.js';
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

// POST /api/notes   { courseId, title, body?, documentId?, page?, messageId? }
export async function createNote(req, res) {
  const body = req.body ?? {};
  const course = await findOwnCourse(body.courseId, req.userId);
  const fields = readText(body, false);
  const link = await readSourceLink(body, req.userId, course._id);
  const note = await Note.create({ owner: req.userId, course: course._id, ...fields, ...link });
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
