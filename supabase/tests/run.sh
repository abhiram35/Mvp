#!/usr/bin/env bash
# Builds a scratch PostgreSQL DB with Supabase stubs, applies migrations 0001..0019, applies 0019
# a second time (idempotency), then runs hardening_test.sql. Exits non-zero on any failure.
#   usage: supabase/tests/run.sh            (needs a running local PostgreSQL 16; see below)
# If PostgreSQL is stopped and you are root:  pg_ctlcluster 16 main start
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIG="$HERE/../migrations"
DB="${GG_TEST_DB:-gg_scratch}"

if [ "$(id -u)" = "0" ]; then PSQL=(runuser -u postgres -- psql); else PSQL=(psql); fi
PSQL+=(-X -q -v ON_ERROR_STOP=1)

if [ "$(id -u)" = "0" ] && ! pg_isready -q; then pg_ctlcluster 16 main start; sleep 2; fi
pg_isready -q || { echo "PostgreSQL is not running"; exit 1; }

"${PSQL[@]}" -d postgres -c "drop database if exists $DB" -c "create database $DB"
PSQL+=(-d "$DB")

echo "== stubs"
"${PSQL[@]}" -f "$HERE/stubs.sql"
for f in "$MIG"/*.sql; do
  echo "== $(basename "$f")"
  "${PSQL[@]}" -f "$f" 2>&1 | grep -v '^NOTICE\|^psql:.*NOTICE' || true
  [ "${PIPESTATUS[0]}" = "0" ] || { echo "FAILED: $f"; exit 1; }
done
echo "== 0019_hardening.sql (second run, idempotency)"
"${PSQL[@]}" -f "$MIG/0019_hardening.sql"

echo "== hardening_test.sql"
"${PSQL[@]}" -f "$HERE/hardening_test.sql"
