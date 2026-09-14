#!/usr/bin/env python3
"""Read-only psql wrapper for the legacy database (copied from research/trip-departure-matching).

Reads LEGACY_DATABASE_URL from the main checkout's .env (never printed, never committed),
forces every transaction to be read-only, then execs psql with the given arguments.
Usage: python3 psql.py -c "select 1"
"""
import os
import sys

ENV_FILE = os.environ.get("RING_ENV_FILE", "/Users/ulassekerci/Developer/ring-tracker/.env")
PSQL = "/opt/homebrew/opt/libpq/bin/psql"

url = None
with open(ENV_FILE) as f:
    for line in f:
        if line.startswith("LEGACY_DATABASE_URL="):
            url = line.split("=", 1)[1].strip().strip('"').strip("'")
if not url:
    sys.exit("LEGACY_DATABASE_URL not found")

env = dict(os.environ)
env["PGOPTIONS"] = "-c default_transaction_read_only=on -c statement_timeout=900000"
os.execve(PSQL, [PSQL, url, "-X", "-v", "ON_ERROR_STOP=1", *sys.argv[1:]], env)
