#!/bin/sh
# Exports the overlap of the two loggers to extract/ (gitignored): the legacy rows from where the new record
# begins, and the new logger's observations of 13 Oct 2026. Read-only. Run from the repo root, with .env loaded:
#   set -a; . ./.env; set +a; sh .scratch/ring-tracker-v1/assets/after-the-switch/export.sh
set -e
dir=.scratch/ring-tracker-v1/assets/after-the-switch/extract
mkdir -p "$dir"
psql "$LEGACY_DATABASE_URL" -c "\copy (select id, plate, lat, lng, extract(epoch from timestamp) ts from ring_history where timestamp >= '2026-10-13 05:52:03+00' order by id) to '$dir/legacy.csv' csv header"
psql "$DATABASE_URL" -c "\copy (select id, plate, lat, lng, extract(epoch from timestamp) ts from observations where legacy_id is null and timestamp < '2026-10-14 03:00+00' order by id) to '$dir/new.csv' csv header"
