import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack, stopStack, Client, newUser, pdfForm } from './helpers.js';

before(startStack);
after(stopStack);

test('register validates its input', async () => {
  const c = new Client();
  let r = await c.post('/auth/register', { name: '', email: 'a@b.fr', password: 'xxxxxxxx' });
  assert.equal(r.body.code, 'NAME_REQUIRED');
  r = await c.post('/auth/register', { name: 'A', email: 'pas-un-email', password: 'xxxxxxxx' });
  assert.equal(r.body.code, 'INVALID_EMAIL');
  r = await c.post('/auth/register', { name: 'A', email: 'a@b.fr', password: 'court' });
  assert.equal(r.body.code, 'WEAK_PASSWORD');
  assert.equal(c.cookie, null, 'no session cookie for a failed register');
});

test('register logs in, hides the hash, and refuses a duplicate e-mail', async () => {
  const c = new Client();
  const r = await c.post('/auth/register', { name: 'Sara', email: 'Sara@Univ.fr', password: 'motdepasse' });
  assert.equal(r.status, 201);
  assert.equal(r.body.email, 'sara@univ.fr');
  assert.equal(r.body.passwordHash, undefined);
  assert.ok(c.cookie, 'session cookie set');

  const me = await c.get('/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.name, 'Sara');

  const dup = await new Client().post('/auth/register', { name: 'X', email: 'sara@univ.fr', password: 'motdepasse' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'EMAIL_TAKEN');
});

test('login, wrong password, logout', async () => {
  const c = new Client();
  let r = await c.post('/auth/login', { email: 'sara@univ.fr', password: 'mauvais-mdp' });
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'INVALID_CREDENTIALS');
  r = await c.post('/auth/login', { email: 'inconnu@univ.fr', password: 'motdepasse' });
  assert.equal(r.body.code, 'INVALID_CREDENTIALS', 'same answer for an unknown e-mail');

  r = await c.post('/auth/login', { email: 'SARA@univ.fr', password: 'motdepasse' });
  assert.equal(r.status, 200);
  assert.equal((await c.get('/auth/me')).status, 200);

  r = await c.post('/auth/logout');
  assert.equal(r.status, 204);
  assert.equal((await c.get('/auth/me')).status, 401);
});

test('private routes need a session', async () => {
  const r = await new Client().get('/documents');
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'AUTH_REQUIRED');
});

test('malformed JSON gets a stable code', async () => {
  const r = await new Client().req('POST', '/auth/login', { raw: '{"email":' });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'INVALID_JSON');
});

test("a student never sees or touches another student's documents", async () => {
  const sara = await newUser('Sara');
  const yanis = await newUser('Yanis');

  const up = await sara.req('POST', '/documents', { form: pdfForm('sara.pdf') });
  assert.equal(up.status, 201);
  assert.equal(up.body.storedName, undefined, 'internal file name not sent');
  const id = up.body._id;

  assert.equal((await yanis.get('/documents')).body.length, 0);
  assert.equal((await yanis.get(`/documents/${id}`)).status, 404);
  assert.equal((await yanis.get(`/documents/${id}/messages`)).status, 404);
  assert.equal((await yanis.post(`/documents/${id}/messages`, { question: 'Salut ?' })).status, 404);
  assert.equal((await yanis.del(`/documents/${id}`)).status, 404);

  assert.equal((await sara.get('/documents')).body.length, 1);
});
