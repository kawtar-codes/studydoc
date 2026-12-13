# StudyDoc

A study desk for students, organised by course. Upload your course PDFs, ask
questions in French and get answers taken **only** from the document, with the
pages as sources. Click a page to open the PDF right there, keep answers as
notes, and turn them into revision cards that come back on a spaced-repetition
schedule.

The web application uses the MERN stack. The AI part is the AI team's Python
RAG service (`rag-service/`: FastAPI, FAISS, a local LLM through Ollama);
Express is its only client (`server/src/services/ragClient.js`). A mock of that
service (`mock-rag/`) follows the same contract, for tests and quick runs
without the real AI.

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

The **first start is long**: Docker downloads the embedding model (1.1 GB)
and the LLM `qwen2.5:3b` (about 2 GB). Both are kept in volumes, so the next
starts are quick. Follow it with `docker compose logs -f rag-service ollama-pull`.
The AI runs on the CPU: an answer takes about 20 to 45 s, and the first
question after a start about a minute (the LLM loads into memory). Ask one
"warm-up" question before a demo. Give Docker at least 8 GB of memory.

Open <http://localhost:8080>. Services:

| Service | Port | Role |
|---|---|---|
| `client` | 8080 | nginx: the built React app, and `/api` forwarded to Express |
| `server` | 5000 | Express API |
| `mongo` | 127.0.0.1:27017 | MongoDB (data in the `mongo_data` volume) |
| `rag-service` | 127.0.0.1:8000 | AI service (indexes in the `rag_indexes` volume) |
| `ollama` | 127.0.0.1:11434 | Local LLM server (models in the `ollama_data` volume) |
| `ollama-pull` | | Runs once: downloads `qwen2.5:3b`, then stops |
| `mock-rag` | 127.0.0.1:8001 | Mock of the AI service, only with `--profile mock` |

**Already have Ollama installed on your machine?** Create a `.env` file next to
`docker-compose.yml` with `OLLAMA_URL=http://host.docker.internal:11434`, run
`ollama pull qwen2.5:3b` once, and start everything except the Ollama containers:
`docker compose up -d --build --no-deps client server mongo rag-service`.

**Quick run with the mock instead of the real AI**: set
`RAG_URL=http://mock-rag:8000` in `server/.env`, then
`docker compose --profile mock up -d --build --no-deps client server mongo mock-rag`.

**Upgrading from the mock**: in your existing `server/.env`, change `RAG_URL` to
`http://rag-service:8000`. Documents indexed by the mock have no real index:
delete them and upload the PDFs again.

### Data created before accounts and courses

Register an account in the app, then give it the old documents (they go into a
course named "Mes documents"):

```bash
docker compose exec server node src/scripts/migrate.js your@email.fr
```

## Develop without Docker for the app

```bash
docker compose up -d mongo rag-service         # database and real AI (or: --profile mock up -d mongo mock-rag)
cd server && cp .env.example .env               # set MONGO_URI=mongodb://localhost:27017/studydoc,
                                                # RAG_URL=http://localhost:8000 (mock: :8001) and SESSION_SECRET
npm install && npm run dev                      # Express on :5000
cd ../client && npm install && npm run dev      # Vite on :5173, /api proxied to :5000
```

## Tests

```bash
cd server && npm test     # API tests (node:test): needs MongoDB on localhost:27017
cd client && npm test     # Vitest: page markers, dates, answer → note/card
cd client && npm run lint && npm run build
cd rag-service && python -m pytest -q tests/test_api.py tests/test_pipeline.py tests/test_loader_splitter.py
```

GitHub Actions runs all of them on every pull request (`.github/workflows/ci.yml`).

## Documentation

- [`docs/API.md`](docs/API.md): every Express route, its JSON and its error codes.
- The RAG contract is the AI team's [`rag-service/RAG_SERVICE_GUIDE.md`](rag-service/RAG_SERVICE_GUIDE.md).
  It is unchanged: `POST /index`, `POST /ask`, `DELETE /index/{documentId}`, `GET /health`.
  One difference: Express waits up to 280 s for `/index` (indexing runs in the
  background, about 2 s per page), still 120 s for the other routes.
- [`rag-service/README.md`](rag-service/README.md): how the AI service works, its
  evaluation and its results.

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
rag-service/ the AI team's RAG service (Python): app/ is the API, evaluation/ the experiments
mock-rag/    mock of the AI service (same contract)
docs/        API reference
```
