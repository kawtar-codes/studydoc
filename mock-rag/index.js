import express from 'express';
import multer from 'multer';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = process.env.PORT || 8000;
const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB, like the real service

// In-memory "indexes": documentId -> { nbPages, nbChunks } (lost on restart)
const indexes = new Map();

const app = express();
app.disable('x-powered-by');
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

// Business errors use the contract format: { error: "CODE", message: "..." }
const fail = (res, status, error, message) =>
  res.status(status).json({ error, message });

// Malformed bodies use the FastAPI format: { detail: [...] } with status 422
const missing = (fields) => ({
  detail: fields.map((f) => ({ loc: ['body', f], msg: 'Field required', type: 'missing' })),
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    ollama: true,
    llmModel: 'mock-llm',
    embeddingModel: 'mock-embeddings',
  });
});

app.post(
  '/index',
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        return fail(res, 400, 'INVALID_FILE', 'Le fichier dépasse 20 Mo.');
      }
      next(err);
    });
  },
  async (req, res) => {
    const { documentId } = req.body ?? {};
    const file = req.file;
    const absent = [];
    if (!documentId) absent.push('documentId');
    if (!file) absent.push('file');
    if (absent.length) return res.status(422).json(missing(absent));

    const started = Date.now();
    const name = file.originalname.toLowerCase();

    if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
      return fail(res, 400, 'INVALID_FILE', 'Le fichier doit être un PDF.');
    }
    if (name.includes('mock-slow')) await sleep(10_000);
    if (name.includes('mock-scanned')) {
      return fail(res, 400, 'EMPTY_PDF', 'Le PDF ne contient aucun texte exploitable (document scanné ?).');
    }
    if (name.includes('mock-fail')) {
      return fail(res, 500, 'INDEXING_FAILED', "Erreur pendant l'indexation du document.");
    }
    if (indexes.has(documentId)) {
      return fail(res, 409, 'ALREADY_INDEXED', 'Ce document est déjà indexé.');
    }

    const nbPages = Math.max(8, Math.round(file.size / 50_000));
    const nbChunks = nbPages * 4;
    await sleep(500);
    indexes.set(documentId, { nbPages, nbChunks });
    res.json({
      status: 'indexed',
      documentId,
      nbPages,
      nbChunks,
      durationMs: Date.now() - started,
    });
  }
);

app.post('/ask', async (req, res) => {
  const { documentId, question } = req.body ?? {};
  const absent = [];
  if (typeof documentId !== 'string') absent.push('documentId');
  if (typeof question !== 'string') absent.push('question');
  if (absent.length) return res.status(422).json(missing(absent));

  const q = question.trim();
  if (q.length === 0 || q.length > 1000) {
    return fail(res, 400, 'EMPTY_QUESTION', 'La question est vide ou dépasse 1000 caractères.');
  }
  const index = indexes.get(documentId);
  if (!index) return fail(res, 404, 'INDEX_NOT_FOUND', "Aucun index n'existe pour ce document.");

  const started = Date.now();
  await sleep(1500); // the real service takes several seconds
  const lower = q.toLowerCase();

  if (lower.includes('mock-llm-down')) {
    return fail(res, 503, 'LLM_UNAVAILABLE', 'Le modèle de langage est indisponible.');
  }
  if (lower.includes('mock-fail')) {
    return fail(res, 500, 'ANSWER_FAILED', 'Erreur pendant la génération de la réponse.');
  }
  if (lower.includes('mock-refuse')) {
    return res.json({
      answer: 'Je ne trouve pas cette information dans le document.',
      refused: true,
      sources: [],
      durationMs: Date.now() - started,
    });
  }
  res.json({
    answer: `Réponse simulée à votre question « ${q} ». Selon le document, ceci est un exemple de réponse [Page 3].`,
    refused: false,
    sources: [
      { page: 3, text: "Extrait simulé de la page 3 : le texte pertinent du document apparaîtrait ici.", score: 0.81 },
      { page: 7, text: "Extrait simulé de la page 7 : un second passage moins pertinent.", score: 0.64 },
    ],
    durationMs: Date.now() - started,
  });
});

// Generation from a conversation (note, quiz). Triggers, in any question:
// "mock-llm-down" -> 503, "mock-fail" -> GENERATION_FAILED. More than 10
// exchanges -> CONVERSATION_TOO_LONG, like the real service.
function readConversation(req, res, required) {
  const { documentId, conversation = [] } = req.body ?? {};
  if (typeof documentId !== 'string' || !Array.isArray(conversation)) {
    res.status(422).json(missing(['documentId', 'conversation']));
    return null;
  }
  const turns = conversation.filter((t) => t?.question?.trim() && t?.answer?.trim());
  if (required && turns.length === 0) {
    fail(res, 400, 'EMPTY_CONVERSATION', "La conversation ne contient aucun échange exploitable.");
    return null;
  }
  if (turns.length > 10) {
    fail(res, 400, 'CONVERSATION_TOO_LONG', `La conversation compte ${turns.length} échanges : 10 au plus.`);
    return null;
  }
  if (!indexes.has(documentId)) {
    fail(res, 404, 'INDEX_NOT_FOUND', "Aucun index n'existe pour ce document.");
    return null;
  }
  const text = turns.map((t) => t.question).join(' ').toLowerCase();
  if (text.includes('mock-llm-down')) {
    fail(res, 503, 'LLM_UNAVAILABLE', 'Le modèle de langage est indisponible.');
    return null;
  }
  if (text.includes('mock-fail')) {
    fail(res, 500, 'GENERATION_FAILED', 'Aucune question vérifiable.');
    return null;
  }
  return turns;
}

app.post('/notes/generate', async (req, res) => {
  const turns = readConversation(req, res, true);
  if (!turns) return;
  const started = Date.now();
  await sleep(1500);
  const sections = turns.map((t) => `## ${t.question}\n\n- Point simulé tiré des extraits [Page 3].`);
  res.json({
    title: 'Note simulée',
    body: sections.join('\n\n'),
    citedPages: [3],
    durationMs: Date.now() - started,
  });
});

app.post('/quiz/generate', async (req, res) => {
  const count = req.body?.count ?? 5;
  if (!Number.isInteger(count) || count < 3 || count > 15) {
    return res.status(422).json(missing(['count']));
  }
  const turns = readConversation(req, res, false);
  if (!turns) return;
  const started = Date.now();
  await sleep(1500);
  // Returns fewer questions than asked, like the real service when it drops some.
  const items = Array.from({ length: Math.min(count, 4) }, (_, i) => ({
    question: `Question simulée ${i + 1} ?`,
    answer: `Réponse simulée ${i + 1} [Page ${i + 2}].`,
    pages: [i + 2],
    basis: i < turns.length ? 'conversation' : 'document',
  }));
  res.json({ items, durationMs: Date.now() - started });
});

app.delete('/index/:documentId', (req, res) => {
  const { documentId } = req.params;
  if (!indexes.delete(documentId)) {
    return fail(res, 404, 'INDEX_NOT_FOUND', "Aucun index n'existe pour ce document.");
  }
  res.json({ status: 'deleted', documentId });
});

// Last resort: invalid JSON gives 422 (FastAPI style), anything else 500
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(422).json({ detail: [{ msg: 'Invalid JSON body', type: 'json_invalid' }] });
  }
  console.error(err);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Erreur interne du mock.' });
});

app.listen(PORT, () => console.log(`mock-rag listening on port ${PORT}`));

// Stop immediately on docker stop (it is only a mock)
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
