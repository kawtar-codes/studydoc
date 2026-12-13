import mongoose from 'mongoose';
import Course, { COURSE_COLORS, COURSE_ICONS } from '../models/Course.js';
import Document from '../models/Document.js';
import Note from '../models/Note.js';
import Card from '../models/Card.js';
import CardSet from '../models/CardSet.js';
import { removeDocument } from '../services/documentRemoval.js';
import { httpError } from '../utils/httpError.js';

// Finds one of the student's own courses (someone else's answers 404 too)
export async function findOwnCourse(id, userId) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de cours invalide.', 'INVALID_COURSE_ID');
  }
  const course = await Course.findOne({ _id: id, owner: userId });
  if (!course) throw httpError(404, 'Cours introuvable.', 'COURSE_NOT_FOUND');
  return course;
}

// "2027-01-20" → Date at midnight UTC; "" or null → null (no exam date)
function parseExamDate(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw httpError(400, "Date d'examen invalide (format AAAA-MM-JJ).", 'INVALID_DATE');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw httpError(400, "Date d'examen invalide.", 'INVALID_DATE');
  }
  return date;
}

// Copies only the fields a student may set, after checking them.
// partial = true for PATCH: absent fields are left unchanged.
function readCourseFields(body = {}, partial) {
  const fields = {};
  if (!partial || body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) throw httpError(400, 'Le nom du cours est obligatoire.', 'NAME_REQUIRED');
    fields.name = name;
  }
  if (body.color !== undefined) {
    if (!COURSE_COLORS.includes(body.color)) {
      throw httpError(400, 'Couleur inconnue.', 'INVALID_COLOR');
    }
    fields.color = body.color;
  }
  if (body.icon !== undefined) {
    if (!COURSE_ICONS.includes(body.icon)) {
      throw httpError(400, 'Icône inconnue.', 'INVALID_ICON');
    }
    fields.icon = body.icon;
  }
  if (body.examDate !== undefined) fields.examDate = parseExamDate(body.examDate);
  return fields;
}

// Adds documentCount, noteCount and cardCount to each course: one
// aggregation per collection instead of three counts per course.
async function countByCourse(Model, userId) {
  const rows = await Model.aggregate([
    { $match: { owner: new mongoose.Types.ObjectId(userId) } },
    { $group: { _id: '$course', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

async function withCounts(courses, userId) {
  const [docs, notes, cards] = await Promise.all([
    countByCourse(Document, userId),
    countByCourse(Note, userId),
    countByCourse(Card, userId),
  ]);
  return courses.map((course) => {
    const id = String(course._id);
    return {
      ...course.toJSON(),
      documentCount: docs.get(id) ?? 0,
      noteCount: notes.get(id) ?? 0,
      cardCount: cards.get(id) ?? 0,
    };
  });
}

// GET /api/courses   alphabetical, French rules (é sorts with e)
export async function listCourses(req, res) {
  const courses = await Course.find({ owner: req.userId })
    .collation({ locale: 'fr', strength: 1 })
    .sort({ name: 1 });
  res.json(await withCounts(courses, req.userId));
}

// POST /api/courses   { name, color?, icon?, examDate? }
export async function createCourse(req, res) {
  const course = await Course.create({
    owner: req.userId,
    ...readCourseFields(req.body, false),
  });
  res.status(201).json({ ...course.toJSON(), documentCount: 0, noteCount: 0, cardCount: 0 });
}

// GET /api/courses/:id
export async function getCourse(req, res) {
  const course = await findOwnCourse(req.params.id, req.userId);
  const [withCount] = await withCounts([course], req.userId);
  res.json(withCount);
}

// PATCH /api/courses/:id   any of { name, color, icon, examDate }
export async function updateCourse(req, res) {
  const course = await findOwnCourse(req.params.id, req.userId);
  course.set(readCourseFields(req.body, true));
  await course.save();
  const [withCount] = await withCounts([course], req.userId);
  res.json(withCount);
}

// DELETE /api/courses/:id
// Deletes the course and everything in it. Documents go one by one through
// removeDocument (RAG index, file, messages), then the course record last:
// if anything fails halfway, the course still exists and can be deleted again.
export async function deleteCourse(req, res) {
  const course = await findOwnCourse(req.params.id, req.userId);
  const docs = await Document.find({ course: course._id, owner: req.userId });
  for (const doc of docs) {
    await removeDocument(doc);
  }
  await Note.deleteMany({ course: course._id, owner: req.userId });
  await Card.deleteMany({ course: course._id, owner: req.userId });
  await CardSet.deleteMany({ course: course._id, owner: req.userId });
  await course.deleteOne();
  res.status(204).end();
}
