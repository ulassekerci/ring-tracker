#!/bin/zsh
# Pull the two local extracts used by analyze.py. Read-only (see q.sh).
# Writes data/trips.csv (one row per logged trip) and data/minutes.csv (rows per UTC minute).
set -e
DIR=${0:A:h}
mkdir -p "$DIR/data"
"$DIR/q.sh" -q -f "$DIR/extract-trips.sql" > "$DIR/data/trips.csv"
"$DIR/q.sh" -q -f "$DIR/extract-minutes.sql" > "$DIR/data/minutes.csv"
"$DIR/q.sh" -q -f "$DIR/extract-holes.sql" > "$DIR/data/holes.csv"
wc -l "$DIR/data/trips.csv" "$DIR/data/minutes.csv" "$DIR/data/holes.csv"
