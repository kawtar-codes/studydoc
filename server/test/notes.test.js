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

test('create a note from an answer, with its source', async () => {
  const r = await sara.post('/notes', {
    courseId: sara.course._id,
    title: 'Isotherme',
    body: 'La température reste **constante** (p. 3).',
    documentId: doc._id,
    page: 3,
    messageId: message._id,
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.page, 3);
  assert.equal(r.body.document.originalName, 'chap2.pdf');
  assert.equal(r.body.sourceMessage, message._id);
});

test('validation: title, page, foreign document and course', async () => {
  const base = { courseId: sara.course._id, title: 'X' };
  assert.equal((await sara.post('/notes', { ...base, title: ' ' })).body.code, 'TITLE_REQUIRED');
  assert.equal((await sara.post('/notes', { ...base, documentId: doc._id, page: 99 })).body.code, 'INVALID_PAGE');
  assert.equal((await sara.post('/notes', { ...base, documentId: doc._id, page: 0 })).body.code, 'INVALID_PAGE');
  assert.equal((await sara.post('/notes', { ...base, body: 'x'.repeat(20_001) })).body.code, 'VALIDATION_ERROR');
  assert.equal((await yanis.post('/notes', { courseId: yanis.course._id, title: 'X', documentId: doc._id })).status, 404);
  assert.equal((await yanis.post('/notes', { courseId: sara.course._id, title: 'X' })).body.code, 'COURSE_NOT_FOUND');
});

test('list, edit and delete; another student sees nothing', async () => {
  const created = (await sara.post('/notes', { courseId: sara.course._id, title: 'Brouillon' })).body;
  assert.equal(created.body, '');
  let list = (await sara.get(`/notes?course=${sara.course._id}`)).body;
  assert.equal(list[0].title, 'Brouillon', 'most recent first');

  const r = await sara.patch(`/notes/${created._id}`, { body: '# Adiabatique' });
  assert.equal(r.body.body, '# Adiabatique');
  assert.equal(r.body.title, 'Brouillon');

  assert.equal((await yanis.get(`/notes/${created._id}`)).status, 404);
  assert.equal((await yanis.patch(`/notes/${created._id}`, { title: 'pirate' })).status, 404);
  assert.equal((await yanis.get(`/notes?course=${sara.course._id}`)).status, 404);

  assert.equal((await sara.del(`/notes/${created._id}`)).status, 204);
  assert.equal((await sara.get(`/notes/${created._id}`)).status, 404);
});

test('deleting the document keeps the note but drops the link', async () => {
  const [note] = (await sara.get(`/notes?course=${sara.course._id}`)).body;
  assert.ok(note.document);
  await sara.del(`/documents/${doc._id}`);
  const after = (await sara.get(`/notes/${note._id}`)).body;
  assert.equal(after.document, null);
  assert.equal(after.page, null);
  assert.equal(after.title, 'Isotherme');
});

test('deleting the course deletes its notes', async () => {
  const [note] = (await sara.get(`/notes?course=${sara.course._id}`)).body;
  await sara.del(`/courses/${sara.course._id}`);
  assert.equal((await sara.get(`/notes/${note._id}`)).status, 404);
});

test('origin: manual by hand, answer from a question, older notes read right', async () => {
  const Note = (await import('../src/models/Note.js')).default;
  const c = await newUser('Origine');
  const doc = (await c.uploadIndexed('o.pdf')).body;
  const msg = (await c.post(`/documents/${doc._id}/messages`, { question: 'Q ?' })).body;
  const manual = (await c.post('/notes', { courseId: c.course._id, title: 'A la main' })).body;
  assert.equal(manual.origin, 'manual');
  const fromAnswer = (await c.post('/notes', { courseId: c.course._id, title: 'R', documentId: doc._id, messageId: msg._id })).body;
  assert.equal(fromAnswer.origin, 'answer');
  // A note saved before the field existed
  await Note.collection.updateOne({ title: 'R' }, { $unset: { origin: '' } });
  assert.equal((await c.get(`/notes/${fromAnswer._id}`)).body.origin, 'answer');
});

test('a note from the conversation keeps the turns it was built from', async () => {
  const c = await newUser('Conversation');
  const doc = (await c.uploadIndexed('conv.pdf')).body;
  const m1 = (await c.post(`/documents/${doc._id}/messages`, { question: 'Q1 ?' })).body;
  const m2 = (await c.post(`/documents/${doc._id}/messages`, { question: 'Q2 ?' })).body;
  const base = { courseId: c.course._id, title: 'Synthèse', body: '## Q1\n...', documentId: doc._id, origin: 'conversation' };

  const r = await c.post('/notes', { ...base, messageIds: [m1._id, m2._id] });
  assert.equal(r.status, 201);
  assert.equal(r.body.origin, 'conversation');
  assert.deepEqual(r.body.sourceMessages, [m1._id, m2._id]);

  assert.equal((await c.post('/notes', { ...base, messageIds: [] })).body.code, 'MESSAGES_REQUIRED');
  assert.equal((await c.post('/notes', { ...base, documentId: undefined, messageIds: [m1._id] })).body.code, 'DOCUMENT_REQUIRED');
  assert.equal((await c.post('/notes', { ...base, origin: 'robot', messageIds: [m1._id] })).status, 400);

  // A message of another student, or of another document, is refused
  const other = await newUser('Autre');
  const otherDoc = (await other.uploadIndexed('autre.pdf')).body;
  const foreign = (await other.post(`/documents/${otherDoc._id}/messages`, { question: 'X ?' })).body;
  assert.equal((await c.post('/notes', { ...base, messageIds: [m1._id, foreign._id] })).body.code, 'MESSAGE_NOT_FOUND');
});
