// Ask and history (was scripts/test-part3.sh)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Message from '../src/models/Message.js';
import { startStack, stopStack, startMock, stopMock, newUser, pdfForm } from './helpers.js';

let sara;
let ready;
let broken;
before(async () => {
  await startStack();
  sara = await newUser('Sara');
  ready = (await sara.req('POST', '/documents', { form: pdfForm('cours.pdf') })).body;
  broken = (await sara.req('POST', '/documents', { form: pdfForm('mock-scanned.pdf') })).body;
});
after(stopStack);

const ask = (id, question) => sara.post(`/documents/${id}/messages`, { question });
const count = (id) => Message.countDocuments({ documentId: id });

test('a question is answered with sources and stored', async () => {
  const r = await ask(ready._id, 'Quelle est la date limite ?');
  assert.equal(r.status, 201);
  assert.equal(r.body.refused, false);
  assert.match(r.body.answer, /\[Page 3\]/);
  assert.equal(r.body.sources.length, 2);
  assert.equal(r.body.owner, sara.user._id);
});

test('a refusal is a valid, stored answer', async () => {
  const r = await ask(ready._id, 'mock-refuse');
  assert.equal(r.status, 201);
  assert.equal(r.body.refused, true);
  assert.deepEqual(r.body.sources, []);
  assert.equal(await count(ready._id), 2);
});

test('invalid questions never reach the RAG service', async () => {
  assert.equal((await ask(ready._id, '   ')).body.code, 'EMPTY_QUESTION');
  assert.equal((await sara.post(`/documents/${ready._id}/messages`, { question: 123 })).body.code, 'EMPTY_QUESTION');
  assert.equal((await ask(ready._id, 'a'.repeat(1001))).body.code, 'QUESTION_TOO_LONG');
  assert.equal((await ask('abc', 'hello')).body.code, 'INVALID_ID');
  assert.equal((await ask('000000000000000000000000', 'hello')).body.code, 'DOCUMENT_NOT_FOUND');
  const r = await ask(broken._id, 'hello');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'DOCUMENT_NOT_READY');
});

test('RAG failures give clear codes and store nothing', async () => {
  let r = await ask(ready._id, 'mock-llm-down');
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'LLM_UNAVAILABLE');
  r = await ask(ready._id, 'mock-fail');
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'ANSWER_FAILED');
  assert.equal(await count(ready._id), 2);
});

test('history is oldest first', async () => {
  const r = await sara.get(`/documents/${ready._id}/messages`);
  assert.deepEqual(r.body.map((m) => m.question), ['Quelle est la date limite ?', 'mock-refuse']);
  assert.deepEqual((await sara.get(`/documents/${broken._id}/messages`)).body, []);
  assert.equal((await sara.get('/documents/abc/messages')).status, 400);
  assert.equal((await sara.get('/documents/000000000000000000000000/messages')).status, 404);
});

test('a lost index turns the document to error, history stays readable', async () => {
  await stopMock();
  await startMock(); // the mock forgot every index
  let r = await ask(ready._id, 'Quelle est la date limite ?');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'INDEX_NOT_FOUND');
  assert.equal((await sara.get(`/documents/${ready._id}`)).body.status, 'error');
  r = await ask(ready._id, 'encore');
  assert.equal(r.body.code, 'DOCUMENT_NOT_READY');
  assert.equal((await sara.get(`/documents/${ready._id}/messages`)).status, 200);
});

test('deleting a document deletes its messages', async () => {
  assert.equal((await sara.del(`/documents/${ready._id}`)).status, 204);
  assert.equal(await count(ready._id), 0);
  assert.equal((await sara.get(`/documents/${ready._id}/messages`)).status, 404);
});
