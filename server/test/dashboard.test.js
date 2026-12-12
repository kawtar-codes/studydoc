import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack, stopStack, newUser } from './helpers.js';

let sara;
before(async () => {
  await startStack();
  sara = await newUser('Sara');
});
after(stopStack);

test('empty dashboard for a new student', async () => {
  const r = await sara.get('/dashboard?tz=Africa/Casablanca');
  assert.equal(r.status, 200);
  assert.equal(r.body.resume, null);
  assert.deepEqual(r.body.questionsPerWeek, []);
  assert.equal(r.body.cards.total, 0);
  assert.deepEqual(r.body.weakCards, []);
});

test('resume, weekly questions and weak cards', async () => {
  const doc = (await sara.uploadIndexed('chap2.pdf')).body;
  await sara.post(`/documents/${doc._id}/messages`, { question: 'Première ?' });
  await sara.post(`/documents/${doc._id}/messages`, { question: 'Deuxième ?' });
  const card = (await sara.post('/cards', { courseId: sara.course._id, front: 'Q', back: 'R' })).body;
  await sara.post(`/cards/${card._id}/review`, { known: false });

  const r = await sara.get('/dashboard?tz=Europe/Paris');
  assert.equal(r.body.resume.question, 'Deuxième ?');
  assert.equal(r.body.resume.document.originalName, 'chap2.pdf');
  const week = r.body.questionsPerWeek.at(-1);
  assert.equal(week.questions, 2);
  assert.equal(week.documents, 1);
  assert.equal(new Date(week.weekStart).getUTCDay() === 0 || new Date(week.weekStart).getUTCDay() === 1, true);
  assert.equal(r.body.weakCards[0].front, 'Q');
  assert.equal(r.body.weakCards[0].lapses, 1);
  assert.equal(r.body.cards.total, 1);
});

test('resume skips a deleted document; bad time zone refused', async () => {
  const docs = (await sara.get('/documents')).body;
  for (const d of docs) await sara.del(`/documents/${d._id}`);
  assert.equal((await sara.get('/dashboard')).body.resume, null);
  assert.equal((await sara.get('/dashboard?tz=Mars/Olympus')).body.code, 'INVALID_TIMEZONE');
});
