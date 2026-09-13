#!/bin/zsh
# One read-only extract of the legacy logs (SELECT only).
# Usage: LEGACY_DATABASE_URL=... DATA_DIR=./data ./extract.sh
# Output: $DATA_DIR/history.csv, $DATA_DIR/archive.csv (not committed; ~50 MB)
set -e
: ${LEGACY_DATABASE_URL:?set LEGACY_DATABASE_URL}
: ${DATA_DIR:?set DATA_DIR}
PSQL=${PSQL:-/opt/homebrew/opt/libpq/bin/psql}
mkdir -p "$DATA_DIR"
for t in ring_history ring_archive; do
  out="$DATA_DIR/${t#ring_}.csv"
  "$PSQL" "$LEGACY_DATABASE_URL" -v ON_ERROR_STOP=1 -c "\copy (SELECT trip_id, extract(epoch from timestamp)::bigint AS ts, lat, lng, color, plate, service_time FROM $t ORDER BY trip_id, timestamp, id) TO '$out' CSV HEADER"
  wc -l "$out"
done
