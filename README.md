# StudyDoc

A study desk for students, organised by course. Upload your course PDFs, ask
questions in French and get answers taken **only** from the document, with the
pages as sources. Click a page to open the PDF right there, keep answers as
notes, and turn them into revision cards that come back on a spaced-repetition
schedule.

The web application (this repository) uses the MERN stack. The AI part is a
separate Python RAG service built by the AI team; Express is its only client
(`server/src/services/ragClient.js`). A mock of that service (`mock-rag/`)
follows the same contract, so everything runs without the real AI.

## Features

- **Accounts**: register, log in, log out. Every course, document, note and card belongs to one student.
- **Courses**: name, colour and exam date (countdown "J-41"); a sidebar lists them.
- **Study view**: the PDF on the left, questions and answers on the right. `[Page X]` markers
  and sources are chips that open the PDF at that page. Refusals ("information introuvable")
  are shown as such. Indexing runs in the background: the PDF can be read while it indexes.
- **Notes**: Markdown notes per course, autosaved; "Enregistrer en note" keeps an answer
  with a link back to its page.
- **Revision**: "Créer une fiche" turns an answer into a card. A review session shows one
  card at a time; the **Leitner** system moves known cards up a box (they come back after
  1, 2, 4, 8, 16 days) and missed cards back to box 1.
- **Today**: cards due today, the last document to resume, each course's progress, questions
  per week and the cards most often forgotten.

## Run it with Docker (recommended)

Needs Docker Desktop (Windows, macOS) or Docker Engine (Linux).

```bash
git clone https://github.com/kawtar-codes/studydoc.git
cd studydoc
cp server/.env.example server/.env
# then edit server/.env and set SESSION_SECRET to a long random string:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
docker compose up -d --build
```

Open <http://localhost:8080>. Services:

| Service | Port | Role |
|---|---|---|
| `client` | 8080 | nginx: the built React app, and `/api` forwarded to Express |
| `server` | 5000 | Express API |
| `mongo` | 127.0.0.1:27017 | MongoDB (data in the `mongo_data` volume) |
| `mock-rag` | 8000 | Mock of the AI service |

To use the real AI service instead of the mock, set `RAG_URL` in `server/.env`
to its address (for a service running on your machine, from inside Docker:
`http://host.docker.internal:8000`) and restart: `docker compose up -d server`.

### Data created before accounts and courses

Register an account in the app, then give it the old documents (they go into a
course named "Mes documents"):

```bash
docker compose exec server node src/scripts/migrate.js your@email.fr
```

## Develop without Docker for the app

```bash
docker compose up -d mongo mock-rag            # database and mock AI only
cd server && cp .env.example .env               # set MONGO_URI=mongodb://localhost:27017/studydoc,
                                                # RAG_URL=http://localhost:8000 and SESSION_SECRET
npm install && npm run dev                      # Express on :5000
cd ../client && npm install && npm run dev      # Vite on :5173, /api proxied to :5000
```

## Tests

```bash
cd server && npm test     # API tests (node:test): needs MongoDB on localhost:27017
cd client && npm test     # Vitest: page markers, dates, answer → note/card
cd client && npm run lint && npm run build
```

GitHub Actions runs all of them on every pull request (`.github/workflows/ci.yml`).

## Documentation

- [`docs/API.md`](docs/API.md): every Express route, its JSON and its error codes.
- The RAG contract is the AI team's `RAG_SERVICE_GUIDE.md`. It is unchanged:
  `POST /index`, `POST /ask`, `DELETE /index/{documentId}`, `GET /health`.

## Project structure

```
client/      React 19 + Vite, React Router, plain CSS with design tokens
  src/api/        the only code that calls fetch()
  src/auth/       session check, login state, route guard
  src/courses/    the student's courses, shared by every page
  src/pages/      one file per screen (Today, course tabs, study view, notes, review)
  src/components/ shared pieces (sidebar shell, dialogs, chat turn, PDF viewer, charts)
server/      Express 5 (ES modules) + Mongoose
  src/routes → src/controllers → src/models
  src/services/   ragClient (AI service), leitner (scheduling), cardStats, removal
  test/           API tests
mock-rag/    mock of the AI service (same contract)
docs/        API reference
```
