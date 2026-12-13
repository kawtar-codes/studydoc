import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Message from '../src/models/Message.js';
import { startStack, stopStack, newUser, pdfForm, filesOnDisk } from './helpers.js';

let sara;
let yanis;
before(async () => {
  await startStack();
  sara = await newUser('Sara');
  yanis = await newUser('Yanis');
});
after(stopStack);

test('create validates name, colour and exam date', async () => {
  assert.equal((await sara.post('/courses', { name: '  ' })).body.code, 'NAME_REQUIRED');
  assert.equal((await sara.post('/courses', { name: 'X', color: 'fluo' })).body.code, 'INVALID_COLOR');
  assert.equal((await sara.post('/courses', { name: 'X', examDate: '20/01/2027' })).body.code, 'INVALID_DATE');
  assert.equal(
    (await sara.post('/courses', { name: 'x'.repeat(81) })).body.code,
    'VALIDATION_ERROR'
  );

  const r = await sara.post('/courses', { name: 'Électronique', color: 'teal', examDate: '2027-01-20' });
  assert.equal(r.status, 201);
  assert.equal(r.body.color, 'teal');
  assert.equal(r.body.examDate, '2027-01-20T00:00:00.000Z');
  assert.equal(r.body.documentCount, 0);
});

test('list is alphabetical with French rules and counts documents', async () => {
  await sara.uploadIndexed('chap1.pdf');
  const r = await sara.get('/courses');
  assert.deepEqual(r.body.map((c) => c.name), ['Électronique', 'Thermodynamique']);
  assert.equal(r.body.find((c) => c.name === 'Thermodynamique').documentCount, 1);
});

test('icon: defaults to book, can be set, unknown icons refused', async () => {
  assert.equal((await sara.post('/courses', { name: 'X', icon: 'rocket' })).body.code, 'INVALID_ICON');
  const r = await sara.post('/courses', { name: 'Réseaux', icon: 'network' });
  assert.equal(r.status, 201);
  assert.equal(r.body.icon, 'network');
  const id = r.body._id;
  assert.equal((await sara.patch(`/courses/${id}`, { icon: 'code' })).body.icon, 'code');
  assert.equal((await sara.patch(`/courses/${id}`, { icon: 'x' })).body.code, 'INVALID_ICON');

  // A course created before the field existed reads as "book"
  const Course = (await import('../src/models/Course.js')).default;
  await Course.collection.updateOne({ _id: new (await import('mongoose')).default.Types.ObjectId(id) }, { $unset: { icon: '' } });
  const old = (await sara.get(`/courses/${id}`)).body;
  assert.equal(old.icon, 'book');
  await sara.del(`/courses/${id}`);
});

test('courses count their notes and cards too', async () => {
  const course = (await sara.post('/courses', { name: 'Compteurs' })).body;
  assert.equal(course.noteCount, 0);
  assert.equal(course.cardCount, 0);
  await sara.post('/notes', { courseId: course._id, title: 'N1' });
  await sara.post('/notes', { courseId: course._id, title: 'N2' });
  await sara.post('/cards', { courseId: course._id, front: 'Q', back: 'R' });
  const listed = (await sara.get('/courses')).body.find((c) => c._id === course._id);
  assert.equal(listed.noteCount, 2);
  assert.equal(listed.cardCount, 1);
  assert.equal(listed.documentCount, 0);
  await sara.del(`/courses/${course._id}`);
});

test('update changes only the given fields; examDate can be cleared', async () => {
  const id = (await sara.get('/courses')).body[0]._id;
  let r = await sara.patch(`/courses/${id}`, { color: 'plum' });
  assert.equal(r.body.color, 'plum');
  assert.equal(r.body.name, 'Électronique');
  r = await sara.patch(`/courses/${id}`, { examDate: null });
  assert.equal(r.body.examDate, null);
});

test('documents need one of the student’s own courses', async () => {
  let r = await sara.req('POST', '/documents', { form: pdfForm('x.pdf') });
  assert.equal(r.body.code, 'INVALID_COURSE_ID');
  r = await sara.req('POST', '/documents', { form: pdfForm('x.pdf', { courseId: yanis.course._id }) });
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'COURSE_NOT_FOUND');
});

test('documents can be filtered by course', async () => {
  const other = (await sara.post('/courses', { name: 'Maths' })).body;
  await sara.uploadIndexed('algebre.pdf', other._id);
  const r = await sara.get(`/documents?course=${other._id}`);
  assert.deepEqual(r.body.map((d) => d.originalName), ['algebre.pdf']);
  assert.equal((await sara.get('/documents?course=abc')).status, 400);
});

test("another student's course is invisible", async () => {
  const id = sara.course._id;
  assert.equal((await yanis.get(`/courses/${id}`)).status, 404);
  assert.equal((await yanis.patch(`/courses/${id}`, { name: 'Pirate' })).status, 404);
  assert.equal((await yanis.del(`/courses/${id}`)).status, 404);
  assert.ok((await yanis.get('/courses')).body.every((c) => c.owner === yanis.user._id));
});

test('deleting a course deletes its documents, files and messages', async () => {
  const course = (await sara.post('/courses', { name: 'À supprimer' })).body;
  const doc = (await sara.uploadIndexed('a.pdf', course._id)).body;
  await sara.post(`/documents/${doc._id}/messages`, { question: 'Bonjour ?' });
  const before = await filesOnDisk();

  assert.equal((await sara.del(`/courses/${course._id}`)).status, 204);
  assert.equal((await sara.get(`/courses/${course._id}`)).status, 404);
  assert.equal((await sara.get(`/documents/${doc._id}`)).status, 404);
  assert.equal(await Message.countDocuments({ documentId: doc._id }), 0);
  assert.equal(await filesOnDisk(), before - 1);
});
