import mongoose from 'mongoose';
import Card from '../models/Card.js';
import Course from '../models/Course.js';
import { findOwnCourse } from './courseController.js';
import { readSourceLink } from '../services/sourceLink.js';
import { schedule, compareForSession, MASTERED_FROM_BOX, BOX_COUNT } from '../services/leitner.js';
import { httpError } from '../utils/httpError.js';

const withDocumentName = (query) => query.populate('document', 'originalName');

async function findOwnCard(id, userId) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de fiche invalide.', 'INVALID_ID');
  }
  const card = await withDocumentName(Card.findOne({ _id: id, owner: userId }));
  if (!card) throw httpError(404, 'Fiche introuvable.', 'CARD_NOT_FOUND');
  return card;
}

// "Due" means due before the end of the student's own day. The browser
// sends that instant (?before=ISO date) because only it knows the
// student's time zone. Without it: now.
function readBefore(value) {
  if (value === undefined) return new Date();
  const date = new Date(value);
  if (typeof value !== 'string' || Number.isNaN(date.getTime())) {
    throw httpError(400, 'Date invalide.', 'INVALID_DATE');
  }
  return date;
}

function readSides(body, partial) {
  const fields = {};
  for (const [key, code, label] of [
    ['front', 'FRONT_REQUIRED', 'La question de la fiche est obligatoire.'],
    ['back', 'BACK_REQUIRED', 'La réponse de la fiche est obligatoire.'],
  ]) {
    if (partial && body[key] === undefined) continue;
    const value = typeof body[key] === 'string' ? body[key].trim() : '';
    if (!value) throw httpError(400, label, code);
    fields[key] = value;
  }
  return fields;
}

// Without the review history: the client never needs it in lists
const LIST_FIELDS = '-reviews';

// GET /api/cards?course=ID             all cards of a course, newest first
// GET /api/cards?due=1&before=ISO       due cards, all courses, session order
// GET /api/cards?course=ID&due=1&before=ISO   due cards of one course
export async function listCards(req, res) {
  const filter = { owner: req.userId };
  if (req.query.course !== undefined) {
    filter.course = (await findOwnCourse(req.query.course, req.userId))._id;
  }
  if (req.query.due !== undefined) {
    filter.dueAt = { $lte: readBefore(req.query.before) };
    const cards = await withDocumentName(Card.find(filter).select(LIST_FIELDS));
    return res.json(cards.sort(compareForSession));
  }
  if (!filter.course) {
    throw httpError(400, 'Précisez un cours ou due=1.', 'COURSE_REQUIRED');
  }
  res.json(await withDocumentName(Card.find(filter).select(LIST_FIELDS).sort({ createdAt: -1 })));
}

// GET /api/cards/stats?before=ISO
// One aggregation over all the student's cards, grouped by course:
// total, due today, mastered (box ≥ 4), and how many cards in each box.
export async function cardStats(req, res) {
  const before = readBefore(req.query.before);
  const owner = new mongoose.Types.ObjectId(req.userId);
  const rows = await Card.aggregate([
    { $match: { owner } },
    {
      $group: {
        _id: '$course',
        total: { $sum: 1 },
        due: { $sum: { $cond: [{ $lte: ['$dueAt', before] }, 1, 0] } },
        mastered: { $sum: { $cond: [{ $gte: ['$box', MASTERED_FROM_BOX] }, 1, 0] } },
        boxes: { $push: '$box' },
        nextDueAt: { $min: '$dueAt' },
      },
    },
  ]);

  // Only courses that still exist (and belong to the student)
  const courses = await Course.find({ owner }).select('_id');
  const known = new Set(courses.map((c) => String(c._id)));

  const byCourse = rows
    .filter((row) => known.has(String(row._id)))
    .map((row) => {
      const perBox = Array(BOX_COUNT).fill(0);
      for (const box of row.boxes) perBox[box - 1] += 1;
      return {
        course: row._id,
        total: row.total,
        due: row.due,
        mastered: row.mastered,
        perBox,
        nextDueAt: row.nextDueAt,
      };
    });
  const sum = (key) => byCourse.reduce((n, row) => n + row[key], 0);
  res.json({
    total: sum('total'),
    due: sum('due'),
    mastered: sum('mastered'),
    byCourse,
  });
}

// POST /api/cards   { courseId, front, back, documentId?, page?, messageId? }
export async function createCard(req, res) {
  const body = req.body ?? {};
  const course = await findOwnCourse(body.courseId, req.userId);
  const sides = readSides(body, false);
  const link = await readSourceLink(body, req.userId, course._id);
  const card = await Card.create({ owner: req.userId, course: course._id, ...sides, ...link });
  await card.populate('document', 'originalName');
  res.status(201).json(card);
}

// GET /api/cards/:id   (with its review history)
export async function getCard(req, res) {
  res.json(await findOwnCard(req.params.id, req.userId));
}

// PATCH /api/cards/:id   { front?, back? }   (does not touch the schedule)
export async function updateCard(req, res) {
  const card = await findOwnCard(req.params.id, req.userId);
  card.set(readSides(req.body ?? {}, true));
  await card.save();
  res.json(card);
}

// DELETE /api/cards/:id
export async function deleteCard(req, res) {
  const card = await findOwnCard(req.params.id, req.userId);
  await card.deleteOne();
  res.status(204).end();
}

// POST /api/cards/:id/review   { known: true | false }
// Applies the Leitner rule and records the answer.
export async function reviewCard(req, res) {
  if (typeof req.body?.known !== 'boolean') {
    throw httpError(400, 'Indiquez si vous saviez la réponse (known: true ou false).', 'KNOWN_REQUIRED');
  }
  const { known } = req.body;
  const card = await findOwnCard(req.params.id, req.userId);
  const now = new Date();
  const fromBox = card.box;
  const next = schedule(fromBox, known, now);

  card.box = next.box;
  card.dueAt = next.dueAt;
  if (!known) card.lapses += 1;
  card.reviews.push({ at: now, known, fromBox, toBox: next.box });
  await card.save();

  const json = card.toJSON();
  delete json.reviews;
  res.json(json);
}
