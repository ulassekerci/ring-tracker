#!/bin/zsh
# Read-only psql against the legacy logs: SELECT only, read-only session.
# Usage: ./q.sh -c "select ..."   (any psql args)
set -e
set -a; source /Users/ulassekerci/Developer/ring-tracker/.env; set +a
PGOPTIONS='-c default_transaction_read_only=on' exec /opt/homebrew/opt/libpq/bin/psql "$LEGACY_DATABASE_URL" -v ON_ERROR_STOP=1 "$@"
