import mongoose from 'mongoose';
import Message from '../models/Message.js';
import Document from '../models/Document.js';
import Card from '../models/Card.js';
import { computeCardStats } from '../services/cardStats.js';
import { readBefore } from './cardController.js';
import { httpError } from '../utils/httpError.js';

const WEEKS = 6;
const WEAK_CARDS = 5;

// The student's time zone, e.g. "Africa/Casablanca", so weeks start on
// *their* Monday. Checked with Intl: an unknown name throws a RangeError.
function readTimeZone(value) {
  if (value === undefined) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    throw httpError(400, 'Fuseau horaire inconnu.', 'INVALID_TIMEZONE');
  }
}

// GET /api/dashboard?before=ISO&tz=Area/City
// Everything the Today page needs, in one request.
export async function getDashboard(req, res) {
  const before = readBefore(req.query.before);
  const timezone = readTimeZone(req.query.tz);
  const owner = new mongoose.Types.ObjectId(req.userId);

  // 1. "Reprendre": the last question asked, if its document still exists
  const last = await Message.findOne({ owner })
    .sort({ createdAt: -1 })
    .select('question documentId createdAt');
  let resume = null;
  if (last) {
    const doc = await Document.findById(last.documentId).select('originalName course status');
    if (doc) {
      resume = {
        question: last.question,
        askedAt: last.createdAt,
        document: { _id: doc._id, originalName: doc.originalName, course: doc.course, status: doc.status },
      };
    }
  }

  // 2. Questions per week over the last 6 weeks. $dateTrunc rounds each date
  //    down to the Monday of its week, in the student's time zone; $group
  //    counts the questions of each week.
  const since = new Date(before.getTime() - WEEKS * 7 * 24 * 60 * 60 * 1000);
  const weekRows = await Message.aggregate([
    { $match: { owner, createdAt: { $gte: since } } },
    {
      $group: {
        _id: {
          $dateTrunc: { date: '$createdAt', unit: 'week', startOfWeek: 'monday', timezone },
        },
        questions: { $sum: 1 },
        documents: { $addToSet: '$documentId' },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  const questionsPerWeek = weekRows.map((row) => ({
    weekStart: row._id,
    questions: row.questions,
    documents: row.documents.length,
  }));

  // 3. Cards: per-course statistics and the cards missed most often
  const cards = await computeCardStats(req.userId, before);
  const weakCards = await Card.find({ owner, lapses: { $gt: 0 } })
    .sort({ lapses: -1, box: 1 })
    .limit(WEAK_CARDS)
    .select('front course box lapses document page')
    .populate('document', 'originalName');

  res.json({ resume, questionsPerWeek, cards, weakCards });
}
