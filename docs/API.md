# StudyDoc API (Express)

Base URL: `http://localhost:5000/api`
React talks **only** to this API, never to the RAG service.

All bodies are JSON, except the upload (multipart). Every error has the same shape:

```json
{ "error": "Message lisible, en français", "code": "STABLE_CODE" }
```

- Show `error` to the student. Test `code` in your logic, never the text.
- An unexpected server failure returns `500 { "error": "Internal server error" }` with **no** `code`.

## Endpoints

### GET /health
`200` → `{ "status": "ok", "db": "connected" }`

### GET /documents
All documents, newest first. `200` → array of Documents.

### POST /documents
Upload a PDF. `multipart/form-data`, field name **`file`**. PDF only, 20 MB max.
Waits for indexing: can take up to 120 s. Show a loading state.

`201` → the final Document. **Check `status`**: indexing failures are not HTTP errors.

```json
{
  "_id": "6b129a331da9fc41a8480969",
  "originalName": "cours.pdf",
  "storedName": "6bf9682c-7b93-47d5-9892-7dac4139bd61.pdf",
  "size": 482113,
  "mimeType": "application/pdf",
  "status": "ready",
  "nbPages": 8,
  "nbChunks": 32,
  "createdAt": "2026-12-04T10:47:15.503Z",
  "updatedAt": "2026-12-04T10:47:16.101Z"
}
```

If indexing failed: `"status": "error"` and an `errorMessage` to display
(for example a scanned PDF or the AI service being down). No retry: the
student deletes the document and uploads it again.

Errors: `INVALID_FILE_TYPE` 400, `FILE_TOO_LARGE` 413, `INVALID_UPLOAD` 400,
`NO_FILE` 400, `INVALID_FILE_CONTENT` 400.

### GET /documents/:id
`200` → one Document. Errors: `INVALID_ID` 400, `DOCUMENT_NOT_FOUND` 404.

### DELETE /documents/:id
Deletes the RAG index, the PDF file, the document's messages and the record.
Always works, even if the AI service is down.
`204` (no body). Errors: `INVALID_ID` 400, `DOCUMENT_NOT_FOUND` 404.

### POST /documents/:id/messages
Ask a question about a document. Body:

```json
{ "question": "Quelle est la date limite ?" }
```

The question is trimmed; 1 to 1000 characters. The document must have
`status: "ready"`. Takes about 5 to 25 s: show a loading state.

`201` → the stored Message:

```json
{
  "_id": "6b129a561da9fc41a848096a",
  "documentId": "6b129a331da9fc41a8480969",
  "question": "Quelle est la date limite ?",
  "answer": "Selon le document, la date limite est le 15 janvier [Page 3].",
  "refused": false,
  "sources": [
    { "page": 3, "text": "Extrait de la page 3...", "score": 0.81 },
    { "page": 7, "text": "Extrait de la page 7...", "score": 0.64 }
  ],
  "createdAt": "2026-12-04T10:47:50.626Z"
}
```

**A refusal is not an error.** It is also `201`, with `"refused": true`,
`"sources": []` and `answer` = "Je ne trouve pas cette information dans le
document." Display it as a normal answer, styled as a refusal.

Failed questions (any error below) are **not** stored.

Errors: `INVALID_ID` 400, `EMPTY_QUESTION` 400, `QUESTION_TOO_LONG` 400,
`DOCUMENT_NOT_FOUND` 404, `DOCUMENT_NOT_READY` 409, `INDEX_NOT_FOUND` 409,
`LLM_UNAVAILABLE` 503, `ANSWER_FAILED` 502.

### GET /documents/:id/messages
The whole conversation, **oldest first**, no pagination. `200` → array of
Messages (`[]` if nobody asked anything yet). Works for any document status,
including `error`, so old conversations stay readable.
Errors: `INVALID_ID` 400, `DOCUMENT_NOT_FOUND` 404.

## Error codes

| Code | HTTP | Meaning | Suggested UI reaction |
|---|---|---|---|
| `INVALID_ID` | 400 | Malformed document id | Go back to the list |
| `DOCUMENT_NOT_FOUND` | 404 | Document does not exist (maybe deleted) | Go back to the list, refresh |
| `NOT_FOUND` | 404 | Unknown API route | Programming bug |
| `INVALID_FILE_TYPE` | 400 | Not declared as a PDF | Tell the student to pick a PDF |
| `INVALID_FILE_CONTENT` | 400 | Claims to be a PDF but is not | Same |
| `FILE_TOO_LARGE` | 413 | Over 20 MB | Show the 20 MB limit |
| `INVALID_UPLOAD` | 400 | Malformed upload request | Programming bug |
| `NO_FILE` | 400 | No file received | Programming bug |
| `EMPTY_QUESTION` | 400 | Blank question | Disable the send button |
| `QUESTION_TOO_LONG` | 400 | Over 1000 characters | Show a character counter |
| `DOCUMENT_NOT_READY` | 409 | Status is not `ready` | Lock the chat |
| `INDEX_NOT_FOUND` | 409 | The AI service lost the index; the document is now `error` | Refresh the document, suggest delete and re-upload |
| `LLM_UNAVAILABLE` | 503 | AI service down or too slow | "Réessayez plus tard" and keep the typed question |
| `ANSWER_FAILED` | 502 | The AI failed to answer | "Réessayez" and keep the typed question |

## Document statuses

| `status` | Meaning | Chat allowed |
|---|---|---|
| `indexing` | Being processed (only visible while an upload is running) | No |
| `ready` | Indexed | Yes |
| `error` | Failed, see `errorMessage` | No (history still readable) |

## Testing

```
docker compose up -d
bash scripts/test-part2.sh   # upload, indexing, delete
bash scripts/test-part3.sh   # chat, history, errors
```

The mock RAG service (`mock-rag/`) reacts to trigger words: `mock-refuse`,
`mock-llm-down`, `mock-fail` in a question; `mock-scanned`, `mock-fail`,
`mock-slow` in a file name. The real service ignores them.
