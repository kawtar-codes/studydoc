# StudyDoc API (Express)

Base URL: `http://localhost:5000/api`
React talks **only** to this API, never to the RAG service.

All bodies are JSON, except the upload (multipart). Every error has the same shape:

```json
{ "error": "Message lisible, en français", "code": "STABLE_CODE" }
```

- Show `error` to the student. Test `code` in your logic, never the text.
- An unexpected server failure returns `500 { "error": "Internal server error" }` with **no** `code`.

## Authentication

Every route except `/health` and `/auth/register`, `/auth/login`,
`/auth/logout` needs a logged-in student. Login sets an **httpOnly session
cookie** (`studydoc.sid`, 7 days, renewed on each request). The browser sends
it automatically because React and Express share one origin (Vite proxy in
development, nginx in Docker): the client code never handles a token.

Without a valid session every private route answers `401 AUTH_REQUIRED`.
A student only ever sees their own data: someone else's document answers
`404 DOCUMENT_NOT_FOUND`, exactly like a missing one.

### POST /auth/register
Body `{ "name", "email", "password" }`. Password 8 to 72 characters.
E-mail is stored lowercase. `201` → the User (never the password hash), and
the student is logged in.

```json
{ "_id": "6b1c75dcf7c9f57f6eaf405e", "name": "Sara", "email": "sara@univ.fr",
  "createdAt": "…", "updatedAt": "…" }
```

Errors: `NAME_REQUIRED` 400, `INVALID_EMAIL` 400, `WEAK_PASSWORD` 400,
`PASSWORD_TOO_LONG` 400, `EMAIL_TAKEN` 409, `TOO_MANY_ATTEMPTS` 429.

### POST /auth/login
Body `{ "email", "password" }`. `200` → the User.
Errors: `INVALID_CREDENTIALS` 401 (same answer for an unknown e-mail and a
wrong password), `TOO_MANY_ATTEMPTS` 429 (10 failed attempts per IP per 15 min).

### POST /auth/logout
`204`. Destroys the session.

### GET /auth/me
`200` → the logged-in User, or `401 AUTH_REQUIRED`. React calls it on start.

## Endpoints

### GET /health
`200` → `{ "status": "ok", "db": "connected" }`

### Courses

A course groups documents (and, later, notes and cards). Course JSON:

```json
{ "_id": "…", "owner": "…", "name": "Thermodynamique", "color": "teal",
  "examDate": "2027-01-20T00:00:00.000Z", "documentCount": 3,
  "createdAt": "…", "updatedAt": "…" }
```

`color` is one of `indigo teal sage ochre terracotta plum rose slate`
(default `indigo`). `examDate` is `null` or a day at midnight UTC.

- `GET /courses` → the student's courses, alphabetical (French collation).
- `POST /courses` body `{ name, color?, examDate?: "AAAA-MM-JJ" | null }` → `201`.
- `GET /courses/:id` → one course.
- `PATCH /courses/:id` body: any of `name`, `color`, `examDate` (`null` clears it).
- `DELETE /courses/:id` → `204`. Deletes the course **and everything in it**:
  each document goes through the normal document delete (RAG index, file,
  messages), then the notes and cards of the course.

Errors: `INVALID_COURSE_ID` 400, `COURSE_NOT_FOUND` 404, `NAME_REQUIRED` 400,
`INVALID_COLOR` 400, `INVALID_DATE` 400, `VALIDATION_ERROR` 400 (name over 80 characters).

### GET /documents
The student's documents, newest first. `?course=<id>` keeps only one course's. `200` → array of Documents.

### POST /documents
Upload a PDF. `multipart/form-data` with two fields: **`courseId`** (one of
the student's courses) and **`file`**. PDF only, 20 MB max.
Answers **at once** with `201` and `status: "indexing"`. Express then sends
the PDF to the RAG service in the background (same `/index` request as
before, up to 280 s: about 2 s per page) and sets `status` to `ready` or `error`. The browser
polls `GET /documents/:id` (or the list) every 3 s while a document is
`indexing`. Indexing failures are not HTTP errors: they show up as
`status: "error"` with an `errorMessage`.

If the student deletes a document while it is indexing, the late result is
dropped and the index the RAG service built is deleted.

```json
{
  "_id": "6b129a331da9fc41a8480969",
  "owner": "6b1c75dcf7c9f57f6eaf405e",
  "course": "6b1c7a01f7c9f57f6eaf4071",
  "originalName": "cours.pdf",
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
`NO_FILE` 400, `INVALID_FILE_CONTENT` 400, `INVALID_COURSE_ID` 400,
`COURSE_NOT_FOUND` 404.

### GET /documents/:id
`200` → one Document. Errors: `INVALID_ID` 400, `DOCUMENT_NOT_FOUND` 404.

### GET /documents/:id/file
The stored PDF (`application/pdf`, `Content-Disposition: inline`), for the
viewer in the study page. Owner only. Supports HTTP Range requests.
Errors: `INVALID_ID` 400, `DOCUMENT_NOT_FOUND` 404, `FILE_NOT_FOUND` 404.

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
  "owner": "6b1c75dcf7c9f57f6eaf405e",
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

### Notes

A note belongs to a course and may point back to a document, a page and the
question it came from. `body` is Markdown (≤ 20 000 characters), shown with
react-markdown (raw HTML is never rendered).

```json
{ "_id": "…", "owner": "…", "course": "…",
  "document": { "_id": "…", "originalName": "chap2.pdf" }, "page": 14,
  "sourceMessage": "…", "title": "Isotherme", "body": "La température…",
  "createdAt": "…", "updatedAt": "…" }
```

- `GET /notes?course=<id>` → the course's notes, most recently edited first.
- `POST /notes` body `{ courseId, title, body?, documentId?, page?, messageId? }` → `201`.
  The document must be in the same course, the page within its `nbPages`,
  the message about that document.
- `GET /notes/:id`, `PATCH /notes/:id` (`title?`, `body?`), `DELETE /notes/:id` → `204`.

Deleting a document keeps its notes but clears `document`, `page` and
`sourceMessage`. Deleting a course deletes its notes.

Errors: `INVALID_ID` 400, `NOTE_NOT_FOUND` 404, `TITLE_REQUIRED` 400,
`INVALID_PAGE` 400, `MESSAGE_NOT_FOUND` 404, `DOCUMENT_NOT_FOUND` 404,
`COURSE_NOT_FOUND` 404, `VALIDATION_ERROR` 400 (title over 160 or body over 20 000 characters).

### Revision cards (spaced repetition)

A card has a `front` (question, ≤ 500) and a `back` (answer, ≤ 5000), an
optional source like notes, and its **Leitner** state: `box` 1–5, `dueAt`,
`lapses` (times missed). Rule (`server/src/services/leitner.js`):
"known" → one box up (max 5), "missed" → box 1. A card comes back after
1, 2, 4, 8 or 16 days depending on its new box. New cards are due at once.
Box 4 or 5 counts as *mastered*.

"Due today" depends on the student's time zone, so the browser sends the end
of its local day as `before` (ISO date). Without it the server uses now.

- `GET /cards?course=<id>` → the course's cards, newest first (no review history).
- `GET /cards?due=1&before=<ISO>[&course=<id>]` → due cards, session order
  (lowest box first, then oldest `dueAt`).
- `GET /cards/stats?before=<ISO>` → `{ total, due, mastered, byCourse: [{ course,
  total, due, mastered, perBox: [n1..n5], nextDueAt }] }` (one aggregation).
- `POST /cards` body `{ courseId, front, back, documentId?, page?, messageId? }` → `201`.
- `GET /cards/:id` (with `reviews`), `PATCH /cards/:id` (`front?`, `back?`;
  the schedule is not touched), `DELETE /cards/:id` → `204`.
- `POST /cards/:id/review` body `{ "known": true | false }` → the card with
  its new `box` and `dueAt`. The answer is appended to `reviews`
  (`{ at, known, fromBox, toBox }`).

Deleting a document keeps its cards without the link; deleting a course
deletes its cards.

Errors: `INVALID_ID` 400, `CARD_NOT_FOUND` 404, `FRONT_REQUIRED` 400,
`BACK_REQUIRED` 400, `KNOWN_REQUIRED` 400, `COURSE_REQUIRED` 400,
`INVALID_DATE` 400, plus the source-link errors of notes.

### GET /dashboard
`?before=<ISO date>&tz=<Area/City>`.
Everything the Today page needs, in one request. `tz` is the browser's time
zone (weeks start on the student's Monday); default `UTC`.

```json
{
  "resume": { "question": "…", "askedAt": "…",
              "document": { "_id": "…", "originalName": "chap2.pdf", "course": "…", "status": "ready" } },
  "questionsPerWeek": [ { "weekStart": "2026-12-06T23:00:00.000Z", "questions": 3, "documents": 1 } ],
  "cards": { "total": 12, "due": 4, "mastered": 3, "byCourse": [ … same as /cards/stats … ] },
  "weakCards": [ { "_id": "…", "front": "…", "course": "…", "box": 1, "lapses": 3,
                   "document": { "_id": "…", "originalName": "…" }, "page": 14 } ]
}
```

`resume` is the last question asked, `null` if none or if its document was
deleted. `questionsPerWeek` covers the last 6 weeks (weeks without questions
are absent). `weakCards`: the 5 cards missed most often.
Errors: `INVALID_DATE` 400, `INVALID_TIMEZONE` 400.

## Error codes

| Code | HTTP | Meaning | Suggested UI reaction |
|---|---|---|---|
| `INVALID_ID` | 400 | Malformed document id | Go back to the list |
| `DOCUMENT_NOT_FOUND` | 404 | Document does not exist (maybe deleted) | Go back to the list, refresh |
| `NOT_FOUND` | 404 | Unknown API route | Programming bug |
| `AUTH_REQUIRED` | 401 | No session, or it expired | Go to the login page |
| `INVALID_CREDENTIALS` | 401 | Wrong e-mail or password | Show the message |
| `EMAIL_TAKEN` | 409 | Account already exists | Suggest logging in |
| `TOO_MANY_ATTEMPTS` | 429 | Too many failed logins | Wait a few minutes |
| `INVALID_JSON` | 400 | Body is not valid JSON | Programming bug |
| `VALIDATION_ERROR` | 400 | A field failed the model's validation | Show the message |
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
| `indexing` | Being processed in the background (poll until it changes) | No (the PDF can already be read) |
| `ready` | Indexed | Yes |
| `error` | Failed, see `errorMessage` | No (history still readable) |

## Testing

The API tests start Express and the mock RAG service themselves and use
a separate database (`studydoc_test`, dropped at each run). They only need
a MongoDB on `localhost:27017`:

```
docker compose up -d mongo      # or any local MongoDB
cd server && npm test
```

`MONGO_URI_TEST` overrides the database address. They replace the old
`scripts/test-part2.sh` and `test-part3.sh`, with the same checks plus
accounts and ownership.

The mock RAG service (`mock-rag/`) reacts to trigger words: `mock-refuse`,
`mock-llm-down`, `mock-fail` in a question; `mock-scanned`, `mock-fail`,
`mock-slow` in a file name. The real service ignores them.
