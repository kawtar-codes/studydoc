#!/usr/bin/env bash
# Part 3 regression test. Run from the repo root with the stack running:
#   docker compose up -d && bash scripts/test-part3.sh
API=http://localhost:5000/api/documents
RAG=http://localhost:8000
T=$(mktemp -d)
pass=0; fail=0

check() { # label expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1"; pass=$((pass+1))
  else echo "FAIL  $1 (expected: $2, got: $3)"; fail=$((fail+1)); fi
}
field() { grep -oE "\"$1\":(\"[^\"]*\"|[0-9]+)" | head -1 | cut -d: -f2- | tr -d '"'; }
flag() { grep -oE "\"$1\":(true|false)" | head -1 | cut -d: -f2; }
disk() { docker compose exec -T server ls -A /app/uploads | wc -l | tr -d ' '; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
upload() { curl -s -w '\n%{http_code}' -F "file=@$1;type=${2:-application/pdf}" "$API"; }
body_of() { echo "${1%$'\n'*}"; }
code_of() { echo "${1##*$'\n'}"; }
msg() { curl -s -w '\n%{http_code}' -H 'Content-Type: application/json' -d "$2" "$API/$1/messages"; } # id raw-json
q() { msg "$1" "{\"question\":\"$2\"}"; }                                                              # id question
mcount() { docker compose exec -T mongo mongosh studydoc --quiet --eval "db.messages.countDocuments({documentId: new ObjectId('$1')})" | tr -d '\r '; }
history() { curl -s "$API/$1/messages" | grep -o '"question":"[^"]*"' | cut -d'"' -f4 | paste -sd'|'; }

# Test files (temporary folder, removed at the end)
printf '%%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%%%EOF\n' > "$T/test.pdf"
cp "$T/test.pdf" "$T/mock-scanned.pdf"
long=$(head -c 1001 /dev/zero | tr '\0' a)

before=$(disk)

# --- Setup: one ready document and one in error ---
r=$(upload "$T/test.pdf"); id1=$(body_of "$r" | field _id)
check "setup: ready document" ready "$(body_of "$r" | field status)"
r=$(upload "$T/mock-scanned.pdf"); id2=$(body_of "$r" | field _id)
check "setup: error document" error "$(body_of "$r" | field status)"
if [ -z "$id1" ] || [ -z "$id2" ]; then echo "Setup failed, aborting"; exit 1; fi

# --- Ask: normal question ---
r=$(q "$id1" "Quelle est la date limite ?"); b=$(body_of "$r")
check "ask: HTTP 201" 201 "$(code_of "$r")"
check "ask: refused false" false "$(echo "$b" | flag refused)"
check "ask: answer cites [Page 3]" "[Page 3]" "$(echo "$b" | grep -o '\[Page 3\]' | head -1)"
check "ask: 2 sources" 2 "$(echo "$b" | grep -o '"page":[0-9]*' | wc -l | tr -d ' ')"

# --- Ask: refusal is a valid answer, stored ---
r=$(q "$id1" "mock-refuse"); b=$(body_of "$r")
check "refusal: HTTP 201" 201 "$(code_of "$r")"
check "refusal: refused true" true "$(echo "$b" | flag refused)"
check "refusal: no sources" true "$(echo "$b" | grep -q '"sources":\[\]' && echo true)"
check "both exchanges stored" 2 "$(mcount "$id1")"

# --- Validation (nothing reaches RAG, nothing stored) ---
r=$(q "$id1" "   ")
check "blank question: HTTP 400" 400 "$(code_of "$r")"
check "blank question: code" EMPTY_QUESTION "$(body_of "$r" | field code)"
r=$(msg "$id1" '{"question":123}')
check "non-string question: HTTP 400" 400 "$(code_of "$r")"
r=$(q "$id1" "$long")
check "1001 characters: HTTP 400" 400 "$(code_of "$r")"
check "1001 characters: code" QUESTION_TOO_LONG "$(body_of "$r" | field code)"
r=$(q abc "hello")
check "invalid id: HTTP 400" 400 "$(code_of "$r")"
check "invalid id: code" INVALID_ID "$(body_of "$r" | field code)"
r=$(q 000000000000000000000000 "hello")
check "unknown document: HTTP 404" 404 "$(code_of "$r")"
check "unknown document: code" DOCUMENT_NOT_FOUND "$(body_of "$r" | field code)"

# --- Document not ready ---
r=$(q "$id2" "hello")
check "error document: HTTP 409" 409 "$(code_of "$r")"
check "error document: code" DOCUMENT_NOT_READY "$(body_of "$r" | field code)"

# --- RAG failures: clear error, nothing stored ---
r=$(q "$id1" "mock-llm-down")
check "LLM down: HTTP 503" 503 "$(code_of "$r")"
check "LLM down: code exposed" LLM_UNAVAILABLE "$(body_of "$r" | field code)"
r=$(q "$id1" "mock-fail")
check "answer failed: HTTP 502" 502 "$(code_of "$r")"
check "answer failed: code exposed" ANSWER_FAILED "$(body_of "$r" | field code)"
check "failed questions not stored" 2 "$(mcount "$id1")"

# --- History ---
check "history: HTTP 200" 200 "$(code "$API/$id1/messages")"
check "history: oldest first" "Quelle est la date limite ?|mock-refuse" "$(history "$id1")"
check "history of a document without messages: []" "[]" "$(curl -s "$API/$id2/messages")"
check "history: invalid id 400" 400 "$(code "$API/abc/messages")"
check "history: unknown document 404" 404 "$(code "$API/000000000000000000000000/messages")"

# --- Lost index: the RAG service restarts and forgets its indexes ---
docker compose restart mock-rag >/dev/null 2>&1
for i in $(seq 1 15); do [ "$(code $RAG/health)" = 200 ] && break; sleep 1; done
r=$(q "$id1" "Quelle est la date limite ?")
check "lost index: HTTP 409" 409 "$(code_of "$r")"
check "lost index: code" INDEX_NOT_FOUND "$(body_of "$r" | field code)"
check "lost index: document now error" error "$(curl -s "$API/$id1" | field status)"
check "lost index: next question refused as not ready" DOCUMENT_NOT_READY "$(body_of "$(q "$id1" "encore")" | field code)"
check "lost index: history still readable" 200 "$(code "$API/$id1/messages")"

# --- Delete removes the messages ---
check "delete: HTTP 204" 204 "$(code -X DELETE "$API/$id1")"
check "delete: messages removed" 0 "$(mcount "$id1")"
check "delete: history now 404" 404 "$(code "$API/$id1/messages")"
check "cleanup: delete error document" 204 "$(code -X DELETE "$API/$id2")"
check "files on disk at the end" "$before" "$(disk)"

rm -rf "$T"
echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
