#!/bin/zsh
# Read-only psql against a legacy database: SELECT only, in a read-only session.
# Usage: ./q.sh legacy|restored -c "select ..."   (any further psql args)
#   legacy   = LEGACY_DATABASE_URL (ring_history, ring_archive)
#   restored = RESTORED_DATABASE_URL (the 2026-01-18 backup of ring_history)
set -e
set -a; source /Users/ulassekerci/Developer/ring-tracker/.env; set +a
case "$1" in
  legacy) URL="$LEGACY_DATABASE_URL" ;;
  restored) URL="$RESTORED_DATABASE_URL" ;;
  *) echo "first argument must be legacy or restored" >&2; exit 2 ;;
esac
shift
PGOPTIONS='-c default_transaction_read_only=on' exec /opt/homebrew/opt/libpq/bin/psql "$URL" -v ON_ERROR_STOP=1 "$@"
