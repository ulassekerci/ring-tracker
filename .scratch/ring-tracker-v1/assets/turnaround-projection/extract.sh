#!/bin/zsh
# One read-only extract of ring_history (SELECT only, in a read-only session).
# Usage: TP_DATA=<dir> ./extract.sh   -> $TP_DATA/history.csv
set -e
: ${TP_DATA:?set TP_DATA to a scratch directory}
set -a; source /Users/ulassekerci/Developer/ring-tracker/.env; set +a
PGOPTIONS='-c default_transaction_read_only=on' psql "$LEGACY_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "\copy (SELECT trip_id, id, extract(epoch from timestamp)::bigint AS ts, lat, lng, color, plate FROM ring_history ORDER BY trip_id, timestamp, id) TO '$TP_DATA/history.csv' CSV HEADER"
wc -l "$TP_DATA/history.csv"
