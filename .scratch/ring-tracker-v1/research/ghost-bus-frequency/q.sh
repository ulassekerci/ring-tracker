#!/bin/zsh
# Read-only psql wrapper for the legacy database.
# Usage: q.sh [psql args...]   e.g. q.sh -f extract.sql
# The connection string is read from the main checkout's .env and never written anywhere.
# Every session is forced read-only (default_transaction_read_only=on).
ENV_FILE="${RING_ENV_FILE:-/Users/ulassekerci/Developer/ring-tracker/.env}"
URL=$(grep '^LEGACY_DATABASE_URL=' "$ENV_FILE" | head -1 | sed -e 's/^LEGACY_DATABASE_URL=//' -e 's/^"//' -e 's/"$//')
export PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=900000'
exec /opt/homebrew/opt/libpq/bin/psql "$URL" -X -v ON_ERROR_STOP=1 "$@"
