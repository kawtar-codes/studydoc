import { openAsBlob } from 'node:fs';

// The only module that talks to the RAG service (contract: RAG_SERVICE_GUIDE.md)

const DEFAULT_TIMEOUT_MS = 120_000; // 120 s, agreed with the AI team
const UNAVAILABLE_MESSAGE = "Service d'IA indisponible, réessayez plus tard";

export class RagError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'RagError';
    this.status = status; // HTTP status
    this.code = code; // stable code, e.g. "EMPTY_PDF", "LLM_UNAVAILABLE"
  }
}

// Read at call time (not at startup) so tests can change them
function baseUrl() {
  const url = process.env.RAG_URL;
  if (!url) throw new Error('RAG_URL is not set');
  return url.replace(/\/+$/, '');
}

function timeoutMs() {
  return Number(process.env.RAG_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
}

async function callRag(path, options = {}) {
  const method = options.method || 'GET';
  let res;
  let text;

  try {
    res = await fetch(`${baseUrl()}${path}`, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs()),
    });
    text = await res.text(); // inside the try: a timeout while reading is caught too
  } catch (err) {
    if (err.message === 'RAG_URL is not set') throw err; // our own config error
    // No usable HTTP response: service down, network error or timeout
    console.error(`RAG unreachable (${method} ${path}): ${err.name} ${err.cause?.code ?? ''}`);
    throw new RagError(503, 'LLM_UNAVAILABLE', UNAVAILABLE_MESSAGE);
  }

  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // not JSON: handled below
  }

  if (res.ok && data !== null) return data;

  // Business error: { error: "CODE", message: "..." }
  if (typeof data?.error === 'string') {
    throw new RagError(res.status, data.error, data.message || data.error);
  }
  // Malformed request (FastAPI 422): a bug on our side, do not expose the details
  if (data?.detail) {
    console.error(`RAG rejected our request (${method} ${path}):`, JSON.stringify(data.detail));
    throw new RagError(500, 'RAG_REQUEST_INVALID', 'Requête invalide envoyée au service IA');
  }
  console.error(`RAG sent an unexpected response (${method} ${path}): HTTP ${res.status}`);
  throw new RagError(502, 'RAG_BAD_RESPONSE', 'Réponse inattendue du service IA');
}

export const checkHealth = () => callRag('/health');

// multipart/form-data (NOT JSON): text field documentId + file
export async function indexDocument({ documentId, filePath, originalName }) {
  const form = new FormData();
  form.append('documentId', String(documentId));
  form.append('file', await openAsBlob(filePath, { type: 'application/pdf' }), originalName);
  return callRag('/index', { method: 'POST', body: form });
}

export const askQuestion = ({ documentId, question }) =>
  callRag('/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ documentId: String(documentId), question }),
  });

export const deleteIndex = (documentId) =>
  callRag(`/index/${encodeURIComponent(documentId)}`, { method: 'DELETE' });
