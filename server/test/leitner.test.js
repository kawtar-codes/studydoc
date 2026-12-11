// Unit tests of the scheduling rule: no server, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule, compareForSession, INTERVAL_DAYS } from '../src/services/leitner.js';

const now = new Date('2027-01-10T09:00:00.000Z');
const days = (date) => (date - now) / (24 * 60 * 60 * 1000);

test('known: one box up, waiting time of the new box', () => {
  assert.deepEqual(schedule(1, true, now), { box: 2, dueAt: new Date('2027-01-12T09:00:00.000Z') });
  for (const box of [1, 2, 3, 4]) {
    const next = schedule(box, true, now);
    assert.equal(next.box, box + 1);
    assert.equal(days(next.dueAt), INTERVAL_DAYS[box + 1]);
  }
});

test('known in the last box: stays in box 5, back in 16 days', () => {
  const next = schedule(5, true, now);
  assert.equal(next.box, 5);
  assert.equal(days(next.dueAt), 16);
});

test('missed: back to box 1 from anywhere, due tomorrow', () => {
  for (const box of [1, 2, 3, 4, 5]) {
    const next = schedule(box, false, now);
    assert.equal(next.box, 1);
    assert.equal(days(next.dueAt), 1);
  }
});

test('intervals double from one box to the next', () => {
  assert.deepEqual(Object.values(INTERVAL_DAYS), [1, 2, 4, 8, 16]);
});

test('invalid boxes are refused', () => {
  assert.throws(() => schedule(0, true, now), RangeError);
  assert.throws(() => schedule(6, true, now), RangeError);
  assert.throws(() => schedule(2.5, true, now), RangeError);
});

test('a session starts with the weakest, then the longest waiting cards', () => {
  const cards = [
    { id: 'a', box: 3, dueAt: '2027-01-01' },
    { id: 'b', box: 1, dueAt: '2027-01-05' },
    { id: 'c', box: 1, dueAt: '2027-01-02' },
    { id: 'd', box: 2, dueAt: '2027-01-01' },
  ];
  assert.deepEqual(cards.sort(compareForSession).map((c) => c.id), ['c', 'b', 'd', 'a']);
});
