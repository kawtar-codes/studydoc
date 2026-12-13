import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack, stopStack, newUser } from './helpers.js';

let sara;
let yanis;
let doc;
let message;

before(async () => {
  await startStack();
  sara = await newUser('Sara');
  yanis = await newUser('Yanis');
  doc = (await sara.uploadIndexed('chap2.pdf')).body;
  message = (await sara.post(`/documents/${doc._id}/messages`, { question: 'Isotherme ?' })).body;
});
after(stopStack);

const courseId = () => sara.course._id;

test('a set is saved with all its cards at once', async () => {
  const r = await sara.post('/card-sets', {
    courseId: courseId(),
    title: 'Série chapitre 2',
    documentId: doc._id,
    origin: 'conversation',
    cards: [
      { front: 'Isotherme ?', back: 'T constante', page: 3, messageId: message._id },
      { front: 'Adiabatique ?', back: 'Pas d’échange de chaleur' },
    ],
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.cardCount, 2);
  assert.equal(r.body.document.originalName, 'chap2.pdf');

  const cards = (await sara.get(`/cards?course=${courseId()}&set=${r.body._id}`)).body;
  assert.equal(cards.length, 2);
  assert.ok(cards.every((c) => c.origin === 'conversation' && c.box === 1));
  assert.equal(cards.find((c) => c.front === 'Isotherme ?').page, 3);

  const sets = (await sara.get(`/card-sets?course=${courseId()}`)).body;
  assert.equal(sets.length, 1);
  assert.equal(sets[0].cardCount, 2);
});

test('one invalid card saves nothing', async () => {
  const before = (await sara.get(`/card-sets?course=${courseId()}`)).body.length;
  let r = await sara.post('/card-sets', {
    courseId: courseId(), title: 'Mauvaise', cards: [{ front: 'Q', back: 'R' }, { front: 'Q2', back: ' ' }],
  });
  assert.equal(r.body.code, 'CARD_INCOMPLETE');
  r = await sara.post('/card-sets', {
    courseId: courseId(), title: 'Trop longue', cards: [{ front: 'x'.repeat(501), back: 'R' }],
  });
  assert.equal(r.status, 400);
  r = await sara.post('/card-sets', { courseId: courseId(), title: ' ' });
  assert.equal(r.body.code, 'TITLE_REQUIRED');
  r = await sara.post('/card-sets', { courseId: courseId(), title: 'X', origin: 'magie' });
  assert.equal(r.status, 400);
  r = await sara.post('/card-sets', {
    courseId: courseId(), title: 'X', documentId: doc._id, cards: [{ front: 'Q', back: 'R', page: 999 }],
  });
  assert.equal(r.body.code, 'INVALID_PAGE');
  assert.equal((await sara.get(`/card-sets?course=${courseId()}`)).body.length, before);
});

test('cards move in and out of sets; "none" lists the loose ones', async () => {
  const set = (await sara.post('/card-sets', { courseId: courseId(), title: 'Vide' })).body;
  assert.equal(set.cardCount, 0);
  const card = (await sara.post('/cards', { courseId: courseId(), front: 'Libre ?', back: 'Oui', setId: set._id })).body;
  assert.equal(card.cardSet, set._id);
  assert.equal(card.origin, 'manual');

  let r = await sara.patch(`/cards/${card._id}`, { setId: null });
  assert.equal(r.body.cardSet, null);
  const loose = (await sara.get(`/cards?course=${courseId()}&set=none`)).body;
  assert.ok(loose.some((c) => c._id === card._id));

  const fromAnswer = (await sara.post('/cards', {
    courseId: courseId(), front: 'Q', back: 'R', documentId: doc._id, messageId: message._id,
  })).body;
  assert.equal(fromAnswer.origin, 'answer');
});

test('rename, then delete keeping or deleting the cards', async () => {
  const set = (await sara.post('/card-sets', {
    courseId: courseId(), title: 'A', cards: [{ front: 'Q1', back: 'R1' }],
  })).body;
  let r = await sara.patch(`/card-sets/${set._id}`, { title: 'B' });
  assert.equal(r.body.title, 'B');
  assert.equal(r.body.cardCount, 1);

  r = await sara.del(`/card-sets/${set._id}`);
  assert.equal(r.status, 204);
  const kept = (await sara.get(`/cards?course=${courseId()}`)).body.find((c) => c.front === 'Q1');
  assert.equal(kept.cardSet, null);

  const other = (await sara.post('/card-sets', {
    courseId: courseId(), title: 'C', cards: [{ front: 'Q-del', back: 'R' }],
  })).body;
  await sara.del(`/card-sets/${other._id}?cards=delete`);
  const all = (await sara.get(`/cards?course=${courseId()}`)).body;
  assert.ok(!all.some((c) => c.front === 'Q-del'));
});

test("another student's sets are invisible and unusable", async () => {
  const set = (await sara.get(`/card-sets?course=${courseId()}`)).body[0];
  assert.equal((await yanis.get(`/card-sets?course=${courseId()}`)).status, 404);
  assert.equal((await yanis.patch(`/card-sets/${set._id}`, { title: 'pirate' })).status, 404);
  assert.equal((await yanis.del(`/card-sets/${set._id}`)).status, 404);
  const r = await yanis.post('/cards', { courseId: yanis.course._id, front: 'a', back: 'b', setId: set._id });
  assert.equal(r.body.code, 'SET_NOT_FOUND');
});

test('deleting the document keeps the set, without the link', async () => {
  const set = (await sara.get(`/card-sets?course=${courseId()}`)).body.find((s) => s.title === 'Série chapitre 2');
  await sara.del(`/documents/${doc._id}`);
  const after = (await sara.get(`/card-sets?course=${courseId()}`)).body.find((s) => s._id === set._id);
  assert.equal(after.document, null);
  assert.equal(after.cardCount, 2);
});

test('deleting the course deletes its sets', async () => {
  const CardSet = (await import('../src/models/CardSet.js')).default;
  const course = (await sara.post('/courses', { name: 'Éphémère' })).body;
  await sara.post('/card-sets', { courseId: course._id, title: 'S', cards: [{ front: 'Q', back: 'R' }] });
  assert.equal(await CardSet.countDocuments({ course: course._id }), 1);
  await sara.del(`/courses/${course._id}`);
  assert.equal(await CardSet.countDocuments({ course: course._id }), 0);
});
