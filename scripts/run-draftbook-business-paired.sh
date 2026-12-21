#!/usr/bin/env bash
# Run from any directory. Requires Docker pgvector/pgvector:pg17, mise-managed
# Elixir/OTP, cached Mix deps in the exact backend checkout, and Playwright Chromium.
# DRAFT_BOOK_QA_NGINX=yes also checks the shipped config with its cached pinned image (Linux host networking).
# DRAFT_BOOK_QA_BACKEND=/path/to/pmo_backend DRAFT_BOOK_QA_EXPECTED_BACKEND=<full SHA> \
#   DRAFT_BOOK_QA_ISOLATED=yes bash scripts/run-draftbook-business-paired.sh
set -euo pipefail
umask 077
[[ ${DRAFT_BOOK_QA_ISOLATED:-} == yes ]]
frontend=$(cd -- "$(dirname -- "$0")/.." && pwd)
backend=$(cd -- "${DRAFT_BOOK_QA_BACKEND:?Set the backend checkout}" && pwd)
expected=${DRAFT_BOOK_QA_EXPECTED_BACKEND:?Set the expected backend commit SHA}
[[ $(git -C "$backend" rev-parse HEAD) == "$expected" ]]
[[ -z $(git -C "$backend" status --porcelain) ]]
work=$(mktemp -d)
mkdir "$work/storage"
cid=''; app=''
cleanup() {
  local code=$?
  trap - EXIT
  if [[ -n "$app" ]]; then kill -TERM "$app" 2>/dev/null || true; wait "$app" 2>/dev/null || true; fi
  if [[ -n "$cid" ]]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi
  if [[ "$code" != 0 && -f "$work/backend.log" ]]; then tail -15 "$work/backend.log" >&2; fi
  rm -rf "$work"
  exit "$code"
}
trap cleanup EXIT
cid=$(docker run --pull=never --rm -d -e POSTGRES_PASSWORD=isolated-qa -e POSTGRES_DB=rinto_pmo_test -p 127.0.0.1::5432 pgvector/pgvector:pg17)
for ((i=0; i<35; i++)); do
  if docker exec "$cid" pg_isready -h 127.0.0.1 -U postgres -d rinto_pmo_test >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$cid" pg_isready -h 127.0.0.1 -U postgres -d rinto_pmo_test
docker exec "$cid" postgres --version
port=$(docker port "$cid" 5432/tcp | cut -d: -f2)
cd "$backend"
echo "Backend $expected"
DB_HOST=127.0.0.1 DB_USER=postgres DB_PASSWORD=isolated-qa ERL_FLAGS='+S 4:4' MIX_ENV=test QA_PG_PORT="$port" QA_MCP_FILE="$work/mcp.json" QA_API_PORT_FILE="$work/port" QA_REVOKE_FLAG="$work/revoke" QA_STORAGE_FILES="$work/storage" \
  mise exec erlang@29.0.4 elixir@1.20.2-otp-29 -- mix run --no-start "$frontend/scripts/fixtures/draftbook-business-paired.exs" > "$work/backend.log" 2>&1 &
app=$!
for ((i=0; i<45; i++)); do
  if [[ -s "$work/port" ]]; then break; fi
  if ! kill -0 "$app" 2>/dev/null; then echo 'Isolated backend boot failed' >&2; exit 2; fi
  sleep 1
done
[[ -s "$work/port" ]] || { echo 'Isolated backend did not become ready' >&2; exit 2; }
cd "$frontend"
export DRAFT_BOOK_QA_ORIGIN="http://127.0.0.1:$(< "$work/port")"
DRAFT_BOOK_QA_MCP_FILE="$work/mcp.json" DRAFT_BOOK_QA_REVOKE_FLAG="$work/revoke" DRAFT_BOOK_QA_STORAGE_FILES="$work/storage" node scripts/check-draftbook-business-paired.mjs
if [[ ${DRAFT_BOOK_QA_NGINX:-} == yes ]]; then
  node scripts/check-draftbook-search-nginx.mjs
fi
