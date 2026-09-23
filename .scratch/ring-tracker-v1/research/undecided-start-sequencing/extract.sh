#!/bin/zsh
# Read-only extract of ticket 08's three sources (SELECT only, read-only sessions) into extract/union/:
#   history.csv  ring_history            (LEGACY_DATABASE_URL)
#   archive.csv  ring_archive            (LEGACY_DATABASE_URL)
#   backup.csv   the 2026-01-18 backup   (RESTORED_DATABASE_URL, ring_history only, no fix_ts column)
# Every row polled before 2026-09-14 06:00 local, the end of ticket 18's scope (service day 2026-09-13).
# union.py merges them by legacy id and then to one observation per fix.
# Usage: ./extract.sh
set -e
D=${0:A:h}
mkdir -p "$D/extract/union"
CUT="2026-09-14 03:00:00+00"
COLS="id, trip_id, plate, extract(epoch from timestamp)::bigint AS ts"
"$D/q.sh" legacy -c "\copy (SELECT 'h' AS src, $COLS, extract(epoch from fix_ts)::bigint AS fix, lat, lng, color FROM ring_history WHERE timestamp < '$CUT' ORDER BY id) TO '$D/extract/union/history.csv' CSV HEADER"
"$D/q.sh" legacy -c "\copy (SELECT 'a' AS src, $COLS, extract(epoch from fix_ts)::bigint AS fix, lat, lng, color FROM ring_archive WHERE timestamp < '$CUT' ORDER BY id) TO '$D/extract/union/archive.csv' CSV HEADER"
"$D/q.sh" restored -c "\copy (SELECT 'b' AS src, $COLS, NULL::bigint AS fix, lat, lng, color FROM ring_history WHERE timestamp < '$CUT' ORDER BY id) TO '$D/extract/union/backup.csv' CSV HEADER"
wc -l "$D"/extract/union/*.csv
