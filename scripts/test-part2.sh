#!/usr/bin/env bash
# Part 2 regression test. Run from the repo root with the stack running:
#   docker compose up -d && bash scripts/test-part2.sh
API=http://localhost:5000/api/documents
RAG=http://localhost:8000
T=$(mktemp -d)
pass=0; fail=0

check() { # label expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1"; pass=$((pass+1))
  else echo "FAIL  $1 (expected: $2, got: $3)"; fail=$((fail+1)); fi
}
field() { grep -oE "\"$1\":(\"[^\"]*\"|[0-9]+)" | head -1 | cut -d: -f2- | tr -d '"'; }
disk() { docker compose exec -T server ls -A /app/uploads | wc -l | tr -d ' '; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
upload() { curl -s -w '\n%{http_code}' -F "file=@$1;type=${2:-application/pdf}" "$API"; }
body_of() { echo "${1%$'\n'*}"; }
code_of() { echo "${1##*$'\n'}"; }
ask() { code -H 'Content-Type: application/json' -d "{\"documentId\":\"$1\",\"question\":\"test\"}" "$RAG/ask"; }

# Test files (in a temporary folder, removed at the end)
printf '%%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%%%EOF\n' > "$T/test.pdf"
echo hello > "$T/note.txt"
echo hello > "$T/fake.pdf"
head -c 21000000 /dev/zero > "$T/big.pdf"
for f in "résumé" mock-scanned mock-fail; do cp "$T/test.pdf" "$T/$f.pdf"; done

before=$(disk)
ids=()

# --- Upload: valid PDF ---
r=$(upload "$T/test.pdf"); b=$(body_of "$r"); id1=$(echo "$b" | field _id)
check "valid PDF: HTTP 201" 201 "$(code_of "$r")"
check "valid PDF: status ready" ready "$(echo "$b" | field status)"
check "valid PDF: nbPages/nbChunks" "8/32" "$(echo "$b" | field nbPages)/$(echo "$b" | field nbChunks)"

# --- Upload: rejected files ---
check "non-PDF type rejected: HTTP 400" 400 "$(code_of "$(upload "$T/note.txt" text/plain)")"
check "fake PDF rejected: HTTP 400" 400 "$(code_of "$(upload "$T/fake.pdf")")"
check "21 MB file rejected: HTTP 413" 413 "$(code_of "$(upload "$T/big.pdf")")"
check "no file: HTTP 400" 400 "$(code -F x=1 "$API")"

# --- Upload: accents, scanned PDF, indexing failure ---
r=$(upload "$T/résumé.pdf"); b=$(body_of "$r"); ids+=("$(echo "$b" | field _id)")
check "accents: HTTP 201" 201 "$(code_of "$r")"
check "accents: name kept" "résumé.pdf" "$(echo "$b" | field originalName)"
r=$(upload "$T/mock-scanned.pdf"); ids+=("$(body_of "$r" | field _id)")
check "scanned PDF: status error" error "$(body_of "$r" | field status)"
r=$(upload "$T/mock-fail.pdf"); ids+=("$(body_of "$r" | field _id)")
check "indexing failure: status error" error "$(body_of "$r" | field status)"
check "files on disk after uploads" $((before+4)) "$(disk)"

# --- Delete removes the RAG index, the file and the record ---
check "ask before delete: HTTP 200" 200 "$(ask "$id1")"
check "delete: HTTP 204" 204 "$(code -X DELETE "$API/$id1")"
check "ask after delete: HTTP 404" 404 "$(ask "$id1")"
check "files on disk after delete" $((before+3)) "$(disk)"
check "deleted document: GET 404" 404 "$(code "$API/$id1")"

# --- RAG service stopped ---
docker compose stop mock-rag > /dev/null 2>&1
start=$SECONDS
r=$(upload "$T/test.pdf"); b=$(body_of "$r"); ids+=("$(echo "$b" | field _id)")
elapsed=$((SECONDS-start))
check "RAG stopped: status error" error "$(echo "$b" | field status)"
check "RAG stopped: message" "Service d'IA indisponible, réessayez plus tard" "$(echo "$b" | field errorMessage)"
check "RAG stopped: answered in under 10 s" yes "$([ $elapsed -lt 10 ] && echo yes || echo no)"
docker compose start mock-rag > /dev/null 2>&1
for i in $(seq 1 20); do [ "$(code $RAG/health)" = 200 ] && break; sleep 1; done
check "files on disk with an error document" $((before+4)) "$(disk)"

# --- Cleanup: delete what the script created ---
for id in "${ids[@]}"; do
  check "cleanup: delete $id" 204 "$(code -X DELETE "$API/$id")"
done
check "files on disk at the end" "$before" "$(disk)"

rm -rf "$T"
echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
