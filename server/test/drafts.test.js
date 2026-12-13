// AI drafts from a conversation: POST /documents/:id/note-draft and /quiz-draft
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Card from '../src/models/Card.js';
import Document from '../src/models/Document.js';
import Message from '../src/models/Message.js';
import Note from '../src/models/Note.js';
import { startStack, stopStack, newUser } from './helpers.js';

let sara;
let yanis;
let doc;
let asked = [];
before(async () => {
  await startStack();
  sara = await newUser('Sara');
  yanis = await newUser('Yanis');
  doc = (await sara.uploadIndexed('cours.pdf')).body;
  for (const question of ['Date limite ?', 'mock-refuse', 'Coefficient ?']) {
    asked.push((await sara.post(`/documents/${doc._id}/messages`, { question })).body);
  }
});
after(stopStack);

const noteDraft = (client, id, body) => client.post(`/documents/${id}/note-draft`, body);
const quizDraft = (client, id, body) => client.post(`/documents/${id}/quiz-draft`, body);
const ids = () => asked.map((m) => m._id);

test('a note draft is written from the picked turns, refusals left out, nothing saved', async () => {
  const before = await Note.countDocuments();
  const r = await noteDraft(sara, doc._id, { messageIds: [...ids()].reverse() });
  assert.equal(r.status, 200);
  assert.equal(r.body.title, 'Note simulée');
  assert.match(r.body.body, /## Date limite \?[\s\S]*## Coefficient \?/); // oldest first
  assert.doesNotMatch(r.body.body, /mock-refuse/);
  assert.deepEqual(r.body.citedPages, [3]);
  assert.deepEqual(r.body.messageIds, [asked[0]._id, asked[2]._id]);
  assert.equal(typeof r.body.durationMs, 'number');
  assert.equal(await Note.countDocuments(), before);
});

test('the AI note is saved with origin "ai" and its source messages', async () => {
  const r = await sara.post('/notes', {
    courseId: sara.course._id,
    title: 'Note IA',
    body: 'Texte',
    documentId: doc._id,
    origin: 'ai',
    messageIds: [asked[0]._id],
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.origin, 'ai');
  assert.deepEqual(r.body.sourceMessages, [asked[0]._id]);
});

test('a note draft needs usable turns of this document', async () => {
  assert.equal((await noteDraft(sara, doc._id, {})).body.code, 'MESSAGES_REQUIRED');
  assert.equal((await noteDraft(sara, doc._id, { messageIds: [asked[1]._id] })).body.code, 'EMPTY_CONVERSATION');
  assert.equal((await noteDraft(sara, doc._id, { messageIds: ['abc'] })).body.code, 'INVALID_ID');
  const eleven = Array.from({ length: 11 }, (_, i) => `${'0'.repeat(23)}${i.toString(16)}`.slice(-24));
  assert.equal((await noteDraft(sara, doc._id, { messageIds: eleven })).body.code, 'CONVERSATION_TOO_LONG');
  // Another student's document, or a message from another document
  assert.equal((await noteDraft(yanis, doc._id, { messageIds: ids() })).status, 404);
  const other = (await sara.uploadIndexed('autre.pdf')).body;
  assert.equal((await noteDraft(sara, other._id, { messageIds: ids() })).body.code, 'MESSAGE_NOT_FOUND');
});

test('a quiz draft works with or without conversation and may return fewer questions', async () => {
  let r = await quizDraft(sara, doc._id, { messageIds: ids(), count: 6 });
  assert.equal(r.status, 200);
  assert.equal(r.body.items.length, 4); // the mock drops some, like the real service
  assert.deepEqual(r.body.items[0], {
    question: 'Question simulée 1 ?',
    answer: 'Réponse simulée 1 [Page 2].',
    pages: [2],
    basis: 'conversation',
  });
  r = await quizDraft(sara, doc._id, {});
  assert.equal(r.status, 200);
  assert.ok(r.body.items.every((item) => item.basis === 'document'));
});

test('quiz count is checked before calling the AI', async () => {
  for (const count of [2, 16, 4.5, '5']) {
    assert.equal((await quizDraft(sara, doc._id, { count })).body.code, 'VALIDATION_ERROR');
  }
});

test('AI failures give clear codes', async () => {
  // Stored directly: the chat would not keep these (the mock fails on them).
  const stored = async (question) =>
    (await Message.create({ owner: sara.user._id, documentId: doc._id, question, answer: 'R [Page 3].' }))._id;
  let r = await noteDraft(sara, doc._id, { messageIds: [await stored('mock-llm-down')] });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'LLM_UNAVAILABLE');
  r = await quizDraft(sara, doc._id, { messageIds: [await stored('mock-fail')] });
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'GENERATION_FAILED');
  assert.equal((await Document.findById(doc._id)).status, 'ready');
});

test('a card written by the AI keeps origin "ai"', async () => {
  const r = await sara.post('/cards', {
    courseId: sara.course._id,
    front: 'Q ?',
    back: 'R.',
    documentId: doc._id,
    page: 2,
    origin: 'ai',
  });
  assert.equal(r.status, 201);
  assert.equal((await Card.findById(r.body._id)).origin, 'ai');
  assert.equal((await sara.post('/cards', { courseId: sara.course._id, front: 'Q', back: 'R', origin: 'x' })).body.code, 'VALIDATION_ERROR');
});
