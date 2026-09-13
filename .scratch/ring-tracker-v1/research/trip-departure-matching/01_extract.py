#!/usr/bin/env python3
"""Step 1: pull one read-only extract of ring_history and ring_archive to local CSVs.

Only rows polled before 2026-09-13 00:00 Europe/Istanbul are taken (the extract was made on
2026-09-13, so that day was still in progress).
Output goes to $RING_EXTRACT_DIR (default: ./extract next to this script, git-ignored by convention;
do not commit it: ~120 MB).
Usage: python3 01_extract.py
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get("RING_EXTRACT_DIR", os.path.join(HERE, "extract"))
os.makedirs(OUT, exist_ok=True)

for table, name in (("ring_history", "history"), ("ring_archive", "archive")):
    path = os.path.join(OUT, f"{name}.csv")
    copy = (
        "\\copy (select id, trip_id, lat, lng, address, color, state, plate, "
        "extract(epoch from timestamp)::bigint as ts, service_time "
        f"from {table} where timestamp < '2026-09-13 00:00:00+03' "
        f"order by trip_id, timestamp, id) to '{path}' with csv header"
    )
    print(table, "->", path, file=sys.stderr)
    subprocess.run([sys.executable, os.path.join(HERE, "psql.py"), "-c", copy], check=True)
