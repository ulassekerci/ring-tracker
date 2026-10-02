#!/bin/zsh
# Read-only extract of the legacy record for ticket 28, and the research code the checks import.
#
# What it does:
#   1. Copies the Python of branch research/live-start-declined (.scratch/ring-tracker-v1/research/: ticket 18's
#      starts.py and paths.py, ticket 19's load.py and undecided.py, expected-vehicle-accuracy's build.py and
#      common.py) into $RING_WORK/code, with code/data linked to this working tree's data/, so the code reads
#      main's schedule.json, lines.json, stops.json and geojson/. No branch is checked out.
#   2. SELECTs ring_history and ring_archive (LEGACY_DATABASE_URL, read-only session) polled from
#      2026-02-07 06:00 local (service day 2026-02-07) to 2026-09-29 06:00 local (end of service day
#      2026-09-28) into $RING_WORK/extract/rows.csv, columns src,id,trip_id,plate,ts,fix,lat,lng,color
#      (ticket 19's extract.sh columns). The 2026-01-18 backup ends before this range and is not read.
#   3. Counts rows per service day straight from the database into out/rows_per_day.txt.
#
# Usage: RING_WORK=<scratch dir> ./extract.sh      (default RING_WORK: this session's scratchpad)
set -e
D=${0:A:h}
REPO=${D:h:h:h:h:h}
W=${RING_WORK:-/private/tmp/claude-501/-Users-ulassekerci-Developer-ring-tracker/dd9a4797-0069-47b0-afc6-f67100ce41d5/scratchpad}
mkdir -p "$W/code" "$W/extract" "$D/out"
git -C "$REPO" archive research/live-start-declined .scratch/ring-tracker-v1/research | tar -x -C "$W/code"
ln -sfn "$REPO/data" "$W/code/data"

set -a; source "$REPO/.env"; set +a
PSQL=(/opt/homebrew/opt/libpq/bin/psql "$LEGACY_DATABASE_URL" -v ON_ERROR_STOP=1)
export PGOPTIONS='-c default_transaction_read_only=on'
LO="2026-02-07 03:00:00+00"
HI="2026-09-29 03:00:00+00"
COLS="id, trip_id, plate, extract(epoch from timestamp)::bigint AS ts, extract(epoch from fix_ts)::bigint AS fix, lat, lng, color"
"${PSQL[@]}" -c "\copy (SELECT 'h' AS src, $COLS FROM ring_history WHERE timestamp >= '$LO' AND timestamp < '$HI' UNION ALL SELECT 'a' AS src, $COLS FROM ring_archive WHERE timestamp >= '$LO' AND timestamp < '$HI' ORDER BY plate, ts, id) TO '$W/extract/rows.csv' CSV HEADER"
wc -l "$W/extract/rows.csv"

{
  echo "# Rows per service day in ring_history ∪ ring_archive, 2026-02-07..2026-09-28 (service day = local date of poll time - 6 h)"
  echo "# id_span = max(id) - min(id) + 1 over the day's rows in both tables; ids are one sequence shared by both tables."
  "${PSQL[@]}" -A -F $'\t' -c "
    WITH u AS (SELECT id, plate, timestamp FROM ring_history WHERE timestamp >= '$LO' AND timestamp < '$HI'
               UNION ALL SELECT id, plate, timestamp FROM ring_archive WHERE timestamp >= '$LO' AND timestamp < '$HI'),
    d AS (SELECT ((timestamp AT TIME ZONE 'Europe/Istanbul') - interval '6 hours')::date AS day, id, plate, timestamp FROM u)
    SELECT day, count(*) AS rows, count(DISTINCT plate) AS plates, min(id), max(id), max(id) - min(id) + 1 AS id_span,
           to_char(min(timestamp) AT TIME ZONE 'Europe/Istanbul', 'HH24:MI') AS first_local,
           to_char(max(timestamp) AT TIME ZONE 'Europe/Istanbul', 'HH24:MI') AS last_local
    FROM d GROUP BY day ORDER BY day"
} > "$D/out/rows_per_day.txt"
echo "wrote $D/out/rows_per_day.txt"
