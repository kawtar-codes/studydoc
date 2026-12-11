import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Card from '../src/models/Card.js';
import { startStack, stopStack, newUser } from './helpers.js';

let sara;
let yanis;
let doc;
let message;
const DAY = 24 * 60 * 60 * 1000;
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString();

before(async () => {
  await startStack();
  sara = await newUser('Sara');
  yanis = await newUser('Yanis');
  doc = (await sara.uploadIndexed('chap2.pdf')).body;
  message = (await sara.post(`/documents/${doc._id}/messages`, { question: 'Isotherme ?' })).body;
});
after(stopStack);

const newCard = (fields = {}) =>
  sara.post('/cards', { courseId: sara.course._id, front: 'Q ?', back: 'R.', ...fields });

test('a card made from an answer starts in box 1, due now', async () => {
  const r = await newCard({ front: 'Isotherme ?', back: 'T constante', documentId: doc._id, page: 3, messageId: message._id });
  assert.equal(r.status, 201);
  assert.equal(r.body.box, 1);
  assert.ok(new Date(r.body.dueAt) <= new Date());
  assert.equal(r.body.document.originalName, 'chap2.pdf');
  assert.equal(r.body.page, 3);
});

test('validation', async () => {
  assert.equal((await newCard({ front: ' ' })).body.code, 'FRONT_REQUIRED');
  assert.equal((await newCard({ back: '' })).body.code, 'BACK_REQUIRED');
  assert.equal((await newCard({ front: 'x'.repeat(501) })).body.code, 'VALIDATION_ERROR');
  assert.equal((await yanis.post('/cards', { courseId: sara.course._id, front: 'a', back: 'b' })).status, 404);
  assert.equal((await sara.get('/cards')).body.code, 'COURSE_REQUIRED');
  assert.equal((await sara.get('/cards?due=1&before=hier')).body.code, 'INVALID_DATE');
});

test('review: known moves up and waits, missed goes back to box 1', async () => {
  const card = (await newCard({ front: 'Adiabatique ?' })).body;

  let r = await sara.post(`/cards/${card._id}/review`, {});
  assert.equal(r.body.code, 'KNOWN_REQUIRED');

  r = await sara.post(`/cards/${card._id}/review`, { known: true });
  assert.equal(r.body.box, 2);
  const wait = (new Date(r.body.dueAt) - Date.now()) / DAY;
  assert.ok(wait > 1.99 && wait <= 2, `due in 2 days, got ${wait}`);

  r = await sara.post(`/cards/${card._id}/review`, { known: true });
  assert.equal(r.body.box, 3);
  r = await sara.post(`/cards/${card._id}/review`, { known: false });
  assert.equal(r.body.box, 1);
  assert.equal(r.body.lapses, 1);
  assert.equal(r.body.reviews, undefined, 'history not sent back');

  const stored = await Card.findById(card._id);
  assert.deepEqual(stored.reviews.map((x) => [x.fromBox, x.toBox, x.known]), [
    [1, 2, true],
    [2, 3, true],
    [3, 1, false],
  ]);
});

test('due list: only cards due before the given instant, weakest first', async () => {
  // Two fresh cards are due now; the reviewed one is due tomorrow.
  let due = (await sara.get(`/cards?due=1&before=${encodeURIComponent(new Date().toISOString())}`)).body;
  assert.ok(due.some((c) => c.front === 'Isotherme ?'));
  assert.ok(due.every((c) => new Date(c.dueAt) <= new Date()));
  assert.ok(!due.some((c) => c.front === 'Adiabatique ?'));

  due = (await sara.get(`/cards?due=1&before=${encodeURIComponent(inDays(1.5))}`)).body;
  assert.ok(due.some((c) => c.front === 'Adiabatique ?'));
  assert.ok(due.every((c, i) => i === 0 || due[i - 1].box <= c.box));
});

test('stats per course: total, due, mastered and boxes', async () => {
  const card = (await newCard({ front: 'Maîtrisée ?' })).body;
  for (let i = 0; i < 3; i += 1) await sara.post(`/cards/${card._id}/review`, { known: true }); // box 4

  const r = await sara.get(`/cards/stats?before=${encodeURIComponent(new Date().toISOString())}`);
  assert.equal(r.status, 200);
  const row = r.body.byCourse.find((c) => c.course === sara.course._id);
  assert.equal(row.total, r.body.total);
  assert.equal(row.mastered, 1);
  assert.equal(row.perBox.reduce((a, b) => a + b, 0), row.total);
  assert.equal(row.perBox[3], 1);
  assert.equal((await yanis.get('/cards/stats')).body.total, 0);
});

test('edit does not touch the schedule; others cannot see or review', async () => {
  const [card] = (await sara.get(`/cards?course=${sara.course._id}`)).body;
  const r = await sara.patch(`/cards/${card._id}`, { back: 'Nouvelle réponse' });
  assert.equal(r.body.back, 'Nouvelle réponse');
  assert.equal(r.body.box, card.box);
  assert.equal(r.body.dueAt, card.dueAt);
  assert.equal((await yanis.post(`/cards/${card._id}/review`, { known: true })).status, 404);
  assert.equal((await yanis.del(`/cards/${card._id}`)).status, 404);
});

test('document deleted: card kept without link; course deleted: cards gone', async () => {
  await sara.del(`/documents/${doc._id}`);
  const cards = (await sara.get(`/cards?course=${sara.course._id}`)).body;
  assert.ok(cards.length >= 3);
  assert.ok(cards.every((c) => c.document === null && c.page === null));
  await sara.del(`/courses/${sara.course._id}`);
  assert.equal(await Card.countDocuments({ course: sara.course._id }), 0);
});
