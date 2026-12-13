import mongoose from 'mongoose';
import Card from '../models/Card.js';
import CardSet, { SET_ORIGINS } from '../models/CardSet.js';
import { findOwnCourse } from './courseController.js';
import { readSourceLink } from '../services/sourceLink.js';
import { httpError } from '../utils/httpError.js';

export const MAX_CARDS_PER_SET = 50;

export async function findOwnSet(id, userId) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, 'Identifiant de série invalide.', 'INVALID_ID');
  }
  const set = await CardSet.findOne({ _id: id, owner: userId }).populate('document', 'originalName');
  if (!set) throw httpError(404, 'Série introuvable.', 'SET_NOT_FOUND');
  return set;
}

function readTitle(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) throw httpError(400, 'Le titre de la série est obligatoire.', 'TITLE_REQUIRED');
  return title;
}

// Adds cardCount to each set with one aggregation
async function withCardCounts(sets, userId) {
  const rows = await Card.aggregate([
    { $match: { owner: new mongoose.Types.ObjectId(userId), cardSet: { $in: sets.map((s) => s._id) } } },
    { $group: { _id: '$cardSet', count: { $sum: 1 } } },
  ]);
  const counts = new Map(rows.map((row) => [String(row._id), row.count]));
  return sets.map((set) => ({ ...set.toJSON(), cardCount: counts.get(String(set._id)) ?? 0 }));
}

// GET /api/card-sets?course=ID   newest first
export async function listSets(req, res) {
  const course = await findOwnCourse(req.query.course, req.userId);
  const sets = await CardSet.find({ owner: req.userId, course: course._id })
    .populate('document', 'originalName')
    .sort({ createdAt: -1 });
  res.json(await withCardCounts(sets, req.userId));
}

// POST /api/card-sets
// { courseId, title, documentId?, origin?, cards?: [{ front, back, page?, messageId? }] }
// Creates the set and its cards together: every card is checked first, so
// a single invalid card saves nothing ("save the whole set" is all or nothing).
export async function createSet(req, res) {
  const body = req.body ?? {};
  const course = await findOwnCourse(body.courseId, req.userId);
  const title = readTitle(body);

  const origin = body.origin ?? 'manual';
  if (!SET_ORIGINS.includes(origin)) {
    throw httpError(400, 'Origine de série inconnue.', 'VALIDATION_ERROR');
  }

  const items = body.cards ?? [];
  if (!Array.isArray(items)) throw httpError(400, 'Les fiches doivent être une liste.', 'VALIDATION_ERROR');
  if (items.length > MAX_CARDS_PER_SET) {
    throw httpError(400, `Une série compte au plus ${MAX_CARDS_PER_SET} questions.`, 'TOO_MANY_CARDS');
  }

  // The set's own document link (no page, no message)
  const setLink = await readSourceLink({ documentId: body.documentId }, req.userId, course._id);

  const cards = [];
  for (const [index, item] of items.entries()) {
    const front = typeof item?.front === 'string' ? item.front.trim() : '';
    const back = typeof item?.back === 'string' ? item.back.trim() : '';
    if (!front || !back) {
      throw httpError(400, `Question ${index + 1} : la question et la réponse sont obligatoires.`, 'CARD_INCOMPLETE');
    }
    const link = await readSourceLink(
      { documentId: body.documentId, page: item.page, messageId: item.messageId },
      req.userId,
      course._id
    );
    cards.push({ owner: req.userId, course: course._id, front, back, origin, ...link });
  }

  const set = new CardSet({ owner: req.userId, course: course._id, title, origin, document: setLink.document });
  // Validate everything (lengths...) before writing anything
  await set.validate();
  const docs = cards.map((fields) => new Card({ ...fields, cardSet: set._id }));
  await Promise.all(docs.map((card) => card.validate()));

  await set.save();
  if (docs.length) await Card.insertMany(docs);
  await set.populate('document', 'originalName');
  res.status(201).json({ ...set.toJSON(), cardCount: docs.length });
}

// PATCH /api/card-sets/:id   { title }
export async function updateSet(req, res) {
  const set = await findOwnSet(req.params.id, req.userId);
  set.title = readTitle(req.body ?? {});
  await set.save();
  const [withCount] = await withCardCounts([set], req.userId);
  res.json(withCount);
}

// DELETE /api/card-sets/:id?cards=delete   deletes the set and its cards
// DELETE /api/card-sets/:id                deletes the set, keeps its cards
export async function deleteSet(req, res) {
  const set = await findOwnSet(req.params.id, req.userId);
  if (req.query.cards === 'delete') {
    await Card.deleteMany({ owner: req.userId, cardSet: set._id });
  } else {
    await Card.updateMany({ owner: req.userId, cardSet: set._id }, { $set: { cardSet: null } });
  }
  await set.deleteOne();
  res.status(204).end();
}
