#!/usr/bin/env bash
# Builds a scratch PostgreSQL DB with Supabase stubs, applies every migration in order (0001..latest), applies the
# newest one a second time (idempotency), then runs hardening_test.sql (0019, regression on top of the latest
# schema), round2_test.sql (0020), age_content_test.sql (0021), directory_test.sql (0023),
# friend_count_test.sql (0024), gender_duo_test.sql (0025) and
# community_media_test.sql (0026), suggestions_test.sql (0027), speedups_test.sql (0028), play_now_test.sql (0029, 0030), grants_test.sql (0031, 0032), native_clips_test.sql (0033), ladder_test.sql (0034, 0035), clip_tags_test.sql (0036), activity_test.sql (0037), servers_test.sql (0038) and creator_test.sql (0039, 0040, 0042) e2ee_test.sql (0043), openings_test.sql (0044) and news_test.sql (0045). Exits non-zero on any failure.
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
NEWEST="$(ls "$MIG"/*.sql | sort | tail -n 1)"
echo "== $(basename "$NEWEST") (second run, idempotency)"
"${PSQL[@]}" -f "$NEWEST" 2>&1 | grep -v '^NOTICE\|^psql:.*NOTICE' || true
[ "${PIPESTATUS[0]}" = "0" ] || { echo "FAILED (second run): $NEWEST"; exit 1; }

# (helpers.sql is pulled in with \ir, relative to the test file.)
echo "== hardening_test.sql"
"${PSQL[@]}" -f "$HERE/hardening_test.sql"
echo "== round2_test.sql"
"${PSQL[@]}" -f "$HERE/round2_test.sql"
echo "== age_content_test.sql"
"${PSQL[@]}" -f "$HERE/age_content_test.sql"
echo "== directory_test.sql"
"${PSQL[@]}" -f "$HERE/directory_test.sql"
echo "== friend_count_test.sql"
"${PSQL[@]}" -f "$HERE/friend_count_test.sql"
echo "== gender_duo_test.sql"
"${PSQL[@]}" -f "$HERE/gender_duo_test.sql"
echo "== community_media_test.sql"
"${PSQL[@]}" -f "$HERE/community_media_test.sql"
echo "== suggestions_test.sql"
"${PSQL[@]}" -f "$HERE/suggestions_test.sql"
echo "== speedups_test.sql"
"${PSQL[@]}" -f "$HERE/speedups_test.sql"
echo "== play_now_test.sql"
"${PSQL[@]}" -f "$HERE/play_now_test.sql"
echo "== grants_test.sql"
"${PSQL[@]}" -f "$HERE/grants_test.sql"
echo "== native_clips_test.sql"
"${PSQL[@]}" -f "$HERE/native_clips_test.sql"
echo "== ladder_test.sql"
"${PSQL[@]}" -f "$HERE/ladder_test.sql"
echo "== clip_tags_test.sql"
"${PSQL[@]}" -f "$HERE/clip_tags_test.sql"
echo "== activity_test.sql"
"${PSQL[@]}" -f "$HERE/activity_test.sql"
echo "== servers_test.sql"
"${PSQL[@]}" -f "$HERE/servers_test.sql"
echo "== creator_test.sql"
"${PSQL[@]}" -f "$HERE/creator_test.sql"
echo "== e2ee_test.sql"
"${PSQL[@]}" -f "$HERE/e2ee_test.sql"
echo "== openings_test.sql"
"${PSQL[@]}" -f "$HERE/openings_test.sql"
echo "== news_test.sql"
"${PSQL[@]}" -f "$HERE/news_test.sql"
