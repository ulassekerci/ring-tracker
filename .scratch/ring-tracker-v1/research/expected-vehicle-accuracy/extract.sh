#!/bin/zsh
# One read-only extract of both legacy tables (SELECT only, read-only session) into extract/rows.csv.
# Every row of every plate, ring_history (src h) and ring_archive (src a), polled before 2026-09-14 06:00 local.
# Usage: ./extract.sh
set -e
D=${0:A:h}
mkdir -p "$D/extract"
"$D/q.sh" -c "\copy (SELECT 'h' AS src, id, trip_id, plate, extract(epoch from timestamp)::bigint AS ts, extract(epoch from fix_ts)::bigint AS fix, lat, lng, color FROM ring_history WHERE timestamp < '2026-09-14 03:00:00+00' UNION ALL SELECT 'a', id, trip_id, plate, extract(epoch from timestamp)::bigint, extract(epoch from fix_ts)::bigint, lat, lng, color FROM ring_archive WHERE timestamp < '2026-09-14 03:00:00+00' ORDER BY plate, ts, id) TO '$D/extract/rows.csv' CSV HEADER"
wc -l "$D/extract/rows.csv"
