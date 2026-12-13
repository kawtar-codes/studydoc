import mongoose from 'mongoose';
import Card from '../models/Card.js';
import CardSet from '../models/CardSet.js';
import { findOwnCourse } from './courseController.js';
import { readSourceLink } from '../services/sourceLink.js';
import { schedule, compareForSession } from '../services/leitner.js';
import { computeCardStats } from '../services/cardStats.js';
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
export function readBefore(value) {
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

// setId: a set of the same course, or null/'' for no set. undefined: unchanged.
async function readSet(body, userId, courseId) {
  if (body.setId === undefined) return {};
  if (body.setId === null || body.setId === '') return { cardSet: null };
  if (!mongoose.isValidObjectId(body.setId)) {
    throw httpError(400, 'Identifiant de série invalide.', 'INVALID_ID');
  }
  const exists = await CardSet.exists({ _id: body.setId, owner: userId, course: courseId });
  if (!exists) throw httpError(404, 'Série introuvable dans ce cours.', 'SET_NOT_FOUND');
  return { cardSet: body.setId };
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
  // ?set=ID: the cards of one set; ?set=none: cards in no set
  if (req.query.set !== undefined) {
    if (req.query.set === 'none') filter.cardSet = null;
    else if (mongoose.isValidObjectId(req.query.set)) filter.cardSet = req.query.set;
    else throw httpError(400, 'Identifiant de série invalide.', 'INVALID_ID');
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

// GET /api/cards/stats?before=ISO   (computation: services/cardStats.js)
export async function cardStats(req, res) {
  res.json(await computeCardStats(req.userId, readBefore(req.query.before)));
}

// POST /api/cards   { courseId, front, back, documentId?, page?, messageId?, setId?, origin?: 'ai' }
export async function createCard(req, res) {
  const body = req.body ?? {};
  const course = await findOwnCourse(body.courseId, req.userId);
  const sides = readSides(body, false);
  const link = await readSourceLink(body, req.userId, course._id);
  const cardSet = await readSet(body, req.userId, course._id);
  // A card made from an assistant answer, written by the AI, or written by hand
  if (body.origin !== undefined && body.origin !== 'ai') {
    throw httpError(400, 'Origine de question inconnue.', 'VALIDATION_ERROR');
  }
  const origin = body.origin === 'ai' ? 'ai' : link.sourceMessage ? 'answer' : 'manual';
  const card = await Card.create({ owner: req.userId, course: course._id, ...sides, ...link, ...cardSet, origin });
  await card.populate('document', 'originalName');
  res.status(201).json(card);
}

// GET /api/cards/:id   (with its review history)
export async function getCard(req, res) {
  res.json(await findOwnCard(req.params.id, req.userId));
}

// PATCH /api/cards/:id   { front?, back?, setId? }   (does not touch the schedule)
export async function updateCard(req, res) {
  const card = await findOwnCard(req.params.id, req.userId);
  card.set(readSides(req.body ?? {}, true));
  card.set(await readSet(req.body ?? {}, req.userId, card.course));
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
