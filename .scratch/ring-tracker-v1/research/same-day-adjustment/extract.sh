#!/bin/zsh
# Rows for this research: both legacy tables (reused from an earlier read-only extract) plus the rows only the
# 2026-01-18 backup still holds, unioned on the legacy id as the import does (ticket 08).
#
# Usage: ./extract.sh [<both-tables rows.csv>]   -> extract/rows.csv (and extract/restored.csv)
#
# The default input is the expected-vehicle-accuracy extract: ring_history + ring_archive, every row polled before
# 2026-09-14 06:00 local, made by extract.sh on branch research/expected-vehicle-accuracy. The service days after it
# (2026-09-14..27) are an `unknown` temporary schedule, so nothing later is scored anyway. The backup is read with
# one SELECT in a read-only session. Nothing is written to either database.
set -e
D=${0:A:h}
SRC=${1:-/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy/extract/rows.csv}
mkdir -p "$D/extract"
set -a; source /Users/ulassekerci/Developer/ring-tracker/.env; set +a
PGOPTIONS='-c default_transaction_read_only=on' /opt/homebrew/opt/libpq/bin/psql "$RESTORED_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "\copy (SELECT 'r' AS src, id, trip_id, plate, extract(epoch from timestamp)::bigint AS ts, NULL::bigint AS fix, lat, lng, color FROM ring_history ORDER BY plate, timestamp, id) TO '$D/extract/restored.csv' CSV HEADER"
# union on id: every row of $SRC, then the backup rows whose id it doesn't hold
awk -F, 'NR == FNR { if (FNR > 1) seen[$2] = 1; next } FNR == 1 { next } !($2 in seen)' "$SRC" "$D/extract/restored.csv" > "$D/extract/restored_only.csv"
cat "$SRC" "$D/extract/restored_only.csv" > "$D/extract/rows.csv"
wc -l "$SRC" "$D/extract/restored.csv" "$D/extract/restored_only.csv" "$D/extract/rows.csv"
