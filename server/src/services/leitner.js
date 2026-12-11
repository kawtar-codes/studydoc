// Spaced repetition with the Leitner system.
//
// Every card sits in one of 5 boxes. A new card starts in box 1.
//   - "Je savais"        → the card moves up one box (at most box 5)
//   - "Je ne savais pas" → the card goes back to box 1
// Each box has its own waiting time before the card comes back:
//   box 1: 1 day, box 2: 2 days, box 3: 4 days, box 4: 8 days, box 5: 16 days.
// Known cards come back less and less often; missed cards come back tomorrow.
// The student spends their time on what they do not know yet.

export const BOX_COUNT = 5;
export const INTERVAL_DAYS = { 1: 1, 2: 2, 3: 4, 4: 8, 5: 16 };
// From box 4 the student has recalled the card at least 3 times in a row
// over about a week: we call it "maîtrisée" (mastered) in the statistics.
export const MASTERED_FROM_BOX = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

// Pure function: same input, same output, no database. Easy to test and
// to explain. Returns the card's new box and the moment it is due again.
export function schedule(box, known, now = new Date()) {
  if (!Number.isInteger(box) || box < 1 || box > BOX_COUNT) {
    throw new RangeError(`invalid box: ${box}`);
  }
  const nextBox = known ? Math.min(box + 1, BOX_COUNT) : 1;
  const dueAt = new Date(now.getTime() + INTERVAL_DAYS[nextBox] * DAY_MS);
  return { box: nextBox, dueAt };
}

// Order of a review session: the weakest cards first (lowest box),
// then the ones that have been waiting the longest.
export function compareForSession(a, b) {
  return a.box - b.box || new Date(a.dueAt) - new Date(b.dueAt);
}
