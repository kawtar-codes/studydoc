import mongoose from 'mongoose';
import Card from '../models/Card.js';
import Course from '../models/Course.js';
import { MASTERED_FROM_BOX, BOX_COUNT } from './leitner.js';

// One aggregation over all the student's cards, grouped by course:
// total, due before `before`, mastered (box ≥ 4), and cards per box.
export async function computeCardStats(userId, before) {
  const owner = new mongoose.Types.ObjectId(userId);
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
  return { total: sum('total'), due: sum('due'), mastered: sum('mastered'), byCourse };
}
