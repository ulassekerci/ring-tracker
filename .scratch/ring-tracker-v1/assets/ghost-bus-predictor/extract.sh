#!/bin/zsh
# One read-only extract of ring_history (SELECT only, read-only session).
# Usage: ./extract.sh   -> data/history.csv
set -e
D=${0:A:h}
set -a; source /Users/ulassekerci/Developer/ring-tracker/.env; set +a
PSQL=/opt/homebrew/opt/libpq/bin/psql
PGOPTIONS='-c default_transaction_read_only=on' "$PSQL" "$LEGACY_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "\copy (SELECT id, trip_id, extract(epoch from timestamp)::bigint AS ts, extract(epoch from fix_ts)::bigint AS fix_ts, lat, lng, color, plate, service_time FROM ring_history ORDER BY trip_id, timestamp, id) TO '$D/data/history.csv' CSV HEADER"
wc -l "$D/data/history.csv"
