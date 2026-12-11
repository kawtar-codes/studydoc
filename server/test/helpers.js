// Test harness: a real Express app, a real MongoDB test database and the
// mock RAG service, all started in this process (no Docker needed).
// Needs a MongoDB on MONGO_URI_TEST (default mongodb://localhost:27017/studydoc_test).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const here = path.dirname(fileURLToPath(import.meta.url));
const MOCK_PORT = 18000 + Math.floor(Math.random() * 1000);

let mock;
let server;
export let baseUrl;

// The mock keeps its indexes in memory: restarting it "loses" them,
// like a RAG service that does not persist FAISS indexes.
export async function startMock() {
  mock = spawn(process.execPath, [path.join(here, '../../mock-rag/index.js')], {
    env: { ...process.env, PORT: String(MOCK_PORT) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => mock.stdout.on('data', (d) => d.toString().includes('listening') && resolve()));
}

export async function stopMock() {
  if (!mock) return;
  const exited = once(mock, 'exit');
  mock.kill();
  await exited;
  mock = null;
}

export async function startStack() {
  process.env.RAG_URL = `http://127.0.0.1:${MOCK_PORT}`;
  await startMock();

  await mongoose.connect(process.env.MONGO_URI_TEST || 'mongodb://localhost:27017/studydoc_test');
  await mongoose.connection.dropDatabase();
  await mongoose.connection.syncIndexes();

  const { createApp } = await import('../src/app.js');
  const app = createApp({ sessionSecret: 'test-secret-'.padEnd(40, 'x') }); // memory session store
  server = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
}

export async function stopStack() {
  server?.close();
  await stopMock();
  await mongoose.disconnect();
}

// A tiny browser: remembers the session cookie between requests.
export class Client {
  cookie = null;

  async req(method, url, { json, form, raw } = {}) {
    const headers = {};
    let body;
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) {
      body = form;
    } else if (raw !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = raw;
    }
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(baseUrl + url, { method, headers, body });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, body: data, headers: res.headers };
  }

  get = (url) => this.req('GET', url);
  post = (url, json) => this.req('POST', url, { json });
  patch = (url, json) => this.req('PATCH', url, { json });
  del = (url) => this.req('DELETE', url);
}

let counter = 0;
export async function newUser(name = 'Sara') {
  const client = new Client();
  counter += 1;
  const res = await client.post('/auth/register', {
    name,
    email: `user${counter}-${Date.now()}@test.fr`,
    password: 'motdepasse-solide',
  });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  client.user = res.body;
  // Every document lives in a course: each test user gets one to start with
  client.course = (await client.post('/courses', { name: 'Thermodynamique' })).body;
  client.upload = (name = 'cours.pdf', courseId = client.course._id) =>
    client.req('POST', '/documents', { form: pdfForm(name, { courseId }) });
  // Upload, then wait for the background indexing to finish
  client.uploadIndexed = async (name, courseId) => {
    const r = await client.upload(name, courseId);
    if (r.status !== 201) return r;
    return { ...r, body: await waitIndexed(client, r.body._id) };
  };
  return client;
}

export const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

export function pdfForm(name = 'cours.pdf', extra = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  form.append('file', new Blob([PDF_BYTES], { type: 'application/pdf' }), name);
  return form;
}

// Number of PDF files Express keeps on disk
export async function filesOnDisk() {
  const { readdir } = await import('node:fs/promises');
  const { UPLOADS_DIR } = await import('../src/middleware/upload.js');
  return (await readdir(UPLOADS_DIR)).length;
}

// Polls the document like the browser does, until it leaves "indexing"
export async function waitIndexed(client, id, timeoutMs = 15_000) {
  const started = Date.now();
  for (;;) {
    const { body } = await client.get(`/documents/${id}`);
    if (body.status !== 'indexing') return body;
    if (Date.now() - started > timeoutMs) throw new Error(`still indexing: ${id}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
