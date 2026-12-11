// Upload, list, get and delete (was scripts/test-part2.sh)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startStack, stopStack, startMock, stopMock, newUser, pdfForm, filesOnDisk, waitIndexed,
} from './helpers.js';

let sara;
before(async () => {
  await startStack();
  sara = await newUser('Sara');
});
after(stopStack);

const upload = (form) => sara.req('POST', '/documents', { form });
const withCourse = (name) => pdfForm(name, { courseId: sara.course._id });
// Upload and wait for the background indexing (the 201 says "indexing")
async function uploadIndexed(name) {
  const r = await upload(withCourse(name));
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'indexing');
  return { ...r, body: await waitIndexed(sara, r.body._id) };
}
const askRag = (documentId) =>
  fetch(`${process.env.RAG_URL}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ documentId, question: 'test' }),
  }).then((r) => r.status);

test('a valid PDF is indexed', async () => {
  const before = await filesOnDisk();
  const r = await uploadIndexed('cours.pdf');
  assert.equal(r.body.status, 'ready');
  assert.equal(r.body.nbPages, 8);
  assert.equal(r.body.nbChunks, 32);
  assert.equal(await filesOnDisk(), before + 1);
});

test('rejected uploads leave nothing behind', async () => {
  const before = await filesOnDisk();

  const notPdf = new FormData();
  notPdf.append('file', new Blob(['hello'], { type: 'text/plain' }), 'note.txt');
  let r = await upload(notPdf);
  assert.equal(r.body.code, 'INVALID_FILE_TYPE');

  const fake = new FormData();
  fake.append('file', new Blob(['hello'], { type: 'application/pdf' }), 'fake.pdf');
  r = await upload(fake);
  assert.equal(r.body.code, 'INVALID_FILE_CONTENT');

  const big = new FormData();
  big.append('file', new Blob([new Uint8Array(21_000_000)], { type: 'application/pdf' }), 'big.pdf');
  r = await upload(big);
  assert.equal(r.status, 413);
  assert.equal(r.body.code, 'FILE_TOO_LARGE');

  const empty = new FormData();
  empty.append('x', '1');
  r = await upload(empty);
  assert.equal(r.body.code, 'NO_FILE');

  assert.equal(await filesOnDisk(), before);
});

test('accents in file names survive', async () => {
  const r = await upload(withCourse('résumé.pdf'));
  await waitIndexed(sara, r.body._id);
  assert.equal(r.body.originalName, 'résumé.pdf');
});

test('scanned PDF and indexing failure give status error', async () => {
  let r = await uploadIndexed('mock-scanned.pdf');
  assert.equal(r.body.status, 'error');
  r = await uploadIndexed('mock-fail.pdf');
  assert.equal(r.body.status, 'error');
});

test('delete removes the RAG index, the file and the record', async () => {
  const { body: doc } = await uploadIndexed('a-supprimer.pdf');
  const before = await filesOnDisk();
  assert.equal(await askRag(doc._id), 200);
  assert.equal((await sara.del(`/documents/${doc._id}`)).status, 204);
  assert.equal(await askRag(doc._id), 404);
  assert.equal(await filesOnDisk(), before - 1);
  assert.equal((await sara.get(`/documents/${doc._id}`)).status, 404);
});

test('RAG service stopped: upload ends in error quickly', async () => {
  await stopMock();
  try {
    const started = Date.now();
    const r = await uploadIndexed('pendant-panne.pdf');
    assert.equal(r.body.status, 'error');
    assert.equal(r.body.errorMessage, "Service d'IA indisponible, réessayez plus tard");
    assert.ok(Date.now() - started < 10_000);
    // The document can still be deleted while the service is down
    assert.equal((await sara.del(`/documents/${r.body._id}`)).status, 204);
  } finally {
    await startMock();
  }
});

test('list is newest first and only the student’s own', async () => {
  const r = await sara.get('/documents');
  const dates = r.body.map((d) => new Date(d.createdAt).getTime());
  assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
  assert.ok(r.body.every((d) => d.owner === sara.user._id));
});

test('the stored PDF is served back, to its owner only', async () => {
  const { body: doc } = await uploadIndexed('lecture.pdf');
  const r = await sara.get(`/documents/${doc._id}/file`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.match(r.headers.get('content-disposition'), /^inline; filename\*=UTF-8''lecture\.pdf$/);
  assert.equal(Buffer.from(r.body).subarray(0, 5).toString('latin1'), '%PDF-');

  const yanis = await newUser('Yanis');
  assert.equal((await yanis.get(`/documents/${doc._id}/file`)).status, 404);
});

test('deleting a document while it indexes: no ghost record, no orphan index', async () => {
  const r = await upload(withCourse('mock-slow.pdf')); // the mock waits 10 s
  assert.equal(r.body.status, 'indexing');
  assert.equal((await sara.del(`/documents/${r.body._id}`)).status, 204);
  await new Promise((resolve) => setTimeout(resolve, 11_000)); // let indexing finish
  assert.equal((await sara.get(`/documents/${r.body._id}`)).status, 404);
  assert.equal(await askRag(r.body._id), 404, 'late index removed');
});
